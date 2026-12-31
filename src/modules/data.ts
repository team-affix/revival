// Modules, for the Modules page: every module on this computer, and what each imports. No drawing.
import { type Held, importers, type Module, modulesIn } from '../model/modules';
import { type Files, type Host, shortCid, WriteConflict } from '../model/packages';
import { importsOf, moduleOfPath } from '../model/source';
import type { PackagesData } from '../packages/data';
import { base, clean, type Load, pkgOf, type Session, writeFailed } from '../session/session';
import type { ModuleImport, ModuleReading, ModuleRef, ModuleView, PackageRef } from './popup';

export const modId = (pkg: string, m: string) => `${pkg}::${m}`;
export interface ModuleInfo {
    id: string;
    pkg: string;
    module: string;
    file: string;
    /** The modules it imports, as Unilog finds them from its package: ids, or the name when none is found. */
    imports: string[];
}

/** A module, as the page draws it: what it imports, and how many theorems it holds or why it couldn't be read. */
export interface ModuleFacts extends Module {
    reading: ModuleReading;
}

/** The comment at the top of a module's file, without the first theorem's description when that comes right after. */
function aboutOf(text: string, firstDesc: string): string {
    const head: string[] = [];
    for (const l of text.split('\n')) {
        if (/^\s*#/.test(l)) head.push(l.replace(/^\s*# ?/, ''));
        else if (l.trim()) break;
        else head.push('');
    }
    const about = head.join('\n').trim();
    return firstDesc && about.endsWith(firstDesc) ? about.slice(0, -firstDesc.length).trim() : about;
}

export function createModulesData(session: Session, packages: PackagesData) {
    const { pkgLayout } = packages;
    const { browseLoad, filesOf, holderOf, treeOf } = session;

    const filesNow = (pkg: string): Files => (pkg === session.mine ? session.files : filesOf(pkg));
    /** Every module on this computer: those in the open sets' trees, then those of pinned packages outside them. */
    function allModules(): Map<string, ModuleInfo> {
        const { tree, pins } = pkgLayout();
        const out = new Map<string, ModuleInfo>();
        const named = new Map<string, string[]>(); // package -> its modules
        for (const pkg of [...tree, ...pins]) named.set(pkg, Object.keys(filesNow(pkg)).map(moduleOfPath));
        // Unilog looks for an imported module in the package's own tree: the package, then what it depends on.
        const find = (pkg: string, name: string) => {
            const p = treeOf(pkg).find((q) => named.get(q)?.includes(name));
            return p == null ? name : modId(p, name);
        };
        for (const pkg of [...tree, ...pins])
            for (const [file, text] of Object.entries(filesNow(pkg))) {
                const module = moduleOfPath(file);
                const id = modId(pkg, module);
                out.set(id, { id, pkg, module, file, imports: importsOf(text).map((m) => find(pkg, m)) });
            }
        return out;
    }
    const theoremsOf = (pkg: string, module: string) =>
        (holderOf(pkg) || browseLoad(pkg)).decls.filter((d) => pkgOf(d) === pkg && d.module === module);
    const modRelated = (mods: Map<string, ModuleInfo>, id: string) =>
        new Set([
            ...(mods.get(id)?.imports ?? []),
            ...[...mods.values()].filter((m) => m.imports.includes(id)).map((m) => m.id),
        ]);

    // ---------- Each module as Unilog reads it, in the tree it is shown in ----------

    interface Tree {
        mods: Map<string, Module>;
        /** Its theorems, by file. */
        held: Map<string, Load['decls']>;
        /** What it was made from: while that is the same, so is this. */
        from: unknown[];
    }
    const trees = new Map<string, Tree>();
    const heldOf = (n: string): Held => ({ id: n, deps: session.wants(n), files: filesOf(n) });
    /** A tree as it is on disk now, whether or not it checks: the session keeps showing the last one that did. */
    function treeAt(root: string): Tree {
        const names = treeOf(root);
        // Files are never changed in place, so the same object holds the same texts.
        const from = [...names, ...names.map(filesOf), session.packages.length, ...session.locals.values()];
        const was = trees.get(root);
        if (was && was.from.length === from.length && was.from.every((x, i) => x === from[i])) return was;
        const L = session.loadTree(root);
        const held = new Map<string, Load['decls']>();
        for (const d of L.decls) (held.get(d.file) ?? held.set(d.file, []).get(d.file)!).push(d);
        const all = [...session.locals.keys(), ...session.packages.map((p) => p.cid)].map(heldOf);
        const made = { mods: modulesIn(names.map(heldOf), L.problems, all), held, from };
        trees.set(root, made);
        return made;
    }
    /** The tree a package's modules are read in: an open set's, when one holds it, or its own. */
    const treeWith = (pkg: string) => treeAt(session.setHolding(pkg) ?? pkg);

    const pkgRef = (id: string): PackageRef => ({ id, title: session.titleOf(id), color: session.colorOf(id) });
    const ref = (m: Module): ModuleRef => ({ id: m.id, name: m.name, pkg: pkgRef(m.pkg) });

    function readingOf(m: Module, { mods, held }: Tree): ModuleReading {
        const s = m.status;
        // What isn't here may be all that is wrong with a module it imports, too.
        const lacks = s.k === 'blocked' ? s.why : s;
        if (lacks.k === 'lacks' && lacks.cids.length) {
            const needs = lacks.cids.map(shortCid);
            if (packages.getting.has(m.pkg)) return { k: 'getting', needs };
            if (!packages.notFound.has(m.pkg)) return { k: 'needs', needs };
            return { k: 'needs', needs, why: session.node?.error ? 'no-node' : 'not-found' };
        }
        if (s.k === 'blocked') return { k: 'blocked', by: ref(mods.get(s.by)!) };
        if (s.k === 'ambiguous') return { k: 'ambiguous', name: s.name, in: s.pkgs.map(pkgRef) };
        if (s.k === 'broken') return { k: 'broken', line: s.line, message: clean(s.message) };
        if (s.k === 'lacks') return { k: 'lacks' };
        if (s.k === 'misnamed') return s;
        const ds = held.get(`${base(m.pkg)}/${m.file}`) ?? [];
        const axioms = ds.filter((d) => d.kind === 'axiom').length;
        return { k: 'read', axioms, inferences: ds.length - axioms };
    }

    /** Every module on this computer, by id: those in the open sets' trees, then those of the packages in none. */
    function modules(): Map<string, ModuleFacts> {
        const { tree, pins } = pkgLayout();
        const out = new Map<string, ModuleFacts>();
        for (const pkg of [...tree, ...pins]) {
            const at = treeWith(pkg);
            for (const m of at.mods.values()) if (m.pkg === pkg) out.set(m.id, { ...m, reading: readingOf(m, at) });
        }
        return out;
    }
    /** The modules it imports, as far as they are found, and those that import it. */
    const near = (id: string, mods: ReadonlyMap<string, Module>): Set<string> =>
        new Set([
            ...(mods.get(id)?.imports ?? []).flatMap((i) => (i.k === 'found' ? [i.id] : [])),
            ...importers(id, mods).map((m) => m.id),
        ]);

    /** All there is to say of a module, for its pop-up. */
    function view(id: string): ModuleView | undefined {
        const mods = modules();
        const m = mods.get(id);
        if (!m) return undefined;
        const ds = treeWith(m.pkg).held.get(`${base(m.pkg)}/${m.file}`) ?? [];
        // While it can't be read, its first comment may just as well be a theorem's.
        const about = m.reading.k === 'read' && aboutOf(filesOf(m.pkg)[m.file] ?? '', ds[0]?.desc ?? '');
        const imports = m.imports.map((i): ModuleImport => {
            if (i.k === 'missing') return i;
            if (i.k !== 'found') return { k: i.k, name: i.name, in: i.pkgs.map(pkgRef) };
            return { k: 'found', module: { id: i.id, name: i.name, pkg: pkgRef(i.pkg) } };
        });
        return {
            ...ref(m),
            file: m.file,
            about: about || undefined,
            reading: m.reading,
            imports,
            importedBy: importers(id, mods).map(ref),
            theorems: ds.map((d) => ({ key: d.key, name: d.name, prop: d.view || d.prop, axiom: d.kind === 'axiom' })),
            draft: session.isLocal(m.pkg) ? {} : undefined,
        };
    }

    /**
     * Looking at a module gets what its package lacks, once, and draws the page again when it has come. Call it
     * before view(), which then says that it is being fetched.
     */
    function look(id: string): void {
        const pkg = modules().get(id)?.pkg;
        if (pkg !== undefined) void packages.getMissing(pkg);
    }

    /**
     * Deletes a draft's module, with its file, unless something imports it or the file isn't what Revival last read.
     * Gives why it wasn't deleted, if it wasn't. Whoever asked draws the page again.
     */
    async function remove(id: string, host: Host): Promise<string | undefined> {
        const mods = modules();
        const m = mods.get(id);
        if (!m) return "It isn't there any more.";
        if (!session.isLocal(m.pkg)) return "Only a draft's modules can be deleted.";
        const users = importers(id, mods).map((u) => u.name);
        if (users.length) return `${users.join(', ')} ${users.length === 1 ? 'imports' : 'import'} it.`;
        const { path, files } = session.local(m.pkg);
        let why: string | undefined;
        try {
            await host.write(path, m.file, null, files[m.file] ?? null);
        } catch (e) {
            if (!(e instanceof WriteConflict)) return writeFailed(e);
            why = `${e.message} Look at it again before deleting it.`;
        }
        await session.reread(path);
        return why;
    }

    return { modules, near, view, look, remove, allModules, theoremsOf, modRelated };
}
