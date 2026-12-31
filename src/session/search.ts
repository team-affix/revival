// Search: everything there is to find, and what a query finds in it. It gives data; src/shell/results.ts draws it.
import type { Theorem } from '../model/source';
import * as Unilog from '../unilog';
import { pkgOf, type Load, type Session } from './session';

/** What a query found: theorems, by how they match, and all of those it looked through. */
export interface Found {
    all: Theorem[];
    groups: [string, Theorem[]][];
}

export function createSearch(session: Session) {
    const { browseLoad, loadOf } = session;

    /**
     * Everything there is to search: the set being worked in, the other open sets, then the packages no open set
     * has, such as those only the IPFS node keeps. Each theorem is in it once, with the load that Unilog's own
     * queries can find it in. While a theorem is written, only what its proof can use.
     */
    function searchable(writing: boolean): { L: Load; mine: Set<string> }[] {
        const out: { L: Load; mine: Set<string> }[] = [];
        const done = new Set<string>();
        const add = (L: Load, names: string[]) => {
            const mine = new Set(names.filter((n) => !done.has(n)));
            mine.forEach((n) => done.add(n));
            if (mine.size) out.push({ L, mine });
        };
        if (session.mine) add(session.loaded, session.loaded.names);
        if (writing) return out;
        for (const r of session.open) if (r !== session.mine) add(loadOf(r), loadOf(r).names);
        // A package others depend on is in their trees: starting from the others, each is loaded once.
        const used = new Set(session.packages.flatMap((p) => p.deps));
        for (const p of [...session.packages].sort((a, b) => Number(used.has(a.cid)) - Number(used.has(b.cid)))) {
            if (done.has(p.cid)) continue;
            const L = browseLoad(p.cid);
            // If something in its tree doesn't check, the others in it get a load of their own.
            add(L, L.problems.length ? [p.cid] : L.names);
        }
        return out;
    }

    /** What `q` finds: by name, by symbol, by pattern, and in the text. */
    function find(q: string, writing: boolean): Found {
        const places = searchable(writing);
        const all = places.flatMap(({ L, mine }) => L.decls.filter((d) => mine.has(pkgOf(d))));
        const lower = q.toLowerCase();
        const groups: [string, Theorem[]][] = [];
        const named = all.filter((d) => d.name.toLowerCase().includes(lower) || d.module.toLowerCase().includes(lower));
        if (named.length) groups.push(['Names', named]);
        if (/^[a-z0-9_']+$/.test(q)) {
            const word = new RegExp(`(^|[^A-Za-z0-9_'])${q.replace(/'/g, "\\'")}($|[^A-Za-z0-9_'])`);
            const sym = all.filter((d) => word.test(d.prop));
            if (sym.length) groups.push([`Using the symbol ${q}`, sym]);
        }
        if (/[\s\\=]/.test(q) && Unilog.isProposition(q)) {
            const get = (query: (L: Load) => string[]) =>
                places.flatMap(({ L, mine }) =>
                    query(L)
                        .map((k) => L.byKey.get(k))
                        .filter((d): d is Theorem => !!d && mine.has(pkgOf(d))),
                );
            const proves = get((L) => L.provesQuery(q));
            const match = get((L) => L.matchQuery(q)).filter((d) => !proves.includes(d));
            const concl = get((L) => L.concludesQuery(q)).filter((d) => !proves.includes(d) && !match.includes(d));
            if (proves.length) groups.push(['Proves this', proves]);
            if (match.length) groups.push(['Matches this pattern', match]);
            if (concl.length) groups.push(['Concludes this', concl]);
        }
        const text = all.filter(
            (d) => !groups.some(([, ds]) => ds.includes(d)) && `${d.desc} ${d.src}`.toLowerCase().includes(lower),
        );
        if (text.length) groups.push(['In the text', text]);
        return { all, groups };
    }
    return { find };
}
