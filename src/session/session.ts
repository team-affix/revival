// The session: what Revival has open and every package it has found, in memory only, while it runs. It asks the host
// (disk and IPFS node) and loads with Unilog; it knows nothing of the window. Every part reads it, and only what is
// here changes it.
import type { Files, Folder, Host, NodeLink, NodeStatus, Opened, Package } from '../model/packages';
import { shortCid, WriteConflict } from '../model/packages';
import { moduleOfPath, theoremOf, type Theorem } from '../model/source';
import { causedBy, problemText } from '../model/problems';
import * as Unilog from '../unilog';

/** A draft as Unilog loaded it: every module of every package in its tree. */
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
export const writeFailed = (e: unknown) =>
    e instanceof NotSaved ? e.message : `Revival couldn't write it to disk: ${(e as Error).message}`;

/** A change to a file, made to the text it holds now (null when there is no such file), or why it can't be. */
export type Change = (now: string | null) => { text: string | null } | { lost: string };
/** Nothing was written: the change can't be made to the file as it is now, or it doesn't check there. */
export class NotSaved extends Error {}

/** `banner` is told when the set being worked in stops checking (its first problem), and when it checks again. */
export function createSession(host: Host, banner: (p: Unilog.Problem | undefined) => void) {
    // What is open lives here, in memory. A draft is loaded when something first asks for its theorems: opening
    // one only reads its files.
    const none = nothing();
    const session = {
        packages: [] as Package[], // every published package there is, as the node gave it: gone once the node doesn't have it
        // Package folders on this computer, each as it was last read from disk: the drafts Revival opens, each as a
        // draft, and writes to. Every one is opened the same way: Revival doesn't know whose is whose. What they
        // depend on is fixed by its CID. Nothing here is ever changed in place: a change is written to disk, and the
        // folder is read again.
        locals: new Map<string, Folder>(),
        first: '', // the first folder opened, which gets the accent colour
        mine: '', // the draft being worked in: one of the open ones, or none while none is open
        files: {} as Files, // the files of the package being worked in
        open: [] as string[], // the drafts open side by side: each a root package
        loads: new Map<string, Load>(), // root -> its load as Revival shows it: each module as it last checked
        /** That of the set being worked in, or nothing's while nothing is open. */
        get loaded(): Load {
            return session.mine ? loadOf(session.mine) : none;
        },
        browse: new Map<string, Load>(), // package name -> its load, for packages outside the tree
        node: null as NodeStatus | null, // the IPFS node, once asked
        link: null as NodeLink | null, // whether it answered when last checked: the footer
        /** Told when what is needed may have changed. `again`: what couldn't be had before may be there now. */
        needs: (() => undefined) as (again: boolean) => void,
        /** Says why these packages, which are needed, aren't here: packages/data.ts knows. */
        whyLacking: ((cids) => `${cids.map(shortCid).join(', ')} unavailable`) as (cids: string[]) => string,
        packed: new Map<string, string>(), // folder -> the CID it was packed as, until it changes
    };
    const byName = new Map<string, Package>();
    const number = new Map<string, number>(); // each package's number, in the order they were found: for its colour
    /** Takes in packages the node gave. */
    const addPackages = (ps: Package[]) => {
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
    const PALETTE = Array.from({ length: 12 }, (_, i) => `var(--p${i + 1})`);
    const DRAFTS = Array.from({ length: 5 }, (_, i) => `var(--d${i + 1})`);

    // ---------- Packages ----------

    /** What a package's dpm.json says it depends on, whether or not Revival has it. */
    const wants = (n: string) => (isLocal(n) ? local(n).deps : published(n).deps);
    /** What it depends on, of the packages Revival has: a node can have a package without what it depends on. */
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
    /** What a package needs, itself or through its dependencies, that Revival doesn't have. */
    const lacking = (n: string) => [...new Set(treeOf(n).flatMap(wants))].filter((d) => !known(d));
    const cidOf = (name: string): string => (isLocal(name) ? '' : published(name).cid);
    const relFile = (file: string) => {
        const name = pkgOfFile(file);
        return name === session.mine
            ? localPath(file)
            : isLocal(name)
              ? `${name}/${localPath(file)}`
              : `${shortCid(name)}/${localPath(file)}`;
    };
    // A package has no name of its own, only its CID, so Revival shows it by its CID, with the modules it holds
    // beside it. An open folder isn't published, so it has no CID yet: its folder name stands for it.
    const modulesOf = (name: string) => Object.keys(filesOf(name)).map(moduleOfPath).sort();
    const fileOfModule = (mod: string) => Object.keys(session.files).find((f) => moduleOfPath(f) === mod);
    // An open folder is a draft: a package that can still be edited, and has no CID until it is published.
    const tagOf = (name: string) => (isLocal(name) ? 'draft' : shortCid(name));
    const titleOf = (name: string) => (isLocal(name) ? name : tagOf(name));
    /** The modules a package holds itself, not those of the packages it depends on. */
    const holds = (name: string, most = 3) => {
        const ms = modulesOf(name);
        return ms.length > most ? `${ms.slice(0, most - 1).join(', ')} + ${ms.length - most + 1} more` : ms.join(', ');
    };
    /** The first open folder has its own colour, and the other folders have some no package has. Each goes by its own
     * order, so that no colour changes as more packages or folders are found. */
    const colorOf = (name: string): string =>
        name === session.first
            ? 'var(--accent)'
            : isLocal(name)
              ? DRAFTS[[...session.locals.keys()].indexOf(name) % DRAFTS.length]!
              : PALETTE[(number.get(name) ?? 0) % PALETTE.length]!;

    // ---------- Loading ----------

    /**
     * Loads a tree with Unilog: every module in every package of it is held, not only what is imported. `instead`
     * gives other text for some of its files, by their paths in the tree; null leaves a file out.
     */
    function loadTree(root: string, instead: Record<string, string | null> = {}): Load {
        const names = treeOf(root);
        const files: Files = {};
        for (const n of names)
            for (const [f, t] of Object.entries(filesOf(n)))
                if (instead[`${base(n)}/${f}`] !== null) files[`${base(n)}/${f}`] = t;
        for (const [f, t] of Object.entries(instead)) if (t !== null) files[f] = t;
        const loaded = Unilog.load(files, names.map(base));
        const decls: Theorem[] = loaded.decls.map((d) => theoremOf(files[d.file] ?? '', d));
        const usedBy = new Map<string, string[]>();
        for (const d of decls) for (const u of d.uses) (usedBy.get(u) || usedBy.set(u, []).get(u)!).push(d.key);
        return { ...loaded, decls, files, names, byKey: new Map(decls.map((d) => [d.key, d])), usedBy };
    }

    const asRead = new Map<string, Load>(); // root -> its load as it was last read from disk, whether it checks or not
    const lastShown = new Map<string, Load>(); // root -> its last load as Revival showed it
    /** A draft as it was last read from disk, whatever doesn't check in it. */
    function onDisk(r: string): Load {
        let L = asRead.get(r);
        if (!L) asRead.set(r, (L = loadTree(r)));
        return L;
    }
    /**
     * A draft as Revival shows it: as it is on disk, but with each module that stopped checking as it was when it
     * last did, so that a file half-written in another editor doesn't take its theorems away. `files` says what text
     * each theorem shown is from.
     */
    function shown(r: string): Load {
        const now = onDisk(r);
        const was = lastShown.get(r);
        if (!was || !now.failed.size) return now;
        const good: Files = {};
        for (const f of now.failed.keys()) {
            const text = was.files[f];
            if (f in now.files && text !== undefined && !was.failed.has(f)) good[f] = text;
        }
        if (!Object.keys(good).length) return now;
        const L = loadTree(r, good);
        // What changed on disk may not go with those: then it all stays as it was.
        return Object.keys(good).some((f) => L.failed.has(f)) ? was : L;
    }
    /**
     * What is wrong in a tree itself. While something it depends on isn't here, that a module isn't found isn't: the
     * module may well be in that.
     */
    const wrongIn = (r: string, { problems }: Load) =>
        lacking(r).length ? problems.filter((p) => !notFound(p)) : problems;
    /** Says what doesn't check in the set being worked in, its own files first. */
    function tell() {
        const problems = wrongIn(session.mine, onDisk(session.mine));
        banner(problems.find((p) => p.file && pkgOfFile(p.file) === session.mine) ?? problems[0]);
    }

    function browseLoad(name: string): Load {
        let L = session.browse.get(name);
        if (!L) session.browse.set(name, (L = loadTree(name)));
        return L;
    }
    /** An open draft's load, as Revival shows it. */
    function loadOf(r: string): Load {
        let L = session.loads.get(r);
        if (!L) {
            session.loads.set(r, (L = shown(r)));
            lastShown.set(r, L);
            if (r === session.mine) tell();
        }
        return L;
    }
    /** What is known not to check in an open set: nothing until it has been loaded once. */
    const problemsOf = (r: string) => (lastShown.has(r) ? wrongIn(r, onDisk(r)) : []);
    /** Whether an open set was loaded, and some of it, as it is on disk, can't be read for what it lacks. */
    const cutShort = (r: string) => lastShown.has(r) && !!lacking(r).length && onDisk(r).problems.some(notFound);
    /** The open set that holds a package: the one being worked in if it can, or else the first that does. */
    const setHolding = (pkg: string) => [session.mine, ...session.open].find((r) => r && treeOf(r).includes(pkg));
    const holderOf = (pkg: string): Load | undefined => {
        const r = setHolding(pkg);
        return r ? loadOf(r) : undefined;
    };

    /** The open drafts that can be written in: those whose folders could be read. */
    const writable = () => session.open.filter((r) => isLocal(r) && !local(r).lost);

    /**
     * Works in another draft: opens it beside the others if it isn't open yet. False if it already was. It is
     * loaded, unless only its files are wanted `yet`.
     */
    function work(r: string, yet = false): boolean {
        if (!session.open.includes(r)) session.open.push(r);
        if (r === session.mine) return false;
        session.mine = r;
        session.files = filesOf(r);
        if (session.loads.has(r)) tell();
        else if (!yet) loadOf(r);
        return true;
    }

    /**
     * What an open set would be with this text in one of its root's files (null: without the file), and why that can't
     * be written, if it can't: the first problem it causes. What already didn't check is no reason to refuse it.
     */
    function check(file: string, text: string | null, r = session.mine): { load: Load; problem?: string } {
        const at = `${base(r)}/${file}`;
        const load = loadTree(r, { [at]: text });
        const caused = causedBy(onDisk(r), load, at);
        if (!caused) return { load };
        // While a package it depends on isn't here, what imports that can't be checked: this is no reason to refuse a
        // change to a module that imported it already.
        const gone = notFound(caused);
        const lacks = gone ? lacking(r) : [];
        if (gone && lacks.length) {
            if (notFound(onDisk(r).failed.get(at)) === gone) return { load };
            return { load, problem: `${gone} can't be read. ${session.whyLacking(lacks)}.` };
        }
        return { load, problem: caused.file === at ? clean(caused.message) : problemText(caused, relFile) };
    }
    /**
     * Whether a draft would check with these dependencies: Unilog loads its tree as it would be. Revival changes
     * nothing on disk before this says yes. `lacks`: it can't be told, as some of them aren't here, and why.
     */
    function checksWith(f: Folder): { wrong: string } | { lacks: string } | undefined {
        const was = session.locals.get(f.name);
        session.locals.set(f.name, f);
        try {
            const L = loadTree(f.name);
            const [wrong] = wrongIn(f.name, L);
            if (wrong) return { wrong: clean(wrong.message) };
            return L.problems.length ? { lacks: session.whyLacking(lacking(f.name)) } : undefined;
        } finally {
            if (was) session.locals.set(f.name, was);
            else session.locals.delete(f.name);
        }
    }

    // ---------- Reading and writing folders ----------

    /** Takes in a folder as it was read from disk. One opened before keeps its name; a new one gets its folder's
     * name, or, if an open folder already has that, the name with a number after it. */
    function takeIn(o: Opened): string {
        let name = [...session.locals.values()].find((f) => f.path === o.folder.path)?.name;
        if (!name) {
            const base = o.folder.name.replace(/[^\w.-]+/g, '-') || 'folder';
            name = base;
            for (let i = 2; known(name); i++) name = `${base}-${i}`;
        }
        const was = session.locals.get(name);
        if (was && !same(was, o.folder)) session.packed.delete(name); // it isn't what was packed any more
        session.locals.set(name, { ...o.folder, name });
        session.first ||= name;
        if (was ? JSON.stringify(was.deps) !== JSON.stringify(o.folder.deps) : o.folder.deps.length)
            session.needs(!!was);
        return name;
    }
    const same = (a: Folder, b: Folder) =>
        JSON.stringify([a.deps, a.files, a.roots, a.lost]) === JSON.stringify([b.deps, b.files, b.roots, b.lost]);
    /** Whether a folder read again differs from what Revival has. */
    const changedOnDisk = (o: Opened) => {
        const was = [...session.locals.values()].find((f) => f.path === o.folder.path);
        return !was || !same(was, o.folder);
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
     * Makes a change to a module file of a draft, then reads the folder again: Revival shows what is on disk, and
     * nothing else. If the file changed on disk meanwhile, the change is made to what it holds now, and checked there.
     * Throws if it can't be, or if the disk can't be written: then nothing was.
     */
    async function save(file: string, change: Change, r = session.mine): Promise<void> {
        const at = local(r).path;
        for (let again = 3; ; again--) {
            const was = filesOf(r)[file] ?? null;
            const made = change(was);
            if ('lost' in made) throw new NotSaved(made.lost);
            const { problem } = check(file, made.text, r);
            if (problem) throw new NotSaved(problem);
            try {
                await host.write(at, file, made.text, was);
                break;
            } catch (e) {
                if (!(e instanceof WriteConflict) || !again) throw e;
                await reread(at);
            }
        }
        await reread(at);
    }
    /** After a folder changed: every draft is loaded again, as it is needed. */
    function refresh() {
        const had = session.loads.has(session.mine);
        session.loads.clear();
        session.browse.clear();
        asRead.clear();
        if (!session.mine) return;
        session.files = filesOf(session.mine);
        if (had) loadOf(session.mine);
    }

    // ---------- The IPFS node ----------

    let asks = 0;
    let heard = 0;
    /**
     * Asks the node for its packages, and for those the drafts need or that are being looked at (`looking`): is each in
     * it now? One it no longer has goes, whatever needs it. When the node can't say, nothing goes. Whether anything
     * changed.
     */
    async function askNode(looking: () => string[] = () => []): Promise<boolean> {
        const ask = ++asks;
        const had = new Set(byName.keys()); // what comes while it is asked, it may not know of
        const drafts = [...session.locals.values()].flatMap((f) => f.deps);
        const also = [...new Set([...drafts, ...looking().filter((n) => !isLocal(n))])].sort();
        let node: NodeStatus;
        try {
            node = await host.node(also);
        } catch (e) {
            node = { api: '', error: (e as Error).message, packages: [] };
        }
        if (ask < heard) return false; // a later question was answered first
        heard = ask;
        const was = session.node;
        const count = session.packages.length;
        session.node = node;
        addPackages(node.packages);
        let changed = !was || said(was) !== said(node) || session.packages.length !== count;
        if (!node.error && !node.unlisted) {
            // One that couldn't be read this time may be there.
            const there = new Set([...node.packages, ...(node.unread ?? [])].map((p) => p.cid));
            const gone = new Set([...had].filter((cid) => !there.has(cid)));
            if (gone.size) {
                const inOpen = session.open.flatMap(treeOf).some((n) => gone.has(n));
                for (const cid of gone) byName.delete(cid);
                session.packages = session.packages.filter((p) => !gone.has(p.cid));
                session.browse.clear();
                if (inOpen) refresh();
                changed = true;
            }
        }
        const pinnedBefore = new Set(was?.packages.filter((p) => p.pinned).map((p) => p.cid));
        const back = !!was?.error && !node.error;
        session.needs(back || node.packages.some((p) => p.pinned && !pinnedBefore.has(p.cid)));
        return changed;
    }
    /** What a node said, to tell whether it says something else. */
    const said = (n: NodeStatus) =>
        JSON.stringify([n.api, !n.error, n.unlisted, n.unread, n.packages.map((p) => [p.cid, p.pinned])]);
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
        colorOf,
        loadTree,
        browseLoad,
        loadOf,
        onDisk,
        problemsOf,
        cutShort,
        lacking,
        holderOf,
        setHolding,
        writable,
        work,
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

/** The module Unilog looked for in vain, if that is the problem. */
const notFound = (p?: Unilog.Problem) => /^Module (\S+) not found/.exec(clean(p?.message ?? ''))?.[1];

/** What is shown while nothing is open: no packages, no theorems. */
const nothing = (): Load => ({
    ...Unilog.load({}, []),
    decls: [],
    files: {},
    names: [],
    byKey: new Map(),
    usedBy: new Map(),
});
