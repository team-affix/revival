// Where things go in the theorems graph: a package's modules round each other, and the packages in rows, each under
// what depends on it. Only sizes and places: no drawing.
import type { Session } from '../session/session';
import { pkgRegion } from '../shell/parts';
import type { GraphGroup } from '../ui/graph';

interface Region {
    path: string;
    mod: boolean;
    kids: Region[];
}
/**
 * Places items round a centre one (if there is one), far enough apart for their sizes. Returns where each one
 * goes, and how far they reach from the middle.
 */
function arrange<I>(items: I[], centre: I | null, sizeOf: (i: I) => number) {
    const mid = centre ?? (items.length === 1 ? items[0]! : null);
    const ring = items.filter((i) => i !== mid);
    const at = new Map<I, { x: number; y: number }>();
    if (mid != null) at.set(mid, { x: 0, y: 0 });
    const R = ring.length
        ? Math.max(200 + 40 * ring.length, (mid != null ? sizeOf(mid) : 0) + Math.max(...ring.map(sizeOf)) + 40)
        : 0;
    let halfW = mid != null ? sizeOf(mid) : 0,
        halfH = halfW;
    ring.forEach((t, i) => {
        const a = (i / ring.length) * 2 * Math.PI - Math.PI / 2 + (mid != null ? 0.5 : 0);
        const x = R * Math.cos(a) * 1.3,
            y = R * Math.sin(a);
        at.set(t, { x, y });
        halfW = Math.max(halfW, Math.abs(x) + sizeOf(t));
        halfH = Math.max(halfH, Math.abs(y) + sizeOf(t));
    });
    return { at, halfW, halfH };
}

export function createLayout({ colorIndex, colorOf, depsOf, isLocal, known }: Session) {
    /**
     * One package's regions: its modules, nested by their dotted names. Ethics.Kant and Ethics.Core, in one package,
     * are circles inside an Ethics circle; a name part with a single module under it, and no theorems of its own, is
     * folded into that module (Logic.Prelude is one circle). Returns the regions, where each module's theorems
     * gather (from the package's middle), and how far they reach.
     */
    function packageRegions(pkg: string, mods: string[], count: (module: string) => number) {
        interface Trie {
            path: string;
            kids: Map<string, Trie>;
            mod: boolean;
        }
        const fold = (t: Trie): Region => {
            const kids = [...t.kids.values()].map(fold);
            return !t.mod && kids.length === 1 && t.path ? kids[0]! : { path: t.path, mod: t.mod, kids };
        };
        const root: Trie = { path: '', kids: new Map(), mod: false };
        for (const m of mods) {
            let t = root;
            m.split('.').forEach((part, i, parts) => {
                if (!t.kids.has(part))
                    t.kids.set(part, { path: parts.slice(0, i + 1).join('.'), kids: new Map(), mod: false });
                t = t.kids.get(part)!;
            });
            t.mod = true;
        }
        const groups: GraphGroup[] = [];
        const anchors = new Map<string, { x: number; y: number }>();
        const spread = (t: Region) => (t.kids.length > 1 || t.mod ? 40 + 20 * t.kids.length : 0);
        // Roughly how big a region will be, so that regions start far enough apart.
        const size = (t: Region): number => {
            const own = 24 + 16 * Math.sqrt(t.mod ? count(t.path) : 0);
            return t.kids.length ? Math.max(own, spread(t) * 1.2 + Math.max(...t.kids.map(size)) + 20) : own;
        };
        const visit = (t: Region, parent: Region | null, x: number, y: number) => {
            groups.push({
                id: `${pkg}::${t.path}`,
                parent: parent ? `${pkg}::${parent.path}` : pkgRegion(pkg),
                label: parent ? t.path.slice(parent.path.length + 1) : t.path,
                style: `--c:${colorOf(pkg)}`,
                cls: `${t.mod ? 'module' : 'part'}${isLocal(pkg) ? ' mine' : ''}`,
            });
            anchors.set(t.path, { x, y });
            const rr = spread(t);
            t.kids.forEach((k, i) => {
                const a = (i / t.kids.length) * 2 * Math.PI - Math.PI / 2 + 0.3;
                visit(k, t, x + rr * Math.cos(a) * 1.2, y + rr * Math.sin(a));
            });
        };
        const top = arrange(fold(root).kids, null, size);
        for (const [t, a] of top.at) visit(t, null, a.x, a.y);
        return { groups, anchors, halfW: top.halfW, halfH: top.halfH };
    }

    /**
     * Where each package's box goes: the open folders (or the package being browsed) in a row at the top, and what
     * they depend on in rows below, each package in the row of its longest path from the top, so that every arrow
     * points down. A row is ordered by where what depends on each of its packages is, which keeps arrows short.
     */
    function packagePlaces(pkgs: string[], top: string[], sizeOf: (p: string) => { w: number; h: number }) {
        const depth = new Map<string, number>();
        const walk = (p: string, d: number) => {
            if (!known(p) || (depth.get(p) ?? -1) >= d) return;
            depth.set(p, d);
            for (const c of depsOf(p)) walk(c, d + 1);
        };
        for (const r of top) walk(r, 0);
        const byDepth = new Map<number, string[]>();
        for (const p of pkgs) {
            const d = depth.get(p) ?? 0;
            (byDepth.get(d) ?? byDepth.set(d, []).get(d)!).push(p);
        }
        const rows = [...byDepth.keys()].sort((a, b) => a - b).map((d) => byDepth.get(d)!);
        const place = new Map<string, number>(); // across its row, from 0 to 1
        rows.forEach((row, i) => {
            const key = (p: string) => {
                if (i === 0) return top.includes(p) ? top.indexOf(p) : top.length + colorIndex(p);
                const ups = pkgs
                    .filter((q) => place.has(q) && known(q) && depsOf(q).includes(p))
                    .map((q) => place.get(q)!);
                return ups.length ? ups.reduce((a, b) => a + b, 0) / ups.length : 2;
            };
            const keys = new Map(row.map((p) => [p, key(p)]));
            row.sort((a, b) => keys.get(a)! - keys.get(b)! || colorIndex(a) - colorIndex(b));
            row.forEach((p, j) => place.set(p, (j + 0.5) / row.length));
        });
        // Where each box starts: the graph then moves it into its row by the size it really is.
        const gapX = 60,
            gapY = 130; // room for the arrows
        const heights = rows.map((row) => Math.max(...row.map((p) => sizeOf(p).h)));
        const out = new Map<string, { x: number; y: number }>();
        let y = -(heights.reduce((a, b) => a + b, 0) + gapY * (rows.length - 1)) / 2;
        rows.forEach((row, i) => {
            const ws = row.map((p) => sizeOf(p).w);
            let x = -(ws.reduce((a, b) => a + b, 0) + gapX * (row.length - 1)) / 2;
            row.forEach((p, j) => {
                out.set(p, { x: x + ws[j]! / 2, y: y + heights[i]! / 2 });
                x += ws[j]! + gapX;
            });
            y += heights[i]! + gapY;
        });
        return { at: out, rows };
    }
    return { packageRegions, packagePlaces };
}
