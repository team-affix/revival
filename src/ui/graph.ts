// A small force-directed graph in SVG, with no libraries: nodes repel each other, links pull like springs, and
// each node drifts toward an anchor (its module's region). Regions can be linked too, with an arrow from one box to
// another. Drag a node to move it and the rest follow; drag the background to pan; scroll to zoom. Used for the
// theorems, modules and packages graphs.

import '../styles/graph-labels.css';

const NS = 'http://www.w3.org/2000/svg';
export type Make = <K extends keyof SVGElementTagNameMap>(
    tag: K,
    attrs?: Record<string, string | number>,
    parent?: Element,
) => SVGElementTagNameMap[K];
export const make: Make = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (parent) parent.appendChild(e);
    return e;
};
// Outside a browser (in the unit tests) there is nothing to move.
const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? { matches: true };

/**
 * Where a node drifts to, and how firmly (`s`, or `sx` and `sy` for each axis). With `in`, the place is from the
 * middle of that box, which the graph moves as it lays its boxes out in rows.
 */
export interface Anchor {
    x: number;
    y: number;
    s?: number;
    sx?: number;
    sy?: number;
    in?: string;
}

/** A node as the app gives it. The graph adds its position (`Placed`) and keeps it across `setData`. */
export interface GraphNode {
    id: string;
    r: number;
    group?: string;
    anchor?: Anchor;
    cls?: string;
    style?: string;
    aria?: string;
    labelWidth?: number;
}
interface Spot {
    x: number;
    y: number;
    vx: number;
    vy: number;
    fx?: number | null;
    fy?: number | null;
    /** While others settle round it: where it stays, from its anchor. */
    hold?: { x: number; y: number } | null;
}
export interface Placed extends Spot {
    el: SVGGElement;
}

export interface GraphLink {
    source: string;
    target: string;
    cls?: string;
    strength?: number;
    bend?: number;
}
interface LaidLink<N> extends GraphLink {
    s: N;
    t: N;
    /** For a link from one box in rows to another: how much it moves each end, less the more of them the end has. */
    across?: [number, number];
}
interface Link<N> extends LaidLink<N> {
    el: SVGPathElement;
}

/**
 * A region: a circle round its nodes (a module), a dashed box with its name at the top (`box`, an open folder), or a
 * smaller rounded rectangle with its name at the bottom (`rect`, a package it depends on).
 */
export interface GraphGroup {
    id: string;
    label: string;
    parent?: string | null;
    box?: boolean;
    rect?: boolean;
    /**
     * Lays the box out in rows of boxes, this one in row `row`: top to bottom, each row left to right in the order
     * the groups are given, a gap apart, by the size each box really is. `at` is where it starts.
     */
    row?: number;
    at?: { x: number; y: number };
    cls?: string;
    style?: string;
    /** What clicking its label does, for screen readers (by default: about this belief set, or this module). */
    what?: string;
    /** Its label goes under its circle, not over it: for a circle round circles that have labels of their own. */
    under?: boolean;
}
/** An arrow from one box to another: from a package to a package it depends on. */
export interface GroupLink {
    source: string;
    target: string;
    cls?: string;
}

/** A region, as the layout knows it. */
interface Region<N> extends GraphGroup {
    /** Where a box in rows is: what the anchors `in` it are from. */
    pos: { x: number; y: number };
    depth: number;
    /** The nodes in it, and in the regions inside it. */
    members: N[];
    /** The nodes in it and in no region inside it, and the regions right inside it. */
    own: N[];
    inner: Region<N>[];
    /** The regions it is in, and the ones in it: itself too. */
    lineage: Region<N>[];
    /** Whether it is the only region in the one round it. */
    alone: boolean;
}

interface Group<N> extends Region<N> {
    el: SVGGElement;
    circle: SVGCircleElement | SVGRectElement;
    text: SVGTextElement;
    /** Which of its places its name takes (`namePlaces`). */
    place: number;
}

/**
 * A node's name, and the line under it if it has one: how far down it starts and ends, and how wide each is. A name
 * with no line under it can go over its node instead (`over`).
 */
interface NodeText {
    label: SVGTextElement;
    sub: SVGTextElement | null;
    over: boolean;
    top: number;
    mid: number;
    end: number;
    w: number;
    subW: number;
}

interface Box {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
interface Hull<G> {
    g: G;
    cx: number;
    cy: number;
    R: number;
    box?: Box;
}

/** A name that could be shown, on screen: where it goes (the first of `at` that is free), in order of importance.
 * A place it can't take is null. */
export interface Name {
    id: string;
    at: (Box | null)[];
    /** Shown whatever it covers: the name of what is selected. */
    always?: boolean;
}

/**
 * Which names there is room for. Each in turn takes the first of its places where it covers no name placed before it
 * and, when `dots` are given, no dot but its own. Gives the place each one takes, by id; the others are left out.
 */
export function namesThatFit(names: Name[], dots: (Box & { id: string })[] = [], taken: Box[] = []) {
    // What is already there, by the squares of a grid it touches, so that each name is compared only with its neighbours.
    const side = 80;
    const grid = new Map<string, (Box & { id?: string })[]>();
    const squares = (b: Box) => {
        const out: string[] = [];
        for (let i = Math.floor(b.x0 / side); i <= Math.floor(b.x1 / side); i++)
            for (let j = Math.floor(b.y0 / side); j <= Math.floor(b.y1 / side); j++) out.push(`${i},${j}`);
        return out;
    };
    const put = (b: Box & { id?: string }) => {
        for (const q of squares(b)) (grid.get(q) ?? grid.set(q, []).get(q)!).push(b);
    };
    const free = (b: Box, id: string) =>
        !squares(b).some((q) =>
            grid.get(q)?.some((o) => o.id !== id && b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1),
        );
    dots.forEach(put);
    taken.forEach(put);
    const out = new Map<string, number>();
    for (const n of names) {
        let i = n.at.findIndex((b) => b && free(b, n.id));
        if (i < 0 && n.always) i = 0;
        if (i < 0) continue;
        out.set(n.id, i);
        const b = n.at[i];
        if (b) put({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
    }
    return out;
}

export interface GraphOptions<N> {
    linkDistance?: number;
    linkStrength?: number;
    charge?: number;
    anchor?: number;
    collide?: number;
    /** No longer used: the graph finds the room names take by itself. */
    labelRoom?: number;
    renderNode?: (el: SVGGElement, n: N, make: Make) => void;
    onClick?: (id: string | null, e: Event) => void;
    onHover?: (n: N | null, e: Event) => void;
    onGroupClick?: (id: string) => void;
    /** Shift and a drag on the background draws a box: the nodes in it, when it is let go. */
    onBoxSelect?: (ids: string[]) => void;
}

type Five<X> = [X, X, X, X, X];
/** Two numbers from -0.5 to 0.5, always the same for the same text: where chance would do, but must not. */
function scatter(text: string): [number, number] {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    const next = () => {
        h = Math.imul(h ^ (h >>> 15), 2246822507);
        h = Math.imul(h ^ (h >>> 13), 3266489909);
        h ^= h >>> 16;
        return (h >>> 0) / 4294967296 - 0.5;
    };
    return [next(), next()];
}
/** How weak the forces are when everything counts as settled. */
const COLD = 0.002;
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** An anchor that moved less than this only shifts its nodes: a module that grew a little, say. */
const SHIFT = 30;

/**
 * Where everything goes, with nothing drawn. The same nodes, links and regions always end in the same places, whatever
 * order they are given in: a node starts beside its anchor, at a spot its id decides, and nothing is left to chance.
 */
export class Layout<N extends GraphNode> {
    nodes: (N & Spot)[] = [];
    links: LaidLink<N & Spot>[] = [];
    groups: Region<N & Spot>[] = [];
    byId = new Map<string, N & Spot>();
    groupById = new Map<string, Region<N & Spot>>();
    /** How hard everything still pulls. A drag keeps it warm. */
    alpha = 0;
    alphaTarget = 0;
    /** The nodes in the order the forces go through them, which the order they were given in must not change. */
    private order: (N & Spot)[] = [];
    /** Which nodes in `order` hold no place. */
    private loose: number[] = [];
    private outward: Region<N & Spot>[] = [];
    /** What the layout is of, to tell when the same is given again. */
    private key = '';

    constructor(
        private readonly o: Required<
            Pick<GraphOptions<N>, 'linkDistance' | 'linkStrength' | 'charge' | 'anchor' | 'collide'>
        >,
    ) {}

    /**
     * Takes in what to lay out, and settles it. Nodes that were there keep their place in their region, and new ones
     * find room beside them; it is all laid out afresh if `fresh`, or if most of it is new. Says whether anything moved.
     */
    set(input: N[], links: GraphLink[], groups: GraphGroup[], fresh: boolean): boolean {
        const nodes = input as (N & Spot & { x?: number })[];
        const old = this.byId;
        this.byId = new Map(nodes.map((n) => [n.id, n]));
        const added = nodes.filter((n) => {
            const was = old.get(n.id);
            if (!was) return true;
            const a = was.anchor,
                b = n.anchor;
            const dx = (b?.x ?? 0) - (a?.x ?? 0),
                dy = (b?.y ?? 0) - (a?.y ?? 0);
            if (a?.in !== b?.in || was.group !== n.group || Math.hypot(dx, dy) > SHIFT) return true;
            Object.assign(n, { x: was.x + dx, y: was.y + dy, vx: 0, vy: 0 });
            return false;
        });
        const afresh = fresh || added.length > nodes.length / 2;
        this.nodes = nodes;
        this.order = [...nodes].sort(byId);
        this.links = links
            .filter((l) => this.byId.has(l.source) && this.byId.has(l.target))
            .map((l) => ({ ...l, s: this.byId.get(l.source)!, t: this.byId.get(l.target)! }));
        const linkId = (l: GraphLink) => `${l.source}>${l.target}`;
        this.links.sort((a, b) => (linkId(a) < linkId(b) ? -1 : 1));
        const boxes = this.groupById;
        this.groups = groups as Region<N & Spot>[];
        this.groupById = new Map(this.groups.map((g) => [g.id, g]));
        // A box in rows keeps where it had moved to.
        for (const g of this.groups)
            g.pos = { ...((!afresh && boxes.get(g.id)?.pos) || { x: g.at?.x ?? 0, y: g.at?.y ?? 0 }) };
        this.nest();
        const key = JSON.stringify([
            this.order.map((n) => [n.id, n.group, n.anchor]),
            this.links.map(linkId),
            this.groups.map((g) => [g.id, g.parent, g.row]),
        ]);
        const same = key === this.key;
        this.key = key;
        if (same && !fresh) return false;
        for (const n of afresh ? nodes : added) {
            const [ax, ay] = this.anchorOf(n);
            const [dx, dy] = scatter(n.id);
            Object.assign(n, { x: ax + dx * 120, y: ay + dy * 120, vx: 0, vy: 0 });
        }
        // What was there holds its place while the rest finds its own, and moves only with its box or its region.
        const isNew = new Set(added);
        if (!afresh)
            for (const n of nodes)
                if (!isNew.has(n)) {
                    const [ax, ay] = this.anchorOf(n);
                    n.hold = { x: n.x - ax, y: n.y - ay };
                }
        this.loose = this.order.flatMap((n, i) => (n.hold ? [] : [i]));
        this.alpha = 1;
        this.alphaTarget = 0;
        while (this.alpha > COLD) this.tick(0.04);
        this.alpha = 0;
        for (const n of nodes) n.hold = null;
        return true;
    }

    /** Which regions are in which, and which nodes. */
    private nest(): void {
        const parentOf = (g: GraphGroup) => (g.parent != null ? this.groupById.get(g.parent) : undefined);
        for (const g of this.groups) {
            g.members = [];
            g.own = [];
            g.inner = this.groups.filter((c) => c.parent === g.id);
            g.alone = this.groups.filter((c) => c.parent === g.parent).length === 1;
            g.lineage = [];
        }
        for (const g of this.groups) {
            g.depth = -1;
            for (let a: Region<N & Spot> | undefined = g; a; a = parentOf(a)) {
                g.depth++;
                g.lineage.push(a);
                if (a !== g) a.lineage.push(g);
            }
        }
        for (const n of this.order) {
            const g = n.group != null ? this.groupById.get(n.group) : undefined;
            g?.own.push(n);
            for (let a = g; a; a = parentOf(a)) a.members.push(n);
        }
        const boxOf = (n: N) => {
            let g = n.group != null ? this.groupById.get(n.group) : undefined;
            for (let up = g; up; up = parentOf(up)) g = up;
            return g?.row === undefined ? undefined : g;
        };
        const across = this.links.filter((l) => boxOf(l.s) && boxOf(l.t) && boxOf(l.s) !== boxOf(l.t));
        const count = new Map<N, number>();
        for (const l of across) for (const n of [l.s, l.t]) count.set(n, (count.get(n) ?? 0) + 1);
        const share = (n: N) => Math.min(1, 4 / count.get(n)!);
        for (const l of across) l.across = [share(l.s), share(l.t)];
        this.outward = [...this.groups].sort((a, b) => b.depth - a.depth || byId(a, b));
    }

    /** Where a node's anchor is now: from the middle of its box, if it is anchored in one. */
    anchorOf(n: N): [number, number] {
        const an = n.anchor;
        if (!an) return [0, 0];
        const pos = an.in ? this.groupById.get(an.in)?.pos : undefined;
        return [(pos?.x ?? 0) + an.x, (pos?.y ?? 0) + an.y];
    }

    /**
     * Every two nodes push each other away: more the nearer they are, or, with `touching`, only when they are about to
     * touch. This is most of the work, so it goes through plain arrays. Two nodes that hold their places are left out.
     */
    private repel(touching: boolean): void {
        const ns = this.order,
            count = ns.length;
        const [xs, ys, vx, vy, rs] = [0, 1, 2, 3, 4].map(() => new Float64Array(count)) as Five<Float64Array>;
        ns.forEach((n, i) => {
            xs[i] = touching ? n.x + n.vx : n.x;
            ys[i] = touching ? n.y + n.vy : n.y;
            rs[i] = n.r;
        });
        const { collide } = this.o;
        const charge = this.o.charge * this.alpha;
        const loose = this.loose;
        for (let i = 0; i < count; i++) {
            const x = xs[i]!,
                y = ys[i]!,
                r = rs[i]! + collide;
            const holds = !!ns[i]!.hold;
            for (let at = 0, j = holds ? loose[0]! : i + 1; j < count; j = holds ? (loose[++at] ?? count) : j + 1) {
                if (holds && j < i) continue;
                let dx = xs[j]! - x,
                    dy = ys[j]! - y;
                const d2 = dx * dx + dy * dy;
                let f: number;
                if (touching) {
                    const min = r + rs[j]!;
                    if (d2 >= min * min) continue;
                    const d = Math.sqrt(d2) || 1;
                    f = ((min - d) / d) * 0.35;
                } else if (d2 > 250000) continue;
                else if (d2 < 1) {
                    [dx, dy] = scatter(ns[i]!.id + ns[j]!.id);
                    f = charge;
                } else f = charge / d2;
                vx[i]! -= dx * f;
                vy[i]! -= dy * f;
                vx[j]! += dx * f;
                vy[j]! += dy * f;
            }
        }
        ns.forEach((n, i) => {
            n.vx += vx[i]!;
            n.vy += vy[i]!;
        });
    }

    /**
     * One step: every force moves every node a little, less and less until nothing moves: `cooling` is how much less
     * each time.
     */
    tick(cooling = 0.0228): void {
        const ns = this.order,
            a = this.alpha,
            o = this.o;
        const push = (p: N & Spot, q: N & Spot, dx: number, dy: number, f: number) => {
            p.vx -= dx * f;
            p.vy -= dy * f;
            q.vx += dx * f;
            q.vy += dy * f;
        };
        this.repel(false);
        for (const l of this.links) {
            const s = l.s,
                t = l.t;
            const dx = t.x + t.vx - s.x - s.vx,
                dy = t.y + t.vy - s.y - s.vy;
            const d = Math.sqrt(dx * dx + dy * dy) || 1;
            const want = o.linkDistance + s.r + t.r;
            const pull = a * (l.strength ?? o.linkStrength) * 0.5;
            if (!l.across) {
                push(s, t, dx, dy, ((want - d) / d) * pull);
                continue;
            }
            // From box to box a link only leans its ends toward each other, however long it is and however many a node
            // has: pulled hard, they would stretch their boxes, which moves the boxes apart, which pulls harder.
            const lean = (Math.max(-60, want - d) / d) * pull;
            const [ls, lt] = l.across;
            s.vx -= dx * lean * ls;
            s.vy -= dy * lean * ls;
            t.vx += dx * lean * lt;
            t.vy += dy * lean * lt;
        }
        for (const n of ns) {
            const an: Anchor = n.anchor || { x: 0, y: 0, s: 0.3 };
            const [ax, ay] = this.anchorOf(n);
            n.vx += (ax - n.x) * (an.sx ?? an.s ?? 1) * o.anchor * a;
            n.vy += (ay - n.y) * (an.sy ?? an.s ?? 1) * o.anchor * a;
        }
        this.repel(true);
        if (this.groups.length > 1) this.part(a);
        for (const n of ns) {
            if (n.fx != null && n.fy != null) {
                n.x = n.fx;
                n.y = n.fy;
                n.vx = n.vy = 0;
                continue;
            }
            if (n.hold) {
                const [ax, ay] = this.anchorOf(n);
                n.x = ax + n.hold.x;
                n.y = ay + n.hold.y;
                n.vx = n.vy = 0;
                continue;
            }
            n.vx *= 0.6;
            n.vy *= 0.6;
            n.x += n.vx;
            n.y += n.vy;
        }
        this.alpha += (this.alphaTarget - this.alpha) * cooling;
    }

    /** Regions that aren't nested in one another keep apart: each pushes the other's nodes away. */
    private part(a: number): void {
        const hs = this.hulls();
        this.layRows(hs);
        const outermost = (g: Region<N & Spot>) => g.lineage.find((x) => !x.depth) ?? g;
        const shove = (g: Region<N & Spot>, dx: number, dy: number) => {
            for (const n of g.members)
                if (n.hold) {
                    n.hold.x += dx * 0.6;
                    n.hold.y += dy * 0.6;
                } else {
                    n.vx += dx;
                    n.vy += dy;
                }
        };
        for (let i = 0; i < hs.length; i++) {
            for (let j = i + 1; j < hs.length; j++) {
                const p = hs[i]!,
                    q = hs[j]!;
                if (p.g.lineage.includes(q.g)) continue;
                // What is in different boxes is kept apart by the rows the boxes are in.
                const [a0, b0] = [outermost(p.g), outermost(q.g)];
                if (a0 !== b0 && a0.row !== undefined && b0.row !== undefined) continue;
                if (p.box || q.box) {
                    // Two boxes in no row: they give way along the axis they overlap less on.
                    if (!p.box || !q.box) continue;
                    const gap = 24;
                    const ox = Math.min(p.box.x1, q.box.x1) - Math.max(p.box.x0, q.box.x0) + gap;
                    const oy = Math.min(p.box.y1, q.box.y1) - Math.max(p.box.y0, q.box.y0) + gap;
                    if (ox <= 0 || oy <= 0) continue;
                    const alongX =
                        ox / (p.box.x1 - p.box.x0 + q.box.x1 - q.box.x0) <
                        oy / (p.box.y1 - p.box.y0 + q.box.y1 - q.box.y0);
                    const sx = alongX ? Math.sign(q.cx - p.cx || 1) * ox * a : 0,
                        sy = alongX ? 0 : Math.sign(q.cy - p.cy || 1) * oy * a;
                    shove(p.g, -sx, -sy);
                    shove(q.g, sx, sy);
                    continue;
                }
                const dx = q.cx - p.cx,
                    dy = q.cy - p.cy,
                    d = Math.hypot(dx, dy) || 1;
                // Regions already settled give way only to one that has grown into them.
                const settled = p.g.members.some((n) => n.hold) && q.g.members.some((n) => n.hold);
                const over = p.R + q.R + (settled ? 2 : 24) - d;
                if (over <= 0) continue;
                const f = (over / d) * a * 1.5;
                shove(p.g, -dx * f, -dy * f);
                shove(q.g, dx * f, dy * f);
            }
        }
    }

    /**
     * Boxes in rows: each moves toward its place in its row, with all it holds, by the size it really is now, so boxes
     * never overlap however their nodes spread. Rows go top to bottom, centred; each row's boxes left to right, centred.
     */
    private layRows(hs: Hull<Region<N & Spot>>[]): void {
        const inRows = hs.filter((h): h is Hull<Region<N & Spot>> & { box: Box } => !!h.box && h.g.row !== undefined);
        if (!inRows.length) return;
        const order = new Map(this.groups.map((g, i) => [g, i]));
        const rows = [...new Set(inRows.map((h) => h.g.row!))]
            .sort((a, b) => a - b)
            .map((r) => inRows.filter((h) => h.g.row === r).sort((a, b) => order.get(a.g)! - order.get(b.g)!));
        const gapX = 60,
            gapY = 110; // room for the arrows between rows
        const height = (h: { box: Box }) => h.box.y1 - h.box.y0;
        const width = (h: { box: Box }) => h.box.x1 - h.box.x0;
        const heights = rows.map((row) => Math.max(...row.map(height)));
        let y = -(heights.reduce((a, b) => a + b, 0) + gapY * (rows.length - 1)) / 2;
        rows.forEach((row, i) => {
            let x = -(row.reduce((a, h) => a + width(h), 0) + gapX * (row.length - 1)) / 2;
            for (const h of row) {
                const dx = (x - h.box.x0) * 0.1,
                    dy = (y + (heights[i]! - height(h)) / 2 - h.box.y0) * 0.1;
                h.g.pos.x += dx;
                h.g.pos.y += dy;
                for (const n of h.g.members)
                    if (!n.hold) {
                        n.x += dx;
                        n.y += dy;
                    }
                x += width(h) + gapX;
            }
            y += heights[i]! + gapY;
        });
    }

    /**
     * Each group's region: a circle round its own nodes and round the circles of the groups inside it
     * (a group's `parent`), so groups nest.
     */
    hulls(): Hull<Region<N & Spot>>[] {
        const out = new Map<string, Hull<Region<N & Spot>>>();
        for (const g of this.outward) {
            const items: { x: number; y: number; r: number }[] = [...g.own];
            let nested = false;
            for (const c of g.inner) {
                const h = out.get(c.id);
                if (!h) continue;
                nested = true;
                if (h.box) items.push({ x: h.box.x0, y: h.box.y0, r: 12 }, { x: h.box.x1, y: h.box.y1, r: 12 });
                else items.push({ x: h.cx, y: h.cy, r: h.R + 12 });
            }
            if (!items.length) continue;
            let x0 = Infinity,
                y0 = Infinity,
                x1 = -Infinity,
                y1 = -Infinity;
            for (const i of items) {
                x0 = Math.min(x0, i.x - i.r);
                y0 = Math.min(y0, i.y - i.r);
                x1 = Math.max(x1, i.x + i.r);
                y1 = Math.max(y1, i.y + i.r);
            }
            if (g.rect || g.box) {
                // Close round what it holds: room above for its modules' names, and for its own: above them in an open
                // folder's box, and below in a package's.
                const [side, above] = g.rect ? [12, 26] : [26, 60];
                const box = { x0: x0 - side, x1: x1 + side, y0: y0 - above, y1: y1 + 26 };
                const cx = (box.x0 + box.x1) / 2,
                    cy = (box.y0 + box.y1) / 2;
                out.set(g.id, { g, cx, cy, R: Math.hypot(box.x1 - cx, box.y1 - cy), box });
                continue;
            }
            // Centred on the middle of what it holds, which keeps the circle close to the smallest that fits.
            const cx = (x0 + x1) / 2,
                cy = (y0 + y1) / 2;
            let R = 0;
            for (const i of items) R = Math.max(R, Math.hypot(i.x - cx, i.y - cy) + i.r);
            out.set(g.id, { g, cx, cy, R: R + (nested ? 8 : 26) });
        }
        return [...out.values()];
    }
}

/** How far a graph is zoomed, and panned across and down. */
type View = [k: number, tx: number, ty: number];
/** How long nodes and the view take to move, in milliseconds. */
const MOVE = 450;
/** The zoom from which most names have room. */
const READABLE = 0.6;

export class ForceGraph<T extends GraphNode = GraphNode> {
    private readonly o: Required<Omit<GraphOptions<T & Placed>, 'onGroupClick' | 'onBoxSelect' | 'labelRoom'>> &
        Pick<GraphOptions<T & Placed>, 'onGroupClick' | 'onBoxSelect'>;
    /** Where everything goes. What it holds, this draws: each node, link and region has its elements added to it. */
    private readonly layout: Layout<T>;
    private groupLinks: (GroupLink & { el: SVGPathElement })[] = [];
    private k = 1;
    private tx = 0;
    private ty = 0;
    private autoFit = true;
    /** The region framed, until the view is moved by hand. */
    private framed: { id: string; on?: string } | null = null;
    /** How far out the wheel zooms: past the whole graph, at least. */
    private least = 0.2;
    /** Nodes on their way to where they settled: where each comes from, and goes. */
    private moving: {
        since: number | null;
        ways: { n: T & Placed; from: [number, number]; to: [number, number] }[];
    } | null = null;
    /** The view on its way to another: zoom, and how far it is panned. */
    private panning: { since: number | null; from: View; to: View } | null = null;
    /** When the names were last chosen while nodes move in a drag. */
    private namedAt = 0;
    private frame = 0;
    private texts = new Map<string, NodeText>();
    /** The regions as they were last drawn. */
    private drawn: Hull<Group<T & Placed>>[] = [];
    /** The nodes selected, and the ones lit with them: their names come first. */
    private chosen = new Set<string>();
    private lit = new Set<string>();
    private markedGroup: string | null = null;
    /** How much names are enlarged now, against the zoom. */
    private enlarged = 1;
    private W = 0;
    private H = 0;
    private readonly view: SVGGElement;
    private readonly hullLayer: SVGGElement;
    private readonly groupLinkLayer: SVGGElement;
    private readonly labelLayer: SVGGElement;
    private readonly linkLayer: SVGGElement;
    private readonly nodeLayer: SVGGElement;

    constructor(
        private readonly svg: SVGSVGElement,
        options: GraphOptions<T & Placed>,
    ) {
        this.o = {
            linkDistance: 70,
            linkStrength: 0.25,
            charge: 500,
            anchor: 0.035,
            collide: 10,
            renderNode: () => undefined,
            onClick: () => undefined,
            onHover: () => undefined,
            ...options,
        };
        this.layout = new Layout<T>(this.o);
        const defs = make('defs', {}, svg);
        for (const hl of ['', 'hl']) {
            const m = make(
                'marker',
                {
                    id: `${svg.id}-arrow${hl}`,
                    viewBox: '0 0 10 10',
                    refX: 9,
                    refY: 5,
                    markerWidth: 6,
                    markerHeight: 6,
                    orient: 'auto',
                },
                defs,
            );
            make('path', { d: 'M0,1 L10,5 L0,9 z', class: `arrowhead ${hl}` }, m);
        }
        const box = make(
            'marker',
            {
                id: `${svg.id}-boxarrow`,
                viewBox: '0 0 10 10',
                refX: 9,
                refY: 5,
                markerWidth: 7,
                markerHeight: 7,
                orient: 'auto',
            },
            defs,
        );
        make('path', { d: 'M0,1 L10,5 L0,9 z', class: 'arrowhead box-arrowhead' }, box);
        this.view = make('g', { class: 'viewport' }, svg);
        this.hullLayer = make('g', { class: 'hulls' }, this.view);
        this.groupLinkLayer = make('g', { class: 'box-links' }, this.view);
        this.linkLayer = make('g', { class: 'links' }, this.view);
        // Names go over the lines, which would run through them.
        this.labelLayer = make('g', { class: 'hull-labels' }, this.view);
        this.nodeLayer = make('g', { class: 'nodes' }, this.view);
        this.bindPointer();
        new ResizeObserver(() => this.resize()).observe(svg);
        this.resize();
    }

    private get nodes() {
        return this.layout.nodes as (T & Placed)[];
    }
    private get links() {
        return this.layout.links as Link<T & Placed>[];
    }
    private get groups() {
        return this.layout.groups as Group<T & Placed>[];
    }
    private get byId() {
        return this.layout.byId as Map<string, T & Placed>;
    }
    private hulls() {
        return this.layout.hulls() as Hull<Group<T & Placed>>[];
    }

    resize(): void {
        if (!this.measure()) return;
        this.arrive();
        this.frameAgain();
        this.draw();
        this.chooseNames();
    }
    /** Takes the size it has in the window now. Says whether that changed, and there is any. */
    private measure(): boolean {
        const { clientWidth: W, clientHeight: H } = this.svg;
        if (W === this.W && H === this.H) return false;
        [this.W, this.H] = [W, H];
        if (!W || !H) return false;
        this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
        return true;
    }
    /** Shows at once, at the size it has now, what the view was framed on. */
    private frameAgain(): void {
        if (this.autoFit) this.fit(true);
        else if (this.framed) this.frameGroup(this.framed.id, { on: this.framed.on, now: true });
    }

    /**
     * Replaces the graph. Nodes that were already there keep their place, and new ones find room beside them. With `fit`
     * it is laid out and framed afresh: the same graph then always looks the same. `groupLinks` are arrows between
     * boxes.
     */
    setData(
        input: T[],
        links: GraphLink[],
        groups: GraphGroup[] = [],
        { fit = false, groupLinks = [] as GroupLink[] } = {},
    ): void {
        this.arrive();
        const was = new Map(this.nodes.map((n) => [n.id, [n.x, n.y] as [number, number]]));
        const moved = this.layout.set(input, links, groups, fit);
        this.groupLinks = groupLinks
            .filter((l) => this.layout.groupById.has(l.source) && this.layout.groupById.has(l.target))
            .map((l) => ({ ...l, el: null as unknown as SVGPathElement }));
        this.build();
        // Framed afresh when asked, or when everything in it is new; otherwise the view stays where it was.
        const allNew = this.nodes.length > 0 && !this.nodes.some((n) => was.has(n.id));
        if (fit || allNew) {
            this.autoFit = true;
            this.framed = null;
        }
        // Its page may just have been shown, or the window resized while it was hidden: the ResizeObserver says so only
        // later, and until then it would be drawn for a size it doesn't have.
        if (this.measure()) this.frameAgain();
        else if (this.autoFit) this.fit(allNew);
        // What was there moves to its new place. When everything is new, it spreads out from its anchors.
        if (moved && !still.matches)
            this.moving = {
                since: null,
                ways: this.nodes.map((n) => ({
                    n,
                    from: was.get(n.id) ?? (allNew ? this.layout.anchorOf(n) : [n.x, n.y]),
                    to: [n.x, n.y],
                })),
            };
        this.chooseNames();
        this.step(0);
        this.draw();
        if (this.moving) this.start();
    }

    /** Moves the nodes part of their way: `e` from 0, where they come from, to 1, where they settled. */
    private step(e: number): void {
        for (const { n, from, to } of this.moving?.ways ?? []) {
            n.x = from[0] + (to[0] - from[0]) * e;
            n.y = from[1] + (to[1] - from[1]) * e;
        }
    }
    /** Ends the nodes' way at once. */
    private arrive(): void {
        this.step(1);
        this.moving = null;
    }

    private build(): void {
        this.hullLayer.textContent = '';
        this.groupLinkLayer.textContent = '';
        this.labelLayer.textContent = '';
        this.linkLayer.textContent = '';
        this.nodeLayer.textContent = '';
        this.texts.clear();
        // Outer groups first, so the circles inside them are drawn on top.
        for (const g of [...this.groups].sort((a, b) => a.depth - b.depth)) {
            g.el = make(
                'g',
                { class: `hull ${g.box ? 'box ' : g.rect ? 'rect ' : ''}${g.cls || ''}`, style: g.style || '' },
                this.hullLayer,
            );
            // A group with `box` is drawn as a dashed box (an open folder), one with `rect` as a smaller rounded
            // rectangle (a package); the others as circles (modules).
            g.circle = g.box || g.rect ? make('rect', { rx: g.box ? 22 : 14 }, g.el) : make('circle', {}, g.el);
            // Labels sit in a layer of their own, above every region, so no circle covers one.
            g.text = make(
                'text',
                {
                    style: g.style || '',
                    class: `hull-label ${g.box ? 'box-label ' : ''}${g.cls || ''}`,
                    'text-anchor': g.box || g.rect ? 'start' : 'middle',
                    tabindex: 0,
                    role: 'button',
                    'aria-label': `${g.label}: ${g.what ?? 'about this module'}`,
                    'data-group': g.id,
                },
                this.labelLayer,
            );
            g.text.textContent = g.label;
            g.place = 0;
        }
        for (const l of this.groupLinks)
            l.el = make(
                'path',
                { class: `box-link ${l.cls || ''}`, 'marker-end': `url(#${this.svg.id}-boxarrow)` },
                this.groupLinkLayer,
            );
        for (const l of this.links)
            l.el = make(
                'path',
                { class: `link ${l.cls || ''}`, 'marker-end': `url(#${this.svg.id}-arrow)` },
                this.linkLayer,
            );
        for (const n of this.nodes) {
            n.el = make(
                'g',
                {
                    class: `node ${n.cls || ''}`,
                    style: n.style || '',
                    tabindex: 0,
                    role: 'button',
                    'aria-label': n.aria || n.id,
                    'data-id': n.id,
                },
                this.nodeLayer,
            );
            this.o.renderNode(n.el, n, make);
            const label = n.el.querySelector<SVGTextElement>('text.label');
            if (!label) continue;
            const sub = n.el.querySelector<SVGTextElement>('text.sub');
            const mid = Number(label.getAttribute('y')) + 4;
            this.texts.set(n.id, {
                label,
                sub,
                over: false,
                top: n.r + 3,
                mid,
                end: sub ? Number(sub.getAttribute('y')) + 4 : mid,
                w: n.labelWidth ?? (label.textContent?.length ?? 0) * 7.5,
                subW: (sub?.textContent?.length ?? 0) * 6.4,
            });
        }
        this.enlarged = 1;
    }

    private start(): void {
        if (!this.frame) this.frame = requestAnimationFrame((t) => this.loop(t));
    }

    private loop(t: number): void {
        this.frame = 0;
        /** How far along a move is, slower at both ends. */
        const along = (m: { since: number | null }) => {
            const p = Math.min(1, (t - (m.since ??= t)) / MOVE);
            return p * p * (3 - 2 * p);
        };
        // Only a drag keeps the forces at work in sight; everything else is settled before it is shown.
        const { layout } = this;
        const live = layout.alpha > COLD || layout.alphaTarget > 0;
        if (live) layout.tick();
        const move = live || !!this.moving;
        if (this.moving) {
            const e = along(this.moving);
            this.step(e);
            if (e === 1) this.moving = null;
        }
        if (this.panning) {
            const { from, to } = this.panning;
            const e = along(this.panning);
            this.look([0, 1, 2].map((i) => from[i]! + (to[i]! - from[i]!) * e) as View);
            if (e === 1) this.panning = null;
        }
        if (move) this.draw();
        else this.drawView();
        const cold = live && layout.alpha <= COLD && !layout.alphaTarget;
        if (cold || (live && t - this.namedAt > 200)) {
            this.namedAt = t;
            this.chooseNames();
        }
        if ((live && !cold) || this.moving || this.panning) this.start();
    }

    /** All there is to see, zoomed to `k`: every region and node, and their names, which take more room the smaller it is. */
    private bounds(k: number): Box {
        const f = Math.max(1, 1 / k);
        const all: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        const add = (b: Box) => {
            all.x0 = Math.min(all.x0, b.x0);
            all.y0 = Math.min(all.y0, b.y0);
            all.x1 = Math.max(all.x1, b.x1);
            all.y1 = Math.max(all.y1, b.y1);
        };
        for (const h of this.hulls()) {
            add(h.box ?? { x0: h.cx - h.R, y0: h.cy - h.R, x1: h.cx + h.R, y1: h.cy + h.R });
            add(this.namePlaces(h, f)[0]!);
        }
        for (const n of this.nodes) {
            const t = this.texts.get(n.id);
            // In a box, a name keeps to the box.
            const w = t && !this.inBox(n) ? Math.max(n.r, (t.w * f) / 2) : n.r;
            const low = t ? t.top + (t.end - t.top) * f : n.r;
            add({ x0: n.x - w, y0: n.y - n.r, x1: n.x + w, y1: n.y + low });
        }
        return all;
    }
    /** The box a node is in, a draft's or a package's, if it is in one. */
    private inBox(n: T): Group<T & Placed> | undefined {
        const g = n.group != null ? this.layout.groupById.get(n.group) : undefined;
        return g?.lineage.find((x) => x.box || x.rect) as Group<T & Placed> | undefined;
    }

    /** Turns the view to one that shows everything, however much there is and however small the window. */
    private fit(now = false): void {
        if (!this.nodes.length || this.W < 20) return;
        this.turn(
            this.atRest(() => this.viewOf((k) => this.bounds(k))),
            now,
        );
        this.least = Math.min(0.2, (this.panning?.to[0] ?? this.k) * 0.8);
    }
    /**
     * Frames one region (a draft, a package, a module), all of it, by its id. With `on`, a node in it: if the region is
     * too big to show whole at a zoom its names can be read at, it is shown at that zoom instead, about that node. The
     * view goes there at once with `now`, and stays on it when the window changes size, until it is panned or zoomed or
     * the graph is framed afresh. Says whether there is such a region.
     */
    frameGroup(id: string, { on, now = false }: { on?: string; now?: boolean } = {}): boolean {
        const hull = this.atRest(() => this.hulls().find((h) => h.g.id === id));
        if (!hull) return false;
        this.autoFit = false;
        this.framed = { id, on };
        if (this.W < 20) return true; // out of sight: framed once it is shown
        const { box, cx, cy, R } = hull;
        const b = box ?? { x0: cx - R, y0: cy - R, x1: cx + R, y1: cy + R };
        let to = this.viewOf((k) => {
            const name = this.namePlaces(hull, Math.max(1, 1 / k))[0]!;
            return {
                x0: Math.min(b.x0, name.x0),
                y0: Math.min(b.y0, name.y0),
                x1: Math.max(b.x1, name.x1),
                y1: Math.max(b.y1, name.y1),
            };
        });
        const n = on === undefined ? undefined : this.byId.get(on);
        if (n && to[0] < READABLE)
            to = this.atRest(() => [READABLE, this.W / 2 - n.x * READABLE, this.H / 2 - n.y * READABLE]);
        this.turn(to, now);
        this.chooseNames();
        return true;
    }
    /** The view that shows what `bounds` says there is to see, as large as it fits. */
    private viewOf(bounds: (k: number) => Box): View {
        const margin = 12;
        const w = Math.max(20, this.W - 2 * margin),
            h = Math.max(20, this.H - 2 * margin);
        // Names take more room the further out it is zoomed: zoom out until they fit too.
        let k = 1.4,
            b = bounds(k);
        for (let i = 0; i < 30; i++) {
            const next = Math.max(0.01, Math.min(1.4, w / (b.x1 - b.x0), h / (b.y1 - b.y0)));
            if (Math.abs(next - k) < 0.0005) break;
            k = next;
            b = bounds(k);
        }
        return [k, this.W / 2 - ((b.x0 + b.x1) / 2) * k, this.H / 2 - ((b.y0 + b.y1) / 2) * k];
    }

    /** Moves the view to another, or puts it there at once. */
    private turn(to: View, now = false): void {
        this.panning = null;
        if (now || still.matches) return this.look(to);
        this.panning = { since: null, from: [this.k, this.tx, this.ty], to };
        this.start();
    }
    private look(v: View): void {
        [this.k, this.tx, this.ty] = v;
    }

    /** Does something with every node where it is going, rather than where it is on its way there. */
    private atRest<R>(what: () => R): R {
        const ways = this.moving?.ways ?? [];
        const now = ways.map(({ n }) => [n.x, n.y] as const);
        this.step(1);
        const r = what();
        ways.forEach(({ n }, i) => ([n.x, n.y] = now[i]!));
        return r;
    }

    /**
     * Brings a node into view only if it is out of it, as focus does. A node already on screen stays where it is, and
     * so does the view: what the person was looking at doesn't move.
     */
    reveal(id: string): void {
        const n = this.byId.get(id);
        if (!n) return;
        const [k, tx, ty] = this.panning?.to ?? [this.k, this.tx, this.ty];
        const [x, y] = this.atRest(() => [tx + n.x * k, ty + n.y * k] as const);
        const m = 30;
        if (x < m || y < m || x > this.W - m || y > this.H - m) this.focus(id);
    }

    /** Pans to a node, to put it in the middle. */
    focus(id: string): void {
        const n = this.byId.get(id);
        if (!n) return;
        this.autoFit = false;
        this.framed = null;
        const k = Math.max(this.panning?.to[0] ?? this.k, 0.8);
        this.atRest(() => this.turn([k, this.W / 2 - n.x * k, this.H / 2 - n.y * k]));
        this.chooseNames();
    }

    /** Pans and zooms to where the view is. Names keep their size on screen, however far out it is zoomed. */
    private drawView(): void {
        this.view.setAttribute('transform', `translate(${this.tx},${this.ty}) scale(${this.k})`);
        const f = Math.max(1, 1 / this.k);
        if (f !== this.enlarged) {
            this.enlarged = f;
            for (const t of this.texts.values()) this.putText(t);
        }
        for (const h of this.drawn) {
            const at = this.namePlaces(h, f);
            const { x, y } = at[h.g.place] ?? at[0]!;
            h.g.text.setAttribute('transform', `translate(${x},${y}) scale(${f})`);
        }
    }

    /** Puts a node's name under it, or over it, at the size names are now. */
    private putText(t: NodeText): void {
        const f = this.enlarged;
        const y = t.over ? -t.top - 2 * f - (t.mid - 4) * f : t.top * (1 - f);
        for (const e of [t.label, t.sub]) e?.setAttribute('transform', `translate(0,${y}) scale(${f})`);
    }

    /**
     * Where a region's name can go, the first choice first, when names are enlarged `f` times: where its text starts
     * (or its middle, for a circle's) and the room it takes. A box's name is inside it, and moves out over its edge as
     * the box gets too small to hold it.
     */
    private namePlaces(
        { g, cx, cy, R, box }: Hull<Group<T & Placed>>,
        f: number,
    ): ((Box & { x: number; y: number }) | null)[] {
        const w = g.label.length * (g.box ? 8.8 : 7.4) * f;
        const place = (x: number, y: number, left: number) => ({
            x,
            y,
            x0: x - left,
            x1: x - left + w,
            y0: y - (g.box ? 14 : 12) * f,
            y1: y + 4 * f,
        });
        if (box) {
            const out = Math.min(1, (f - 1) / 0.6);
            return g.rect
                ? [place(box.x0 + 12 * (1 - out), box.y1 - 9 + (9 + 13 * f) * out, 0)]
                : [place(box.x0 + 20 * (1 - out), box.y0 + 26 - (26 + 6 * f) * out, 0)];
        }
        const over = place(cx, cy - R - 8, w / 2),
            inside = place(cx, cy - R + 4 + 12 * f, w / 2);
        const under = place(cx, cy + R + 4 + 13 * f, w / 2);
        if (g.under) return [under];
        // Under it only when it is alone: else it would read as the name of a circle below. Inside it only where no
        // node is.
        const clear = g.members.every(
            (n) => n.x + n.r < inside.x0 || n.x - n.r > inside.x1 || n.y + n.r < inside.y0 || n.y - n.r > inside.y1,
        );
        return [over, clear ? inside : null, g.alone ? under : null];
    }

    /**
     * Chooses the names to show: every one there is room for on screen. First what is selected, then drafts (the
     * one being worked in before the others), modules
     * from the outside in, packages, and then nodes: the ones lit, then the biggest, which most depend on.
     */
    private chooseNames(): void {
        this.atRest(() => this.choose());
        this.drawView();
    }
    private choose(): void {
        const [k, tx] = this.panning?.to ?? [this.k, this.tx];
        const f = Math.max(1, 1 / k);
        const px = (b: Box): Box => ({ x0: b.x0 * k, y0: b.y0 * k, x1: b.x1 * k, y1: b.y1 * k });
        const rank = (g: Group<T & Placed>) =>
            g.id === this.markedGroup
                ? -2
                : g.box
                  ? /\bcur\b/.test(g.cls ?? '')
                      ? -1
                      : 0
                  : g.rect
                    ? 100
                    : 1 + g.depth;
        const hulls = this.hulls().sort((a, b) => rank(a.g) - rank(b.g));
        const regions = hulls.map((h) => ({
            id: h.g.id,
            at: this.namePlaces(h, f).map((b) => b && px(b)),
            always: h.g.id === this.markedGroup,
        }));
        const groupAt = namesThatFit(regions);
        for (const { g } of hulls) {
            g.place = groupAt.get(g.id) ?? 0;
            g.text.classList.toggle('crowded', !groupAt.has(g.id));
        }
        const taken = regions.filter((r) => groupAt.has(r.id)).map((r) => r.at[groupAt.get(r.id)!]!);

        const boxes = new Map(hulls.flatMap((h) => (h.box ? [[h.g, px(h.box)] as const] : [])));
        /** Whether a name keeps to the box its node is in, and to the window when all of the graph is to be in it. */
        const kept = (n: T, b: Box) => {
            const g = k < 1 ? this.inBox(n) : undefined;
            const box = g && boxes.get(g);
            if (box && (b.x0 < box.x0 || b.x1 > box.x1)) return null;
            return this.autoFit && this.W && (b.x0 + tx < 0 || b.x1 + tx > this.W) ? null : b;
        };
        const weight = (n: T) => (this.chosen.has(n.id) ? 2 : this.lit.has(n.id) ? 1 : 0);
        const nodes = [...this.nodes].sort(
            (a, b) => weight(b) - weight(a) || b.r - a.r || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        );
        const names: Name[] = [],
            subs: Name[] = [];
        for (const n of nodes) {
            const t = this.texts.get(n.id);
            if (!t) continue;
            const line = (w: number, from: number, to: number) =>
                px({
                    x0: n.x - (w * f) / 2,
                    x1: n.x + (w * f) / 2,
                    y0: n.y + t.top + (from - t.top) * f,
                    y1: n.y + t.top + (to - t.top) * f,
                });
            const at = [line(t.w, t.top, t.mid)];
            if (!t.sub) {
                const w = (t.w * f) / 2;
                const y1 = n.y - t.top + 2 * f;
                at.push(px({ x0: n.x - w, x1: n.x + w, y0: y1 - (t.mid - t.top) * f, y1 }));
            }
            names.push({ id: n.id, at: at.map((b) => kept(n, b)), always: this.chosen.has(n.id) });
            if (t.sub) subs.push({ id: `${n.id} sub`, at: [kept(n, line(t.subW, t.mid, t.end))] });
        }
        const dots = this.nodes.map((n) => ({
            id: n.id,
            ...px({ x0: n.x - n.r, y0: n.y - n.r, x1: n.x + n.r, y1: n.y + n.r }),
        }));
        // The line under a name comes after every name.
        const nodeAt = namesThatFit([...names, ...subs], dots, taken);
        for (const [id, t] of this.texts) {
            t.label.classList.toggle('crowded', !nodeAt.has(id));
            if (t.over !== (nodeAt.get(id) === 1)) {
                t.over = !t.over;
                this.putText(t);
            }
            t.sub?.classList.toggle('crowded', !nodeAt.has(id) || !nodeAt.has(`${id} sub`));
        }
    }

    private draw(): void {
        for (const g of this.groups) g.el.style.display = g.text.style.display = 'none';
        const set = (e: Element, attrs: Record<string, number>) => {
            for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
        };
        const hulls = (this.drawn = this.hulls());
        for (const { g, cx, cy, R, box } of hulls) {
            g.el.style.display = g.text.style.display = '';
            if (box) set(g.circle, { x: box.x0, y: box.y0, width: box.x1 - box.x0, height: box.y1 - box.y0 });
            else set(g.circle, { cx, cy, r: R });
        }
        // An arrow from box to box: from where the line between their middles leaves one to where it meets the other.
        const boxOf = new Map(hulls.filter((h) => h.box).map((h) => [h.g.id, h]));
        const edge = (h: Hull<Group<T & Placed>>, dx: number, dy: number) => {
            const b = h.box!;
            const t = Math.min(
                dx ? (b.x1 - b.x0) / 2 / Math.abs(dx) : Infinity,
                dy ? (b.y1 - b.y0) / 2 / Math.abs(dy) : Infinity,
            );
            return [h.cx + dx * t, h.cy + dy * t] as const;
        };
        for (const l of this.groupLinks) {
            const s = boxOf.get(l.source),
                t = boxOf.get(l.target);
            const dx = t && s ? t.cx - s.cx : 0,
                dy = t && s ? t.cy - s.cy : 0,
                d = Math.hypot(dx, dy);
            if (!s || !t || !d) {
                l.el.style.display = 'none';
                continue;
            }
            const [x1, y1] = edge(s, dx / d, dy / d),
                [x2, y2] = edge(t, -dx / d, -dy / d);
            // Boxes that touch, or overlap, have no room for an arrow.
            const room = (x2 - x1) * dx + (y2 - y1) * dy > 0;
            l.el.style.display = room ? '' : 'none';
            if (room) l.el.setAttribute('d', `M${x1},${y1} L${x2 - (dx / d) * 3},${y2 - (dy / d) * 3}`);
        }
        for (const l of this.links) {
            const s = l.s,
                t = l.t;
            const dx = t.x - s.x,
                dy = t.y - s.y,
                d = Math.hypot(dx, dy) || 1;
            const ux = dx / d,
                uy = dy / d;
            const x1 = s.x + ux * s.r,
                y1 = s.y + uy * s.r,
                x2 = t.x - ux * (t.r + 3),
                y2 = t.y - uy * (t.r + 3);
            if (l.bend) {
                const mx = (x1 + x2) / 2 - uy * l.bend,
                    my = (y1 + y2) / 2 + ux * l.bend;
                l.el.setAttribute('d', `M${x1},${y1} Q${mx},${my} ${x2},${y2}`);
            } else l.el.setAttribute('d', `M${x1},${y1} L${x2},${y2}`);
        }
        for (const n of this.nodes) n.el.setAttribute('transform', `translate(${n.x},${n.y})`);
        this.drawView();
    }

    /** Marks one group's region as selected (or none). */
    markGroup(id: string | null): void {
        for (const g of this.groups) {
            g.el.classList.toggle('on', g.id === id);
            g.text.classList.toggle('on', g.id === id);
        }
        this.markedGroup = id;
        this.chooseNames();
    }

    /** Marks the selected node and the ones related to it; the rest fade. `off` fades nodes a filter hides. */
    /** Lights the selected node (and `also`, when several are selected) and `related`; dims the rest, and `off`. */
    highlight(
        sel: string | null,
        related = new Set<string>(),
        off = new Set<string>(),
        also = new Set<string>(),
    ): void {
        const chosen = (id: string) => id === sel || also.has(id);
        const lit = (id: string) => chosen(id) || related.has(id);
        for (const n of this.nodes) {
            n.el.classList.toggle('sel', chosen(n.id));
            n.el.classList.toggle('hl', related.has(n.id));
            n.el.classList.toggle('dim', (sel != null && !lit(n.id)) || off.has(n.id));
        }
        for (const l of this.links) {
            const on = sel != null && lit(l.source) && lit(l.target);
            l.el.classList.toggle('hl', on);
            l.el.classList.toggle('dim', (sel != null && !on) || off.has(l.source) || off.has(l.target));
            l.el.setAttribute('marker-end', `url(#${this.svg.id}-arrow${on ? 'hl' : ''})`);
        }
        this.chosen = new Set([...(sel ? [sel] : []), ...also]);
        this.lit = related;
        this.chooseNames();
    }

    flash(id: string): void {
        const n = this.byId.get(id);
        if (!n) return;
        n.el.classList.remove('born');
        void n.el.getBBox();
        n.el.classList.add('born');
    }

    /** When the wheel last zoomed this graph: a zoom still going on keeps zooming it, whatever the pointer is over. */
    lastWheel = -Infinity;

    /** Zooms in or out about the pointer, by the wheel (or a pinch: ctrl and the wheel). */
    wheel(e: WheelEvent): void {
        e.preventDefault();
        this.lastWheel = e.timeStamp;
        const r = this.svg.getBoundingClientRect();
        const mx = e.clientX - r.left,
            my = e.clientY - r.top;
        const k = Math.min(4, Math.max(this.least, this.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
        const f = k / this.k;
        this.tx = mx - (mx - this.tx) * f;
        this.ty = my - (my - this.ty) * f;
        this.k = k;
        this.autoFit = false;
        this.framed = null;
        this.panning = null;
        this.chooseNames();
    }

    private world(e: PointerEvent): [number, number] {
        const r = this.svg.getBoundingClientRect();
        return [(e.clientX - r.left - this.tx) / this.k, (e.clientY - r.top - this.ty) / this.k];
    }

    private bindPointer(): void {
        const svg = this.svg;
        const closest = (e: Event, sel: string) =>
            e.target instanceof Element ? e.target.closest<SVGElement>(sel) : null;
        let drag: {
            n: (T & Placed) | undefined;
            /** The region whose name it began on. */
            label: string | undefined;
            x: number;
            y: number;
            tx: number;
            ty: number;
            moved: boolean;
            /** Drawing a box to select what is in it, not panning. */
            box?: SVGRectElement;
        } | null = null;
        svg.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            // A region's name is a button, but dragging it pans, as beside it: names can fill much of the view.
            const label = closest(e, '.hull-label')?.dataset.group;
            if (label !== undefined) e.preventDefault();
            const g = closest(e, '.node');
            const n = g ? this.byId.get(g.dataset.id!) : undefined;
            drag = { n, label, x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, moved: false };
            if (!n && e.shiftKey && this.o.onBoxSelect) drag.box = make('rect', { class: 'select-box' }, svg);
            svg.setPointerCapture(e.pointerId);
            svg.classList.add(n ? 'dragging-node' : drag.box ? 'boxing' : 'panning');
        });
        svg.addEventListener('pointermove', (e) => {
            if (!drag) {
                const g = closest(e, '.node');
                this.o.onHover((g && this.byId.get(g.dataset.id!)) || null, e);
                return;
            }
            if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
            if (!drag.moved) {
                drag.moved = true;
                this.autoFit = false;
                this.framed = null;
                this.panning = null;
                this.arrive();
                this.draw();
                this.o.onHover(null, e);
            }
            if (drag.box) {
                const r = svg.getBoundingClientRect();
                const x0 = Math.min(drag.x, e.clientX) - r.left,
                    y0 = Math.min(drag.y, e.clientY) - r.top;
                for (const [k, v] of Object.entries({
                    x: x0,
                    y: y0,
                    width: Math.abs(e.clientX - drag.x),
                    height: Math.abs(e.clientY - drag.y),
                }))
                    drag.box.setAttribute(k, String(v));
                return;
            }
            if (drag.n) {
                const [x, y] = this.world(e);
                drag.n.fx = x;
                drag.n.fy = y;
                if (still.matches) {
                    drag.n.x = x;
                    drag.n.y = y;
                    this.draw();
                } else {
                    this.layout.alphaTarget = 0.3;
                    this.layout.alpha = Math.max(this.layout.alpha, 0.3);
                    this.start();
                }
            } else {
                this.tx = drag.tx + e.clientX - drag.x;
                this.ty = drag.ty + e.clientY - drag.y;
                this.drawView();
            }
        });
        const end = (e: PointerEvent) => {
            if (!drag) return;
            const d = drag;
            drag = null;
            svg.classList.remove('dragging-node', 'panning', 'boxing');
            if (d.box) {
                d.box.remove();
                if (d.moved) {
                    // The nodes whose middles are in the box, by where they are on screen.
                    const r = svg.getBoundingClientRect();
                    const [x0, x1] = [d.x, e.clientX].map((v) => (v - r.left - this.tx) / this.k).sort((a, b) => a - b);
                    const [y0, y1] = [d.y, e.clientY].map((v) => (v - r.top - this.ty) / this.k).sort((a, b) => a - b);
                    this.o.onBoxSelect?.(
                        this.nodes.filter((n) => n.x >= x0! && n.x <= x1! && n.y >= y0! && n.y <= y1!).map((n) => n.id),
                    );
                    return;
                }
            }
            if (d.n) {
                d.n.fx = d.n.fy = null;
                this.layout.alphaTarget = 0;
                this.start();
            }
            if (d.moved || e.type !== 'pointerup') return;
            if (d.label !== undefined) this.o.onGroupClick?.(d.label);
            else this.o.onClick(d.n ? d.n.id : null, e);
        };
        svg.addEventListener('pointerup', end);
        svg.addEventListener('pointercancel', end);
        svg.addEventListener('pointerleave', (e) => {
            if (!drag) this.o.onHover(null, e);
        });
        svg.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
        svg.addEventListener('keydown', (e) => {
            const g = closest(e, '.node');
            if (g && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                this.o.onClick(g.dataset.id!, e);
            }
            const label = closest(e, '.hull-label');
            if (label && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                this.o.onGroupClick?.(label.dataset.group!);
            }
        });
        svg.addEventListener('focusin', (e) => {
            const g = closest(e, '.node');
            if (g) this.o.onHover(this.byId.get(g.dataset.id!) || null, e);
        });
        svg.addEventListener('focusout', (e) => this.o.onHover(null, e));
    }

    /** Fits everything in view again. */
    refit(): void {
        this.autoFit = true;
        this.framed = null;
        this.fit();
        this.chooseNames();
    }
}
