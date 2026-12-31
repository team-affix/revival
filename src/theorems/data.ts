// Theorems, for the Theorems page: which are in scope, which are selected, what each rests on, and what an edit
// would write. No drawing.
import { appendDecl, importsOf, replaceSpan, type Theorem } from '../model/source';
import { pkgOf, type Load, type Session } from '../session/session';
import type { UiState } from '../shell/state';
import { atomsOf } from '../ui/words';
import * as Unilog from '../unilog';

export function createTheoremsData(session: Session, state: UiState) {
    const { browseLoad } = session;

    const writing = () => !!state.form && (state.form.mode === 'new' || state.form.mode === 'edit');
    const currentLoad = (): Load => (state.scope.kind === 'browse' ? browseLoad(state.scope.name) : session.loaded);
    /** The theorems selected, in the order they were chosen: the last is state.sel. */
    const chosen = (): string[] => {
        if (!state.sel) return [];
        const L = currentLoad();
        const also = state.alsoFor === state.sel ? state.also.filter((k) => k !== state.sel && L.byKey.has(k)) : [];
        return [...also, state.sel];
    };
    // Graph ids say which package holds a theorem: "<package>::Module.name". Each package is drawn once, so each of
    // its theorems is too, however many open sets hold it. `L` is the load the key is from.
    const gid = (k: string, L: Load = currentLoad()) => {
        const d = L.byKey.get(k);
        return `${d ? pkgOf(d) : session.mine}::${k}`;
    };
    const splitId = (id: string): [string, string] => {
        const i = id.indexOf('::');
        return [id.slice(0, i), id.slice(i + 2)];
    };
    const underModule = (d: Theorem, m: string) => d.module === m || d.module.startsWith(`${m}.`);
    function inScope(d: Theorem) {
        const s = state.scope;
        if (s.kind === 'module') return underModule(d, s.name);
        if (s.kind === 'browse') return pkgOf(d) === s.name && (s.module === undefined || underModule(d, s.module));
        if (s.kind === 'package') return pkgOf(d) === s.name;
        return true;
    }
    /** What the selected theorem rests on, and what uses it, transitively. */
    function related(L: Load = currentLoad()): Map<string, 'rests on' | 'uses it'> {
        const rel = new Map<string, 'rests on' | 'uses it'>();
        const d = state.sel ? L.byKey.get(state.sel) : undefined;
        if (!d || chosen().length > 1) return rel;
        const down = (k: string) => {
            for (const u of L.byKey.get(k)?.uses || [])
                if (!rel.has(u)) {
                    rel.set(u, 'rests on');
                    down(u);
                }
        };
        const up = (k: string) => {
            for (const u of L.usedBy.get(k) || [])
                if (!rel.has(u)) {
                    rel.set(u, 'uses it');
                    up(u);
                }
        };
        down(d.key);
        up(d.key);
        return rel;
    }
    /**
     * Every theorem whose proof uses this one, in any package Revival has loaded, open or not: each once. `whole` is
     * whether that is every package it has. One that isn't loaded yet may use it too (the search's `warm` loads them).
     */
    function usedByAll(pkg: string, key: string): { theorems: Theorem[]; whole: boolean } {
        const loads = new Set([session.loaded, ...session.loads.values(), ...session.browse.values()]);
        const theorems = new Map<string, Theorem>();
        const names = new Set<string>();
        for (const L of loads) {
            L.names.forEach((n) => names.add(n));
            const d = L.byKey.get(key);
            if (!d || pkgOf(d) !== pkg) continue; // another package's, of the same name
            for (const k of L.usedBy.get(key) ?? []) theorems.set(gid(k, L), L.byKey.get(k)!);
        }
        const whole = [...session.open, ...session.packages.map((p) => p.cid)].every((n) => names.has(n));
        return { theorems: [...theorems.values()], whole };
    }
    /** A module's region in the graph, or a name part's (like Ethics): in the package that holds what is under it. */
    function regionOf(m: string): string {
        const d = currentLoad().decls.find((x) => underModule(x, m));
        return `${d ? pkgOf(d) : session.mine}::${m}`;
    }

    // ---------- Writing ----------

    /** The file with the theorem being edited replaced by `text` (or removed, for null), or with `text` added at the end. */
    function withDecl(file: string, text: string | null): string {
        const cur = session.files[file] ?? '';
        if (state.form?.mode === 'edit' && state.form.key) {
            const d = session.loaded.byKey.get(state.form.key);
            if (d) return replaceSpan(cur, d, text);
        }
        return text === null ? cur : appendDecl(cur, text);
    }

    /** Every symbol the set being worked in uses, and in how many theorems. Asked again at each key typed. */
    function knownAtoms(): Map<string, number> {
        const L = session.loaded;
        let n = atomsIn.get(L);
        if (n) return n;
        atomsIn.set(L, (n = new Map<string, number>()));
        for (const d of L.decls) {
            try {
                for (const a of atomsOf(Unilog.syntax(d.prop))) n.set(a, (n.get(a) || 0) + 1);
            } catch {
                // A proposition Unilog printed always parses; skip it if not.
            }
        }
        return n;
    }
    const atomsIn = new WeakMap<Load, Map<string, number>>();

    /** Modules the proof names but the module being written in doesn't import, each with the names that need it. */
    function wantedImports(proof: string, file: string, mod: string): Map<string, Set<string>> {
        const L = session.loaded;
        const imported = new Set([mod, ...importsOf(session.files[file] ?? '')]);
        const modules = new Set(L.decls.map((d) => d.module));
        const want = new Map<string, Set<string>>(); // module -> the names that need it
        const need = (m: string, tok: string) => (want.get(m) || want.set(m, new Set()).get(m)!).add(tok);
        for (const tok of proof.match(/[A-Za-z0-9_'.]+/g) || []) {
            const parts = tok.split('.');
            if (parts.length > 1) {
                const m = parts.slice(0, -1).join('.');
                if (modules.has(m) && !imported.has(m)) need(m, tok);
                continue;
            }
            const has = L.decls.filter((d) => d.name === tok);
            if (has.length && !has.some((d) => imported.has(d.module))) for (const d of has) need(d.module, tok);
        }
        return want;
    }

    return {
        writing,
        currentLoad,
        chosen,
        gid,
        splitId,
        underModule,
        inScope,
        related,
        usedByAll,
        regionOf,
        withDecl,
        knownAtoms,
        wantedImports,
    };
}
export type TheoremsData = ReturnType<typeof createTheoremsData>;
