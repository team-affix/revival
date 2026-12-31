// The session: what Revival has open and every package it has found, in memory only, while it runs. It asks the host
// (disk and IPFS node) and loads with Unilog; it knows nothing of the window. Every page reads it, and only what is
// here changes it.
import type { Files, Folder, Host, NodeLink, NodeStatus, Opened, Package } from '../model/packages';
import { shortCid } from '../model/packages';
import { moduleOfPath, spanOf, type Theorem } from '../model/source';
import * as Unilog from '../unilog';

/** A belief set as Unilog loaded it: every module of every package in its tree. */
export interface Load extends Omit<Unilog.Loaded, 'decls'> {
    decls: Theorem[];
    files: Files;
    /** The packages in it: its root, then what it depends on. */
    names: string[];
    byKey: Map<string, Theorem>;
    usedBy: Map<string, string[]>;
}

/** Where a package's files are, as Unilog sees them. */
export const base = (name: string) => `/p/${name}`;
/** The package that holds a file, as Unilog sees it: an open folder's name, or a CID. */
export const pkgOfFile = (file: string) => file.split('/')[2] ?? '';
export const pkgOf = (d: Theorem) => pkgOfFile(d.file);
/** A file's path in its package. */
export const localPath = (file: string) => file.split('/').slice(3).join('/');
/** Unilog's message, without the path it starts with. */
export const clean = (msg: string) => msg.replace(/^\/p\/[^:]+:\d+:\d+: /, '').replace(/\n {2}/g, '\n');
export const writeFailed = (e: unknown) => `Revival couldn't write it to disk: ${(e as Error).message}`;

/** `banner` is told when the set being worked in stops checking (its first problem), and when it checks again. */
export function createSession(host: Host, banner: (p: Unilog.Problem | undefined) => void) {
    // Revival keeps nothing between runs. It starts with nothing open; what is opened lives here, in memory, until
    // it is closed or Revival is.
    const session = {
        packages: [] as Package[], // every published package there is: in the node, in an opened folder, or looked at
        // Package folders on this computer, each as it was last read from disk: the drafts Revival opens, each as a
        // belief set, and writes to. Every one is opened the same way: Revival doesn't know whose is whose. What they
        // depend on is fixed by its CID. Nothing here is ever changed in place: a change is written to disk, and the
        // folder is read again.
        locals: new Map<string, Folder>(),
        first: '', // the first folder opened, which gets the accent colour
        mine: '', // the root of the belief set being worked in: one of the open ones, or none while none is open
        files: {} as Files, // the files of the package being worked in
        open: [] as string[], // the belief sets open side by side: each a root package
        loads: new Map<string, Load>(), // root -> its last load that checked
        loaded: nothing(), // the last load that checked, or nothing's while nothing is open
        browse: new Map<string, Load>(), // package name -> its load, for packages outside the tree
        node: null as NodeStatus | null, // the IPFS node, once asked
        link: null as NodeLink | null, // whether it answered when last checked: the footer
        packed: new Map<string, string>(), // folder -> the CID it was last packed as, while Revival runs
    };
    const byName = new Map<string, Package>();
    const staying = new Set<string>(); // those that aren't the node's: its answers don't take them away
    const number = new Map<string, number>(); // each package's number, in the order they were found: for its colour
    /** Takes in packages. Those that are `passing` go when the node no longer has them, unless something needs them. */
    const addPackages = (ps: Package[], passing = false) => {
        if (!passing) for (const p of ps) staying.add(p.cid);
        const found = ps.filter((p) => !byName.has(p.cid));
        if (!found.length) return;
        const lacked = new Set(session.open.flatMap(treeOf).flatMap(wants));
        for (const p of found) {
            if (byName.has(p.cid)) continue; // twice in `ps`
            byName.set(p.cid, p);
            session.packages.push(p);
            if (!number.has(p.cid)) number.set(p.cid, number.size);
        }
        session.browse.clear();
        if (found.some((p) => lacked.has(p.cid))) refresh(); // an open set can be read further now
    };
    const isLocal = (n: string) => session.locals.has(n);
    const local = (n: string): Folder => {
        const l = session.locals.get(n);
        if (!l) throw new Error(`No package folder ${n}`);
        return l;
    };
    const published = (n: string) => {
        const p = byName.get(n);
        if (!p) throw new Error(`No package ${n}`);
        return p;
    };
    const filesOf = (n: string): Files => (isLocal(n) ? local(n).files : published(n).files);
    const editable = () => isLocal(session.mine);
    const known = (n: string) => isLocal(n) || byName.has(n);
    const PALETTE = ['var(--p1)', 'var(--p2)', 'var(--p3)', 'var(--p4)', 'var(--p5)', 'var(--p6)', 'var(--p7)'];

    // ---------- Packages ----------

    /** What a package's dpm.json says it depends on, whether or not Revival has it. */
    const wants = (n: string) => (isLocal(n) ? local(n).deps : published(n).deps);
    /** What it depends on, of the packages Revival has: a node can keep a package without what it depends on. */
    const depsOf = (n: string) => wants(n).filter(known);
    /** The packages in a tree: the package and everything it depends on, transitively. */
    function treeOf(root: string): string[] {
        const seen: string[] = [];
        const visit = (n: string) => {
            if (!seen.includes(n)) {
                seen.push(n);
                depsOf(n).forEach(visit);
            }
        };
        visit(root);
        return seen;
    }
    const cidOf = (name: string): string => (isLocal(name) ? '' : published(name).cid);
    const relFile = (file: string) => {
        const name = pkgOfFile(file);
        return name === session.mine
            ? localPath(file)
            : isLocal(name)
              ? `${name}/${localPath(file)}`
              : `deps/${cidOf(name)}/${localPath(file)}`;
    };
    // A package has no name of its own, only its CID, so Revival shows it by its CID, with the modules it holds
    // beside it. An open folder isn't published, so it has no CID yet: its folder name stands for it.
    const modulesOf = (name: string) => Object.keys(filesOf(name)).map(moduleOfPath).sort();
    const fileOfModule = (mod: string) => Object.keys(session.files).find((f) => moduleOfPath(f) === mod);
    // An open folder is a draft: a package that can still be edited, and has no CID until it is published.
    const tagOf = (name: string) => (isLocal(name) ? 'draft' : shortCid(cidOf(name)));
    const titleOf = (name: string) => (isLocal(name) ? name : tagOf(name));
    /** The modules a package holds itself, not those of the packages it depends on. */
    const holds = (name: string, most = 3) => {
        const ms = modulesOf(name);
        return ms.length > most ? `${ms.slice(0, most - 1).join(', ')} + ${ms.length - most + 1} more` : ms.join(', ');
    };
    /** Where a package comes in the order Revival gives colours: the first open folder, the published packages,
     * then the other folders. */
    const colorIndex = (name: string): number =>
        name === session.first
            ? -1
            : isLocal(name)
              ? number.size + [...session.locals.keys()].filter((n) => n !== session.first).indexOf(name)
              : (number.get(name) ?? 0);
    const colorOf = (name: string): string =>
        name === session.first ? 'var(--accent)' : PALETTE[colorIndex(name) % PALETTE.length]!;

    // ---------- Loading ----------

    /** Loads a tree with Unilog: every module in every package of it is held, not only what is imported. */
    function loadTree(root: string, mine: Files = session.files): Load {
        const names = treeOf(root);
        const files: Files = {};
        for (const n of names)
            for (const [f, t] of Object.entries(n === session.mine ? mine : filesOf(n))) files[`${base(n)}/${f}`] = t;
        const loaded = Unilog.load(files, names.map(base));
        const decls: Theorem[] = loaded.decls.map((d) => ({ ...d, ...spanOf(files[d.file] ?? '', d) }));
        const usedBy = new Map<string, string[]>();
        for (const d of decls) for (const u of d.uses) (usedBy.get(u) || usedBy.set(u, []).get(u)!).push(d.key);
        return { ...loaded, decls, files, names, byKey: new Map(decls.map((d) => [d.key, d])), usedBy };
    }

    function reload(): boolean {
        const L = loadTree(session.mine);
        if (L.problems.length) {
            banner(L.problems.find((p) => p.file && pkgOfFile(p.file) === session.mine) || L.problems[0]!);
            return false; // keep showing the last state that checked
        }
        session.loaded = L;
        session.loads.set(session.mine, L);
        banner(undefined);
        return true;
    }

    function browseLoad(name: string): Load {
        let L = session.browse.get(name);
        if (!L) session.browse.set(name, (L = loadTree(name)));
        return L;
    }
    /** An open belief set's load: the one being worked in is reloaded on every edit; the others load once. */
    function loadOf(r: string): Load {
        let L = session.loads.get(r);
        if (!L) session.loads.set(r, (L = loadTree(r)));
        return L;
    }
    const holderOf = (n: string) => session.open.map(loadOf).find((L) => L.names.includes(n));
    /** The open set that holds a package: the one being worked in if it can, or else the first that does. */
    const setHolding = (pkg: string) =>
        session.loaded.names.includes(pkg) ? session.mine : session.open.find((r) => loadOf(r).names.includes(pkg));

    /** Works in another belief set: opens it beside the others if it isn't open yet. False if it already was. */
    function work(r: string): boolean {
        if (!session.open.includes(r)) session.open.push(r);
        if (r === session.mine) return false;
        session.mine = r;
        session.files = filesOf(r);
        session.loaded = loadOf(r);
        banner(session.loaded.problems[0]);
        return true;
    }
    /** Nothing is open any more. */
    function clear() {
        session.mine = '';
        session.loaded = nothing();
        banner(undefined);
    }

    /** What the set being worked in would be with this text in one of its files. */
    const check = (file: string, text: string) => loadTree(session.mine, { ...session.files, [file]: text });
    /**
     * Whether a draft would check with these dependencies: Unilog loads its tree as it would be. Revival changes
     * nothing on disk before this says yes.
     */
    function checksWith(f: Folder): Unilog.Problem | undefined {
        const was = session.locals.get(f.name);
        session.locals.set(f.name, f);
        try {
            return loadTree(f.name, f.files).problems[0];
        } finally {
            if (was) session.locals.set(f.name, was);
            else session.locals.delete(f.name);
        }
    }

    // ---------- Reading and writing folders ----------

    /** Takes in a folder as it was read from disk. One opened before keeps its name; a new one gets its folder's
     * name, or, if an open folder already has that, the name with a number after it. */
    function takeIn(o: Opened): string {
        addPackages(o.packages);
        let name = [...session.locals.values()].find((f) => f.path === o.folder.path)?.name;
        if (!name) {
            const base = o.folder.name.replace(/[^\w.-]+/g, '-') || 'folder';
            name = base;
            for (let i = 2; known(name); i++) name = `${base}-${i}`;
        }
        session.locals.set(name, { ...o.folder, name });
        session.first ||= name;
        return name;
    }
    /** Whether a folder read again differs from what Revival has. */
    const changedOnDisk = (o: Opened) => {
        const was = [...session.locals.values()].find((f) => f.path === o.folder.path);
        return (
            !was ||
            JSON.stringify([was.deps, was.files]) !== JSON.stringify([o.folder.deps, o.folder.files]) ||
            o.packages.some((p) => !byName.has(p.cid))
        );
    };
    /** Reads an open folder again, after it changed on disk: true if anything in it did. */
    async function reread(path: string): Promise<boolean> {
        const o = await host.open(path);
        if (!changedOnDisk(o)) return false;
        takeIn(o);
        refresh();
        return true;
    }
    /**
     * Writes a module file of the draft being worked in (or deletes it: `text` null), then reads the folder again:
     * Revival shows what is on disk, and nothing else. Throws if it can't be written.
     */
    async function save(file: string, text: string | null): Promise<void> {
        const at = local(session.mine).path;
        await host.write(at, file, text);
        await reread(at);
    }
    /** After a folder changed: every belief set is loaded again, as it is needed. */
    function refresh() {
        session.loads.clear();
        session.browse.clear();
        if (!session.mine) return;
        session.files = filesOf(session.mine);
        reload();
        if (!session.loads.has(session.mine)) session.loads.set(session.mine, session.loaded);
    }

    // ---------- The IPFS node ----------

    let asks = 0;
    let heard = 0;
    /**
     * Asks the node what it keeps. Its packages take the place of those it had before: one it no longer has goes, unless
     * it is in an opened folder, came with the samples, or is being looked at (`looking`), with what they depend on.
     * When the node can't say, nothing goes. Whether anything changed.
     */
    async function askNode(looking: () => string[] = () => []): Promise<boolean> {
        const ask = ++asks;
        let node: NodeStatus;
        try {
            node = await host.node();
        } catch (e) {
            node = { api: '', error: (e as Error).message, packages: [] };
        }
        if (ask < heard) return false; // a later question was answered first
        heard = ask;
        const was = session.node && said(session.node);
        const had = session.packages.length;
        session.node = node;
        addPackages(node.packages, true);
        let changed = was !== said(node) || session.packages.length !== had;
        if (!node.error && !node.unlisted) {
            const roots = [...session.locals.keys(), ...session.open, ...staying, ...looking()].filter(known);
            const stay = new Set([...node.packages.map((p) => p.cid), ...roots.flatMap(treeOf)]);
            const gone = session.packages.filter((p) => !stay.has(p.cid));
            for (const p of gone) byName.delete(p.cid);
            if (gone.length) {
                session.packages = session.packages.filter((p) => stay.has(p.cid));
                session.browse.clear();
                changed = true;
            }
        }
        return changed;
    }
    /** What a node said, to tell whether it says something else. */
    const said = (n: NodeStatus) =>
        JSON.stringify([n.api, !n.error, n.unlisted, n.unread, n.packages.map((p) => [p.cid, p.kept])]);
    /** Whether the node answers now. Whether that changed since it was last asked. */
    async function ping(): Promise<boolean> {
        const was = session.link;
        try {
            session.link = await host.ping();
        } catch (e) {
            session.link = { api: '', error: (e as Error).message };
        }
        return !was || was.api !== session.link.api || !was.error !== !session.link.error;
    }

    return Object.assign(session, {
        addPackages,
        isLocal,
        local,
        published,
        filesOf,
        editable,
        known,
        wants,
        depsOf,
        treeOf,
        cidOf,
        relFile,
        modulesOf,
        fileOfModule,
        tagOf,
        titleOf,
        holds,
        colorIndex,
        colorOf,
        loadTree,
        browseLoad,
        loadOf,
        holderOf,
        setHolding,
        work,
        clear,
        check,
        checksWith,
        takeIn,
        reread,
        refresh,
        save,
        askNode,
        ping,
    });
}
export type Session = ReturnType<typeof createSession>;

/** What is shown while nothing is open: no packages, no theorems. */
const nothing = (): Load => ({
    ...Unilog.load({}, []),
    decls: [],
    files: {},
    names: [],
    byKey: new Map(),
    usedBy: new Map(),
});
