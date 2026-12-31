import { describe, expect, it } from 'vitest';
import { Layout, namesThatFit, type GraphGroup, type GraphLink, type GraphNode, type Name } from '../src/ui/graph';

const box = (x0: number, y0: number, w = 40, h = 10) => ({ x0, y0, x1: x0 + w, y1: y0 + h });
const name = (id: string, ...at: Name['at']): Name => ({ id, at });

describe('the names there is room for', () => {
    it('shows the first of two that would cover one another, and every one that covers nothing', () => {
        const fit = namesThatFit([name('a', box(0, 0)), name('b', box(20, 5)), name('c', box(300, 0))]);
        expect([...fit.keys()]).toEqual(['a', 'c']);
    });
    it('uses another of its places when the first is taken', () => {
        const fit = namesThatFit([name('a', box(0, 0)), name('b', box(20, 5), box(20, 40))]);
        expect(fit.get('b')).toBe(1);
    });
    it('covers no dot but its own, and nothing already taken', () => {
        const dots = [
            { id: 'a', ...box(0, 0, 8, 8) },
            { id: 'b', ...box(500, 0, 8, 8) },
        ];
        const names = [name('a', box(0, 0)), name('c', box(490, 0)), name('d', box(200, 0))];
        expect([...namesThatFit(names, dots, [box(210, 0)]).keys()]).toEqual(['a']);
    });
    it('always shows what is selected', () => {
        const fit = namesThatFit([name('a', box(0, 0)), { ...name('b', box(5, 0)), always: true }]);
        expect(fit.get('b')).toBe(0);
    });
});

/** Three packages in two rows, each with two modules of `size` theorems, linked within and across them. */
function graph(size = 6) {
    const nodes: GraphNode[] = [],
        links: GraphLink[] = [],
        groups: GraphGroup[] = [];
    for (const p of ['a', 'b', 'c']) {
        groups.push({ id: p, label: p, rect: true, row: p === 'a' ? 0 : 1, at: { x: 0, y: 0 } });
        for (const m of ['x', 'y']) {
            groups.push({ id: p + m, label: m, parent: p });
            for (let i = 0; i < size; i++) {
                nodes.push(theorem(`${p}${m}${i}`, p, m));
                if (i) links.push({ source: `${p}${m}${i}`, target: `${p}${m}${i >> 1}` });
            }
            if (p !== 'a') links.push({ source: 'ax0', target: `${p}${m}0`, strength: 0.03 });
        }
    }
    return { nodes, links, groups };
}
const theorem = (id: string, p: string, m: string): GraphNode => ({
    id,
    r: 10,
    group: p + m,
    anchor: { x: m === 'x' ? -110 : 110, y: 0, s: 1, in: p },
});
const physics = { linkDistance: 34, linkStrength: 0.25, charge: 320, anchor: 0.2, collide: 16 };
type Given = ReturnType<typeof graph>;
const places = (l: Layout<GraphNode>) => new Map([...l.byId].map(([id, n]) => [id, [n.x, n.y] as const]));
const laidOut = ({ nodes, links, groups }: Given) => {
    const l = new Layout<GraphNode>(physics);
    l.set(nodes, links, groups, true);
    return l;
};
/** How far what is in both went, at most. */
function furthest(a: ReturnType<typeof places>, b: ReturnType<typeof places>) {
    let d = 0;
    for (const [id, [x, y]] of a) {
        const to = b.get(id);
        if (to) d = Math.max(d, Math.hypot(to[0] - x, to[1] - y));
    }
    return d;
}

describe('where everything goes', () => {
    it('is the same every time, whatever order the nodes and links come in', () => {
        const again = graph();
        again.nodes.reverse();
        again.links.reverse();
        expect(furthest(places(laidOut(graph())), places(laidOut(again)))).toBeLessThan(0.001);
    });
    it('is the same laid out afresh, whatever was shown before', () => {
        const l = laidOut(graph(3));
        const { nodes, links, groups } = graph();
        l.set(nodes, links, groups, true);
        expect(furthest(places(laidOut(graph())), places(l))).toBeLessThan(0.001);
    });
    it('does not move when the same is given again', () => {
        const l = laidOut(graph());
        const before = places(l);
        const { nodes, links, groups } = graph();
        expect(l.set(nodes, links, groups, false)).toBe(false);
        expect(furthest(before, places(l))).toBe(0);
    });
    it('stays put when a theorem is added, which finds room of its own', () => {
        const l = laidOut(graph());
        const before = places(l);
        const { nodes, links, groups } = graph();
        nodes.push(theorem('new', 'b', 'x'));
        l.set(nodes, [...links, { source: 'new', target: 'bx0' }], groups, false);
        expect(furthest(before, places(l))).toBeLessThan(12);
        const at = l.byId.get('new')!;
        for (const n of l.nodes) if (n !== at) expect(Math.hypot(n.x - at.x, n.y - at.y)).toBeGreaterThan(n.r + at.r);
    });
    it('keeps boxes in their rows, apart', () => {
        const l = laidOut(graph(12));
        const [a, b, c] = ['a', 'b', 'c'].map((id) => l.hulls().find((h) => h.g.id === id)!.box!);
        expect(b!.y0 - a!.y1).toBeGreaterThan(90);
        expect(c!.x0 - b!.x1).toBeGreaterThan(50);
    });
});
