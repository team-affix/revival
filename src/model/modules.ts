// The modules in a tree (a package and everything it depends on), as Unilog sees them: what each file's
// module is called, which package an import comes from, and why a module couldn't be read. Unilog looks for a module
// in the whole tree at once, so the same module can read differently in two trees: every answer here is for one tree.
import { UnilogError } from '@team-affix/unilog/dist/errors.js';
import { parse } from '@team-affix/unilog/dist/parser.js';
import { Workspace } from '@team-affix/unilog/dist/workspace.js';
import type { Problem } from '../unilog';
import type { Files } from './packages';

/** A package in a tree: an open draft, by its name, or a published package, by its CID. */
export interface Held {
    id: string;
    /** What its dpm.json says it depends on, whether or not Revival has it. */
    deps: readonly string[];
    files: Files;
}

/** What an import names. */
export type Import =
    | { k: 'found'; name: string; id: string; pkg: string }
    /** Several packages in the tree hold a module of that name, so Unilog can't tell which is meant. */
    | { k: 'ambiguous'; name: string; pkgs: string[] }
    /** No package in the tree holds it, but these, outside the tree, do. */
    | { k: 'elsewhere'; name: string; pkgs: string[] }
    /** No package on this computer holds it. */
    | { k: 'missing'; name: string };

/** Whether Unilog could read a module, and if not, the first thing in its way. */
export type Status =
    | { k: 'ok' }
    /** Its file's path can't be a module's name, so no module can import it. */
    | { k: 'misnamed'; message: string }
    /** Several packages in the tree hold a module of this name: its own, or one it imports. */
    | { k: 'ambiguous'; name: string; pkgs: string[] }
    /** It imports `name`, which nothing in the tree holds. `cids` are what the tree depends on but Revival hasn't got. */
    | { k: 'lacks'; name: string; cids: string[] }
    /** Unilog found something wrong in its own file. */
    | { k: 'broken'; line?: number; message: string }
    /** Something is wrong with a module it imports, directly or not: `by` is that module's id, `why` its status. */
    | { k: 'blocked'; by: string; why: Status };

export interface Module {
    /** `<package>::<name>`, or `<package>::<file>` for a file that can't be a module. */
    id: string;
    pkg: string;
    /** Its file's path in its package: Ethics/Kant.ul. */
    file: string;
    /** What imports call it: Ethics.Kant. For a file that can't be a module, its path. */
    name: string;
    imports: Import[];
    status: Status;
}

/** What a file's module is called, by Unilog's own rule: Ethics/Kant.ul is Ethics.Kant. Or why it can't be one. */
export function moduleName(file: string): { name: string } | { error: string } {
    try {
        return { name: new Workspace(['/m']).moduleNameOf(`/m/${file}`) };
    } catch (e) {
        if (!(e instanceof UnilogError)) throw e;
        return { error: e.message.replace("'/m/", "'") };
    }
}

/**
 * A warning, when a draft's unilog.json has the unilog command look for its modules anywhere but in its top folder.
 * Revival reads modules from there only, because that is where a package that is depended on is read from; the command
 * then calls some modules something else, or doesn't find them. Undefined when the two agree. `roots` is as in Folder.
 */
export function rootsWarning(files: Files, roots: readonly string[] | undefined): string | undefined {
    if (!roots) return undefined;
    // `lib/*` is every folder right in lib, as the command has it.
    const at = roots.flatMap((r) => {
        const all = r === '*' ? '' : r.endsWith('/*') ? r.slice(0, -1).replace(/^\.\//, '') : undefined;
        if (all === undefined) return [`/m/${r}`];
        const inside = Object.keys(files).filter((f) => f.startsWith(all) && f.slice(all.length).includes('/'));
        return [...new Set(inside.map((f) => `/m/${all}${f.slice(all.length).split('/')[0]}`))];
    });
    const command = new Workspace(at);
    for (const file of Object.keys(files).sort()) {
        const here = moduleName(file);
        if (!('name' in here)) continue;
        let there: string | undefined;
        try {
            there = command.moduleNameOf(`/m/${file}`);
        } catch (e) {
            if (!(e instanceof UnilogError)) throw e;
        }
        if (there === here.name) continue;
        return (
            `This draft's unilog.json has its modules looked for in ${roots.join(', ')}, not in its top folder alone, ` +
            `so the unilog command ${there === undefined ? `doesn't find ${here.name}` : `calls ${here.name} ${there}`}. ` +
            `Revival, like any package that depends on this one, looks in the top folder only.`
        );
    }
    return undefined;
}

// Reading a module's imports means parsing it, and the same texts are asked about again and again as things are drawn.
const parsed = new Map<string, { imports: string[]; theorems: TheoremName[] }>();
/** A theorem as it is written: its name, without its module's, and whether it has no proof. */
export interface TheoremName {
    name: string;
    axiom: boolean;
}
const MOST = 2000;

/**
 * The modules a module imports, each once, and the theorems written in it, in order, without checking any of it. Of a
 * text that doesn't parse, as near as can be.
 */
export function outline(text: string): { imports: string[]; theorems: TheoremName[] } {
    let out = parsed.get(text);
    if (!out) {
        let names: string[], theorems: TheoremName[];
        try {
            const ds = parse(text, '');
            names = ds.flatMap((d) => (d.k === 'import' ? [d.path.join('.')] : []));
            theorems = ds.flatMap((d) => (d.k === 'import' ? [] : [{ name: d.name, axiom: d.k === 'axiom' }]));
        } catch {
            const ds = text.replace(/#.*/g, '').split(';');
            names = ds.flatMap((s) => /^\s*import\s+([\w'.]+)\s*$/.exec(s)?.[1] ?? []);
            theorems = ds.flatMap((s) => {
                const name = /^\s*([\w']+)\s*[:=]/.exec(s)?.[1];
                return name ? [{ name, axiom: !/=(?!>)/.test(s) }] : [];
            });
        }
        out = { imports: [...new Set(names)], theorems };
        if (parsed.size >= MOST) parsed.clear();
        parsed.set(text, out);
    }
    return out;
}
/** The modules a module imports, each once, as Unilog reads them. */
export const importsOf = (text: string): string[] => outline(text).imports;

/**
 * The modules a module is nested in, of those in its package (`names`), the nearest first: Ethics.Core is in Ethics, if
 * there is a module of that name.
 */
export function modulesAbove(name: string, names: ReadonlySet<string>): string[] {
    const parts = name.split('.').slice(0, -1);
    return parts.map((_, i) => parts.slice(0, parts.length - i).join('.')).filter((n) => names.has(n));
}

/** The packages that hold a module of this name, where Unilog looks for it. */
const holding = (name: string, packages: readonly Held[]): string[] => {
    const file = `${name.split('.').join('/')}.ul`;
    return packages.filter((p) => Object.prototype.hasOwnProperty.call(p.files, file)).map((p) => p.id);
};

/** What importing `name` finds in a tree. `all` is every package on this computer, to say where else it is. */
export function resolveImport(name: string, tree: readonly Held[], all: readonly Held[] = []): Import {
    const pkgs = holding(name, tree);
    if (pkgs.length > 1) return { k: 'ambiguous', name, pkgs };
    if (pkgs[0] !== undefined) return { k: 'found', name, id: `${pkgs[0]}::${name}`, pkg: pkgs[0] };
    const elsewhere = holding(name, all);
    return elsewhere.length ? { k: 'elsewhere', name, pkgs: elsewhere } : { k: 'missing', name };
}

/**
 * Every module in a tree, by id: what it imports, and whether it could be read. `problems` is what Unilog said when
 * it loaded this same tree (load() in src/unilog, each package under /p/<id>). `all` is as in resolveImport.
 */
export function modulesIn(
    tree: readonly Held[],
    problems: readonly Problem[],
    all: readonly Held[] = [],
): Map<string, Module> {
    const mods = new Map<string, Module>();
    for (const p of tree)
        for (const [file, text] of Object.entries(p.files)) {
            const named = moduleName(file);
            const name = 'name' in named ? named.name : file;
            const id = `${p.id}::${name}`;
            const imports = importsOf(text).map((m) => resolveImport(m, tree, all));
            const status: Status = 'name' in named ? { k: 'ok' } : { k: 'misnamed', message: named.error };
            mods.set(id, { id, pkg: p.id, file, name, imports, status });
        }
    const done = new Set<string>();
    for (const m of mods.values()) moduleStatus(m, { tree, mods, problems, done });
    return mods;
}

interface Reading {
    tree: readonly Held[];
    mods: Map<string, Module>;
    problems: readonly Problem[];
    /** The modules already looked at. One still being looked at is in it too: imports can go round in a circle. */
    done: Set<string>;
}

/** Works out a module's status, after those of the modules it imports. */
function moduleStatus(m: Module, r: Reading): Status {
    if (r.done.has(m.id)) return m.status;
    r.done.add(m.id);
    if (m.status.k === 'misnamed') return m.status;
    return (m.status = found(m, r));
}

function found(m: Module, r: Reading): Status {
    const own = resolveImport(m.name, r.tree);
    if (own.k === 'ambiguous') return { k: 'ambiguous', name: own.name, pkgs: own.pkgs };
    const lacks = (name: string): Status => {
        const held = new Set(r.tree.map((p) => p.id));
        return { k: 'lacks', name, cids: [...new Set(r.tree.flatMap((p) => p.deps))].filter((d) => !held.has(d)) };
    };
    // What Unilog found in this very file comes first: a circle of imports, say, is reported in one of its modules.
    const p = r.problems.find((p) => p.file === `/p/${m.pkg}/${m.file}`);
    if (p) {
        const none = m.imports.find((i) => p.message.includes(`Module ${i.name} not found `));
        return none ? lacks(none.name) : { k: 'broken', line: p.line, message: p.message };
    }
    for (const i of m.imports) {
        if (i.k === 'ambiguous') return { k: 'ambiguous', name: i.name, pkgs: i.pkgs };
        if (i.k !== 'found') return lacks(i.name);
        const from = r.mods.get(i.id);
        const why = from && moduleStatus(from, r);
        if (from && why && why.k !== 'ok') return why.k === 'blocked' ? why : { k: 'blocked', by: from.id, why };
    }
    return { k: 'ok' };
}

/** The modules that import a module. */
export const importers = (id: string, mods: ReadonlyMap<string, Module>): Module[] =>
    [...mods.values()].filter((m) => m.imports.some((i) => i.k === 'found' && i.id === id));
