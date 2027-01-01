/**
 * Unilog, as Revival uses it: the real checker, given a package's files from memory.
 * Everything a pop-up shows (its kind, what it proves, what it rests on) comes from here.
 */
import {
    keyOf,
    propositionTerm,
    type Declaration,
    type Derivation,
    type Module,
} from '@team-affix/unilog/dist/check.js';
import { UnilogError, type Loc } from '@team-affix/unilog/dist/errors.js';
import { parseProposition } from '@team-affix/unilog/dist/parser.js';
import type { PropExpr } from '@team-affix/unilog/dist/syntax.js';

export type { PropExpr };
import { app, imp, Printer, proves, resetFills, whnf, type Term } from '@team-affix/unilog/dist/term.js';
import { showProp, Workspace } from '@team-affix/unilog/dist/workspace.js';

export interface Decl {
    key: string;
    module: string;
    name: string;
    kind: 'axiom' | 'inference';
    prop: string;
    /** The proposition for showing: as `prop`, but a gap stays a gap (`exists \Y. loves X Y`, not `exists (loves X)`). */
    view: string;
    uses: string[];
    restsOn: string[];
    file: string;
    line: number;
    endLine: number;
    /** For inferences: the proof, with each name resolved to the declaration it means. */
    proof?: ProofTree;
}

/**
 * A proof, resolved: a use of a declaration (by key), of an assumption (by name), an application, or an assumption.
 * Each step has what it proves at that point (`prop`), as Unilog worked it out.
 */
export type ProofTree = { prop: string } & (
    | { k: 'use'; key: string }
    | { k: 'var'; name: string }
    | { k: 'app'; fn: ProofTree; arg: ProofTree }
    | { k: 'lam'; param: string; body: ProofTree }
);

function tree(p: Derivation, printer: Printer): ProofTree {
    const prop = display(p.term, printer);
    if (p.k === 'use') return p.decl ? { prop, k: 'use', key: keyOf(p.decl) } : { prop, k: 'var', name: p.text };
    if (p.k === 'apply') return { prop, k: 'app', fn: tree(p.fn, printer), arg: tree(p.arg, printer) };
    return { prop, k: 'lam', param: p.param, body: tree(p.body, printer) };
}

export interface Problem {
    /** The module's file: the one that is wrong, or, for a name two packages share, the first that has it. */
    file?: string;
    line?: number;
    message: string;
}

/** Which declarations a query looks at. */
export type Among = (d: Decl) => boolean;

export interface Loaded {
    decls: Decl[];
    problems: Problem[];
    /** Each file that isn't loaded, and why: its own problem, or that of a module it imports. */
    failed: Map<string, Problem>;
    // Each query looks at every declaration, or only at those `among` says: trees that share packages can then be
    // asked about each of them once.
    /** Declarations that prove the query (the same or more general): Unilog's `find`. */
    provesQuery(query: string, among?: Among): string[];
    /** Declarations that are special cases of the query: `find` the other way round. */
    matchQuery(query: string, among?: Among): string[];
    /** Rules whose conclusion is a special case of the query, whatever their premises. */
    concludesQuery(query: string, among?: Among): string[];
}

/** Variables used in a proposition but bound by no "for every", in order of first use. */
function freeVars(e: PropExpr, bound: string[] = [], out: string[] = []): string[] {
    if (e.k === 'var' && !bound.includes(e.name) && !out.includes(e.name)) out.push(e.name);
    if (e.k === 'app') freeVars(e.fn, bound, freeVars(e.arg, bound, out));
    if (e.k === 'imp') freeVars(e.from, bound, freeVars(e.to, bound, out));
    if (e.k === 'lam') freeVars(e.body, [...bound, e.param], out);
    return out;
}

/** A proposition as a term. A query may leave variables unbound (`wrong X`): they mean "anything". */
function term(src: string): Term {
    resetFills();
    const e = parseProposition(src);
    const free = freeVars(e);
    return propositionTerm(free.length === 0 ? e : parseProposition(`\\${free.join(' ')}. ${showProp(e)}`));
}

/** The conclusion of a proposition: what is left after its "for every"s and premises. */
function conclusion(e: PropExpr): PropExpr {
    while (e.k === 'lam' || e.k === 'imp') e = e.k === 'lam' ? e.body : e.to;
    return e;
}

/** A problem of a whole module, not of a line in it. */
class ModuleError extends UnilogError {
    constructor(
        reason: string,
        readonly file: string,
        context?: string,
    ) {
        super(reason, undefined, context);
    }
}

/**
 * What to say of an error that isn't Unilog's own report. Unilog walks propositions and proofs with plain recursion,
 * so one nested thousands deep runs out of stack, and it gives up on one that takes too long to work out.
 */
function reasonOf(e: unknown): string {
    if (e instanceof UnilogError) return e.message;
    if (e instanceof RangeError) return 'This is nested too deeply, or is too large, for Unilog to check';
    return e instanceof Error ? e.message : String(e);
}

const problemOf = (e: UnilogError, file: string): Problem => ({
    file: e.loc?.file ?? (e instanceof ModuleError ? e.file : file),
    line: e.loc?.line,
    message: e.message,
});

/**
 * The last check of each file. A module says the same as long as its text and what it imports do, so typing in one
 * checks again only that one and what imports it, and a package many others depend on is checked once.
 */
const checked = new Map<string, { name: string; text: string; module: Module; imported: Module[] }>();
/** What `declsOf` made of a module, for as long as it is used. */
const shown = new WeakMap<Module, Decl[]>();
/** What each declaration concludes, once a query asks: null when it can't be worked out. */
const concluded = new WeakMap<Declaration, Term | null>();

/**
 * Unilog's Workspace, where any error becomes a problem of the module it happened in. A package can come from anyone:
 * one that Unilog can't get through must not take the others with it.
 */
class Tree extends Workspace {
    private readonly broken = new Map<string, ModuleError>();

    constructor(
        private readonly files: Record<string, string>,
        roots: string[],
    ) {
        super(roots, { exists: (f) => Object.hasOwn(files, f), read: (f) => files[f] as string });
    }

    // Workspace loads a module's imports through this too, so the innermost module that fails is the one named.
    override load(name: string, from?: Loc): Module {
        const known = this.broken.get(name);
        if (known) throw known;
        const again = this.reuse(name);
        if (again) return again;
        try {
            const m = super.load(name, from);
            const text = this.files[m.file]!;
            if (checked.get(m.file)?.module !== m)
                checked.set(m.file, { name, text, module: m, imported: m.imports.map((i) => this.load(i)) });
            return m;
        } catch (e) {
            if (e instanceof UnilogError) throw e;
            const err = new ModuleError(reasonOf(e), this.locate(name) ?? name, `in ${name}`);
            this.broken.set(name, err);
            throw err;
        }
    }

    /** A module as an earlier load checked it, if its file and all it imports are still the same. */
    private reuse(name: string): Module | undefined {
        // Workspace keeps these to itself: what it has loaded, and what it is in the middle of loading. This goes on
        // the second as Workspace's own loading does, so that what it says of a cycle is right.
        const { modules, loading } = this as unknown as { modules: Map<string, Module>; loading: string[] };
        if (modules.has(name) || loading.includes(name)) return undefined;
        loading.push(name);
        try {
            const file = this.locate(name);
            const was = file === undefined ? undefined : checked.get(file);
            if (!was || was.name !== name || was.text !== this.files[file!]) return undefined;
            if (!was.module.imports.every((i, n) => this.load(i) === was.imported[n])) return undefined;
            modules.set(name, was.module);
            return was.module;
        } catch {
            return undefined; // Workspace loads it, and says what is wrong
        } finally {
            loading.pop();
        }
    }

    override locate(name: string): string | undefined {
        try {
            return super.locate(name);
        } catch (e) {
            const file = `/${name.split('.').join('/')}.ul`;
            const first = this.roots.map((r) => r + file).find((f) => Object.hasOwn(this.files, f));
            throw e instanceof UnilogError && first ? new ModuleError(e.reason, first) : e;
        }
    }
}

/** What Revival shows of a module's declarations. */
function declsOf(ws: Workspace, m: Module): Decl[] {
    const was = shown.get(m);
    if (was) return was;
    const decls = [...m.decls.values()].map((d) => {
        resetFills(); // Unilog's limit on work is for one declaration, not for all that are shown
        return {
            key: keyOf(d),
            module: d.module,
            name: d.name,
            kind: d.kind,
            prop: new Printer().print(d.prop),
            view: display(d.prop),
            uses: [...d.uses],
            restsOn: ws.axiomsOf(keyOf(d)).map(keyOf),
            file: d.loc.file,
            line: d.loc.line,
            endLine: d.loc.end?.line ?? d.loc.line,
            proof: d.proof && tree(d.proof, new Printer()),
        };
    });
    shown.set(m, decls);
    return decls;
}

/**
 * Checks every module in `files` (absolute path → text) that is under `roots`, as Revival treats a package:
 * everything in it is believed, not only what is imported. A module that can't be loaded, whatever the reason, is a
 * problem; it and what imports it are left out, and everything else is loaded. This never throws.
 */
export function load(files: Record<string, string>, roots: string[]): Loaded {
    const ws = new Tree(files, roots);
    const problems: Problem[] = [];
    const failed = new Map<string, Problem>();
    const fail = (file: string, p: Problem) => {
        failed.set(file, p);
        if (!problems.some((q) => q.message === p.message)) problems.push(p);
    };
    for (const file of Object.keys(files).sort()) {
        if (!file.endsWith('.ul')) continue;
        try {
            ws.loadFile(file);
        } catch (e) {
            fail(file, e instanceof UnilogError ? problemOf(e, file) : { file, message: reasonOf(e) });
        }
    }
    // A module that checks can still be too large to print. It is left out then, as if it hadn't checked. Each module
    // comes after what it imports, so what imports one that was left out is left out too.
    const all: Declaration[] = [];
    const decls: Decl[] = [];
    const out = new Map<string, Problem>(); // by module
    for (const m of ws.loaded()) {
        const under = m.imports.map((i) => out.get(i)).find((p) => p);
        if (under) {
            out.set(m.name, under);
            failed.set(m.file, under);
            continue;
        }
        try {
            decls.push(...declsOf(ws, m));
            for (const d of m.decls.values()) all.push(d);
        } catch (e) {
            const p = { file: m.file, message: `${reasonOf(e)}\n  (in ${m.name})` };
            out.set(m.name, p);
            fail(m.file, p);
        }
    }
    const search = (query: string, among: Among | undefined, test: (d: Declaration, q: Term) => boolean): string[] => {
        let q: Term;
        try {
            q = term(query);
        } catch {
            return [];
        }
        return decls
            .filter((shown, i) => {
                if (among && !among(shown)) return false;
                resetFills();
                try {
                    return test(all[i]!, q);
                } catch {
                    return false; // too large to compare: it isn't found, and the others are
                }
            })
            .map((d) => d.key);
    };
    return {
        decls,
        problems,
        failed,
        provesQuery: (query, among) => search(query, among, (d, q) => proves(d.prop, q)),
        matchQuery: (query, among) => search(query, among, (d, q) => proves(q, d.prop)),
        concludesQuery: (query, among) =>
            search(query, among, (d, q) => {
                const c = conclusionOf(d);
                return !!c && proves(q, c);
            }),
    };
}

/** What a declaration concludes, whatever its premises: worked out the first time it is asked. */
function conclusionOf(d: Declaration): Term | null {
    let c = concluded.get(d);
    if (c === undefined) {
        try {
            c = term(showProp(conclusion(parseProposition(new Printer().print(d.prop)))));
        } catch {
            c = null;
        }
        concluded.set(d, c);
        resetFills();
    }
    return c;
}

/** Whether a query parses as a proposition (so search can try formal matches). */
export function isProposition(src: string): boolean {
    try {
        term(src);
        return true;
    } catch {
        return false;
    }
}

/**
 * Unilog's printer writes `\X. f X` as just `f`, the same proposition. That loses the gap a quantifier is handed
 * (`none \X. perfect X` prints as `none perfect`), so for showing a proposition the gaps are kept as written:
 * the same normal form, without that one step.
 */
function keepGaps(t: Term): Term {
    t = whnf(t);
    switch (t.k) {
        case 'app':
            return app(keepGaps(t.fn), keepGaps(t.arg));
        case 'imp':
            return imp(keepGaps(t.from), keepGaps(t.to));
        case 'all':
        case 'lam':
            return { ...t, body: keepGaps(t.body) };
        default:
            return t;
    }
}
export function display(t: Term, printer = new Printer()): string {
    // The printer's own walk, on a term already in normal form: print() would normalize it again, gaps and all.
    return (printer as unknown as { show(t: Term, scope: string[], tail: boolean): string }).show(
        keepGaps(t),
        [],
        true,
    );
}

/** A proposition as syntax, for rendering it in words. Throws a UnilogError with a message if it doesn't parse. */
export function syntax(src: string): PropExpr {
    return parseProposition(src);
}

/** Checks a proposition fully (well formed, and no self-application). Returns the error message, if any. */
export function propositionError(src: string): string | undefined {
    try {
        term(src);
        return undefined;
    } catch (e) {
        return reasonOf(e);
    }
}
