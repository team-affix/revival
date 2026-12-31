// Search: everything there is to find, and what a query finds in it. It gives data; src/shell/results.ts draws it.
import { moduleOfPath, type Theorem } from '../model/source';
import * as Unilog from '../unilog';
import { localPath, pkgOfFile, type Load, type Session } from './session';

/** What a query found so far. */
export interface Found {
    /** The theorems it looked through. */
    all: Theorem[];
    /** Those it found, by how they match. */
    groups: [string, Theorem[]][];
    /** What it couldn't look through: packages and drafts with modules that can't be read. */
    unread: Unread[];
    /** Whether it has looked through everything there is. */
    done: boolean;
}
/** A package or draft with modules that Revival couldn't read, so nothing in them is found. */
export interface Unread {
    pkg: string;
    modules: string[];
    /** The CIDs of what it depends on, directly or not, that isn't on this computer. */
    missing: string[];
    /** Why the first of those modules can't be read, as Unilog says it. */
    problem: Unilog.Problem;
}

/** Theorems to look through: those of `mine`, some of the packages in a load, that Unilog's queries can find in it. */
interface Place {
    L: Load;
    mine: Set<string>;
}

const KINDS = ['name', 'symbol', 'proves', 'matches', 'concludes', 'text'] as const;
type Hits = Record<(typeof KINDS)[number], Theorem[]>;

/** How long a search, or loading in the background, goes on before it lets the window answer, in milliseconds. */
const SLICE = 12;
/** How often a search that is still going shows what it has. */
const SHOW = 150;

/** What `q` finds in one place. */
function look({ L, mine }: Place, q: string, hits: Hits, all: Theorem[]): void {
    const lower = q.toLowerCase();
    const word = /^[a-z0-9_']+$/.test(q) ? new RegExp(`(^|[^A-Za-z0-9_'])${q}($|[^A-Za-z0-9_'])`) : null;
    const among = (d: Unilog.Decl) => mine.has(pkgOfFile(d.file));
    const asked = /[\s\\=]/.test(q) && Unilog.isProposition(q);
    const proves = new Set(asked ? L.provesQuery(q, among) : []);
    const matches = new Set(asked ? L.matchQuery(q, among) : []);
    const concludes = new Set(asked ? L.concludesQuery(q, among) : []);
    for (const d of L.decls) {
        if (!among(d)) continue;
        all.push(d);
        const named = d.name.toLowerCase().includes(lower) || d.module.toLowerCase().includes(lower);
        const symbol = !!word?.test(d.prop);
        // The first of these that is so says the most.
        const how = proves.has(d.key)
            ? 'proves'
            : matches.has(d.key)
              ? 'matches'
              : concludes.has(d.key)
                ? 'concludes'
                : null;
        if (named) hits.name.push(d);
        if (symbol) hits.symbol.push(d);
        if (how) hits[how].push(d);
        if (!named && !symbol && !how && `${d.desc} ${d.src}`.toLowerCase().includes(lower)) hits.text.push(d);
    }
}

/** Goes through steps without holding up the window: `each` is told of every one. Gives a way to stop. */
function slowly<T>(steps: Generator<T>, each?: (step: T) => void): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
        const until = performance.now() + SLICE;
        do {
            const step = steps.next();
            if (step.done) return;
            each?.(step.value);
        } while (performance.now() < until);
        timer = setTimeout(go);
    };
    go();
    return () => clearTimeout(timer);
}

export function createSearch(session: Session) {
    const { browseLoad, isLocal, known, loadOf, treeOf, wants } = session;

    /** The files of a package that aren't read in a load, and why. */
    const failedOf = (L: Load, pkg: string) => [...L.failed].filter(([file]) => pkgOfFile(file) === pkg);

    /**
     * Everything there is to search: the set being worked in, the other open sets, then the packages no open set
     * has, such as those only the IPFS node keeps. Each theorem is in it once, with the load that Unilog's own
     * queries can find it in. While a theorem is written, only what its proof can use. It loads one tree at a time,
     * so that whoever goes through it can stop in between.
     */
    function* places(writing: boolean): Generator<Place> {
        const done = new Set<string>();
        function* add(L: Load, root: string): Generator<Place> {
            // A package can be unreadable in this tree and fine by itself: beside one with a module of the same
            // name, say. It is looked through on its own then.
            const alone = writing
                ? []
                : L.names.filter((n) => n !== root && !isLocal(n) && !done.has(n) && failedOf(L, n).length);
            const mine = new Set(L.names.filter((n) => !done.has(n) && !alone.includes(n)));
            mine.forEach((n) => done.add(n));
            if (mine.size) yield { L, mine };
            for (const n of alone) if (!done.has(n)) yield* add(browseLoad(n), n);
        }
        if (session.mine) yield* add(session.loaded, session.mine);
        if (writing) return;
        for (const r of [...session.open]) if (r !== session.mine) yield* add(loadOf(r), r);
        // A package others depend on is in their trees: starting from the others, each is loaded once.
        const used = new Set(session.packages.flatMap((p) => p.deps));
        for (const p of [...session.packages].sort((a, b) => Number(used.has(a.cid)) - Number(used.has(b.cid))))
            if (!done.has(p.cid)) yield* add(browseLoad(p.cid), p.cid);
    }

    const unreadIn = ({ L, mine }: Place): Unread[] =>
        !L.failed.size
            ? []
            : [...mine].flatMap((pkg) => {
                  const failed = failedOf(L, pkg);
                  if (!failed.length) return [];
                  const modules = failed.map(([file]) => moduleOfPath(localPath(file))).sort();
                  const missing = [...new Set(treeOf(pkg).flatMap(wants))].filter((c) => !known(c));
                  return [{ pkg, modules, missing, problem: failed[0]![1] }];
              });

    /** Goes through every place, a step at a time. Each step gives a way to see what is found so far. */
    function* finding(q: string, writing: boolean): Generator<{ done: boolean; found: () => Found }> {
        const hits: Hits = { name: [], symbol: [], proves: [], matches: [], concludes: [], text: [] };
        const all: Theorem[] = [];
        const unread: Unread[] = [];
        const heading: Record<keyof Hits, string> = {
            name: 'Names',
            symbol: `Using the symbol ${q}`,
            proves: 'Proves this',
            matches: 'Matches this pattern',
            concludes: 'Concludes this',
            text: 'In the text',
        };
        const step = (done: boolean) => ({
            done,
            found: (): Found => ({
                all: [...all],
                groups: KINDS.filter((k) => hits[k].length).map((k) => [heading[k], [...hits[k]]]),
                unread: [...unread],
                done,
            }),
        });
        for (const place of places(writing)) {
            yield step(false); // it may have been loaded just now, which takes a while
            look(place, q, hits, all);
            unread.push(...unreadIn(place));
            yield step(false);
        }
        yield step(true);
    }

    /** What `q` finds: by name, by symbol, by pattern, and in the text. All of it at once, however long it takes. */
    function find(q: string, writing: boolean): Found {
        for (const s of finding(q, writing)) if (s.done) return s.found();
        throw new Error('A search always ends');
    }

    let stopFinding: (() => void) | undefined;
    let stopLoading: (() => void) | undefined;
    /**
     * Finds `q` without holding up the window, however much there is: `show` is given what it has so far now and
     * then, and last, with `done`, everything. When it is all loaded, that is usually before this returns. A new
     * search stops the one before it. Gives a way to stop it.
     */
    function start(q: string, writing: boolean, show: (found: Found) => void): () => void {
        stopFinding?.();
        let shown = performance.now();
        return (stopFinding = slowly(finding(q, writing), (s) => {
            const now = performance.now();
            if (!s.done && now - shown < SHOW) return;
            shown = now;
            show(s.found());
        }));
    }
    /**
     * Loads everything there is to search, without holding up the window, so that the first search has nothing to wait
     * for: to call when Revival starts, and when packages arrive. `then` is told once it is all loaded.
     */
    function warm(then?: () => void): void {
        stopLoading?.();
        function* loading() {
            yield* places(false);
            then?.();
        }
        stopLoading = slowly(loading());
    }
    return { find, start, warm };
}
