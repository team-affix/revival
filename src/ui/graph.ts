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
export interface Placed {
    x: number;
    y: number;
    vx: number;
    vy: number;
    fx?: number | null;
    fy?: number | null;
    el: SVGGElement;
}

export interface GraphLink {
    source: string;
    target: string;
    cls?: string;
    strength?: number;
    bend?: number;
}
interface Link<N> extends GraphLink {
    s: N;
    t: N;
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

interface Group<N> extends GraphGroup {
    /** Where a box in rows is: what the anchors `in` it are from. */
    pos: { x: number; y: number };
    depth: number;
    members: N[];
    lineage: Group<N>[];
    el: SVGGElement;
    circle: SVGCircleElement | SVGRectElement;
    text: SVGTextElement;
    /** Whether it is the only region in the one round it. */
    alone: boolean;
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
interface Hull<N> {
    g: Group<N>;
    cx: number;
    cy: number;
    R: number;
    box?: Box;
}

/** A name that could be shown, on screen: where it goes (the first of `at` that is free), in order of importance. */
export interface Name {
    id: string;
    at: Box[];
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
        let i = n.at.findIndex((b) => free(b, n.id));
        if (i < 0 && n.always) i = 0;
        if (i < 0) continue;
        out.set(n.id, i);
        const { x0, y0, x1, y1 } = n.at[i]!;
        put({ x0, y0, x1, y1 });
    }
    return out;
}

export interface GraphOptions<N> {
    linkDistance?: number;
    linkStrength?: number;
    charge?: number;
    anchor?: number;
    collide?: number;
    labelRoom?: number;
    renderNode?: (el: SVGGElement, n: N, make: Make) => void;
    onClick?: (id: string | null, e: Event) => void;
    onHover?: (n: N | null, e: Event) => void;
    onGroupClick?: (id: string) => void;
    /** Shift and a drag on the background draws a box: the nodes in it, when it is let go. */
    onBoxSelect?: (ids: string[]) => void;
}

export class ForceGraph<T extends GraphNode = GraphNode> {
    private readonly o: Required<Omit<GraphOptions<T & Placed>, 'onGroupClick' | 'onBoxSelect'>> &
        Pick<GraphOptions<T & Placed>, 'onGroupClick' | 'onBoxSelect'>;
    nodes: (T & Placed)[] = [];
    private links: Link<T & Placed>[] = [];
    private groups: Group<T & Placed>[] = [];
    private groupById = new Map<string, Group<T & Placed>>();
    private groupLinks: (GroupLink & { el: SVGPathElement })[] = [];
    byId = new Map<string, T & Placed>();
    private k = 1;
    private tx = 0;
    private ty = 0;
    private autoFit = true;
    /** The links of the graph shown, to tell when the same graph is shown again. */
    private linkKey = '';
    private focusId: string | null = null;
    private alpha = 0;
    private alphaTarget = 0;
    private frame = 0;
    private texts = new Map<string, NodeText>();
    /** The regions as they were last drawn. */
    private drawn: Hull<T & Placed>[] = [];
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
            labelRoom: 26,
            renderNode: () => undefined,
            onClick: () => undefined,
            onHover: () => undefined,
            ...options,
        };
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
        this.labelLayer = make('g', { class: 'hull-labels' }, this.view);
        this.linkLayer = make('g', { class: 'links' }, this.view);
        this.nodeLayer = make('g', { class: 'nodes' }, this.view);
        this.bindPointer();
        new ResizeObserver(() => this.resize()).observe(svg);
        this.resize();
    }

    resize(): void {
        this.W = this.svg.clientWidth;
        this.H = this.svg.clientHeight;
        if (!this.W) return;
        this.svg.setAttribute('viewBox', `0 0 ${this.W} ${this.H}`);
        if (this.autoFit) this.fit(true);
        this.draw();
    }

    /**
     * Replaces the graph. Nodes that were already there keep their place; new ones start beside what they link to.
     * `groupLinks` are arrows between boxes.
     */
    setData(
        input: T[],
        links: GraphLink[],
        groups: GraphGroup[] = [],
        { fit = false, groupLinks = [] as GroupLink[] } = {},
    ): void {
        const nodes = input as (T & Placed & { x?: number })[];
        const old = this.byId;
        this.byId = new Map(nodes.map((n) => [n.id, n]));
        let added = 0;
        for (const n of nodes) {
            const was = old.get(n.id);
            if (was) Object.assign(n, { x: was.x, y: was.y, vx: was.vx, vy: was.vy });
        }
        this.links = links
            .filter((l) => this.byId.has(l.source) && this.byId.has(l.target))
            .map((l) => ({ ...l, s: this.byId.get(l.source)!, t: this.byId.get(l.target)! }) as Link<T & Placed>);
        for (const n of nodes) {
            if (n.x !== undefined) continue;
            added++;
            const near = this.links
                .filter((l) => l.s === n || l.t === n)
                .map((l) => (l.s === n ? l.t : l.s))
                .filter((m) => (m as { x?: number }).x !== undefined);
            const jitter = () => (Math.random() - 0.5) * 60;
            if (near.length) {
                n.x = near.reduce((a, m) => a + m.x, 0) / near.length + jitter();
                n.y = near.reduce((a, m) => a + m.y, 0) / near.length + jitter();
            } else {
                const [ax, ay] = this.anchorOf(n, groups);
                n.x = ax + jitter() * 2;
                n.y = ay + jitter() * 2;
            }
            n.vx = n.vy = 0;
        }
        this.nodes = nodes;
        // A box in rows keeps where it had moved to.
        for (const g of groups as Group<T & Placed>[])
            g.pos = this.groupById.get(g.id)?.pos ?? { x: g.at?.x ?? 0, y: g.at?.y ?? 0 };
        this.groups = groups as Group<T & Placed>[];
        this.groupById = new Map(this.groups.map((g) => [g.id, g]));
        this.groupLinks = groupLinks
            .filter((l) => this.groupById.has(l.source) && this.groupById.has(l.target))
            .map((l) => ({ ...l, el: null as unknown as SVGPathElement }));
        const linkKey = this.links
            .map((l) => `${l.source}>${l.target}`)
            .sort()
            .join(' ');
        const same = !added && old.size === nodes.length && linkKey === this.linkKey;
        this.linkKey = linkKey;
        this.build();
        // Framed afresh when asked, or when everything in it is new; otherwise the view stays where it was.
        if (fit || (nodes.length && added === nodes.length)) {
            this.autoFit = true;
            this.focusId = null;
        }
        // A new view settles afresh, and an edit nudges what is there; the same graph again doesn't move at all.
        if (!same || fit) this.reheat(added === nodes.length ? 1 : fit ? 0.7 : added ? 0.5 : 0.08);
        else this.draw();
    }

    /** Where a node's anchor is now: from the middle of its box, if it is anchored in one. */
    private anchorOf(n: T, groups: GraphGroup[] = this.groups): [number, number] {
        const an = n.anchor;
        if (!an) return [0, 0];
        if (!an.in) return [an.x, an.y];
        const g = groups.find((x) => x.id === an.in) as Group<T & Placed> | undefined;
        const pos = g?.pos ?? this.groupById.get(an.in)?.pos ?? g?.at ?? { x: 0, y: 0 };
        return [pos.x + an.x, pos.y + an.y];
    }

    private build(): void {
        this.hullLayer.textContent = '';
        this.groupLinkLayer.textContent = '';
        this.labelLayer.textContent = '';
        this.linkLayer.textContent = '';
        this.nodeLayer.textContent = '';
        this.texts.clear();
        // Outer groups first, so the circles inside them are drawn on top.
        const parentOf = (g: GraphGroup) => (g.parent != null ? this.groupById.get(g.parent) : undefined);
        const depth = (g: GraphGroup): number => {
            const p = parentOf(g);
            return p ? 1 + depth(p) : 0;
        };
        for (const g of this.groups) g.depth = depth(g);
        const within = (g: GraphGroup | undefined, a: GraphGroup): boolean =>
            !!g && (g === a || (g.parent != null && within(parentOf(g), a)));
        for (const g of this.groups) {
            g.members = this.nodes.filter((n) => {
                const ng = n.group != null ? this.groupById.get(n.group) : undefined;
                return !!ng && within(ng, g);
            });
            g.alone = this.groups.filter((c) => c.parent === g.parent).length === 1;
            g.lineage = this.groups.filter((a) => within(g, a) || within(a, g));
        }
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

    private reheat(a: number): void {
        if (still.matches) {
            // Reduced motion: settle at once, then draw the result without animating.
            this.alpha = Math.max(this.alpha, a);
            for (let i = 0; i < 300 && this.alpha > 0.002; i++) this.tick();
            if (this.autoFit) this.fit(true);
            this.draw();
            return;
        }
        this.alpha = Math.max(this.alpha, a);
        this.start();
    }

    private start(): void {
        if (!this.frame) this.frame = requestAnimationFrame(() => this.loop());
    }

    private loop(): void {
        this.frame = 0;
        if (this.alpha > 0.002 || this.alphaTarget) this.tick();
        const moving = this.alpha > 0.002 || this.alphaTarget;
        const viewMoving = this.autoFit ? this.fit(false) : this.focusId ? this.follow() : false;
        this.draw();
        if (moving || viewMoving) this.start();
    }

    private tick(): void {
        const ns = this.nodes,
            a = this.alpha,
            o = this.o;
        for (let i = 0; i < ns.length; i++) {
            const p = ns[i]!;
            for (let j = i + 1; j < ns.length; j++) {
                const q = ns[j]!;
                let dx = q.x - p.x,
                    dy = q.y - p.y,
                    d2 = dx * dx + dy * dy;
                if (d2 < 1) {
                    dx = Math.random() - 0.5;
                    dy = Math.random() - 0.5;
                    d2 = 1;
                }
                if (d2 > 250000) continue;
                const f = (o.charge * a) / d2;
                p.vx -= dx * f;
                p.vy -= dy * f;
                q.vx += dx * f;
                q.vy += dy * f;
            }
        }
        for (const l of this.links) {
            const s = l.s,
                t = l.t;
            const dx = t.x + t.vx - s.x - s.vx,
                dy = t.y + t.vy - s.y - s.vy;
            const d = Math.sqrt(dx * dx + dy * dy) || 1;
            const want = o.linkDistance + s.r + t.r;
            const f = ((d - want) / d) * a * (l.strength ?? o.linkStrength);
            t.vx -= dx * f * 0.5;
            t.vy -= dy * f * 0.5;
            s.vx += dx * f * 0.5;
            s.vy += dy * f * 0.5;
        }
        for (const n of ns) {
            const an: Anchor = n.anchor || { x: 0, y: 0, s: 0.3 };
            const sx = (an.sx ?? an.s ?? 1) * o.anchor,
                sy = (an.sy ?? an.s ?? 1) * o.anchor;
            const [ax, ay] = this.anchorOf(n);
            n.vx += (ax - n.x) * sx * a;
            n.vy += (ay - n.y) * sy * a;
        }
        for (let i = 0; i < ns.length; i++) {
            const p = ns[i]!;
            for (let j = i + 1; j < ns.length; j++) {
                const q = ns[j]!;
                const dx = q.x + q.vx - p.x - p.vx,
                    dy = q.y + q.vy - p.y - p.vy;
                const min = p.r + q.r + o.collide;
                const d2 = dx * dx + dy * dy;
                if (d2 >= min * min) continue;
                const d = Math.sqrt(d2) || 1,
                    f = ((min - d) / d) * 0.35;
                p.vx -= dx * f;
                p.vy -= dy * f;
                q.vx += dx * f;
                q.vy += dy * f;
            }
        }
        // Regions that aren't nested in one another keep apart: each pushes the other's theorems away.
        if (this.groups.length > 1) {
            const hs = this.hulls();
            this.layRows(hs);
            for (let i = 0; i < hs.length; i++) {
                for (let j = i + 1; j < hs.length; j++) {
                    const p = hs[i]!,
                        q = hs[j]!;
                    if (p.g.lineage.includes(q.g)) continue;
                    if (p.box || q.box) {
                        // Boxes keep apart from each other: the one with less overlap gives way, along that axis.
                        if (!p.box || !q.box) continue;
                        const gap = 24;
                        const ox = Math.min(p.box.x1, q.box.x1) - Math.max(p.box.x0, q.box.x0) + gap;
                        const oy = Math.min(p.box.y1, q.box.y1) - Math.max(p.box.y0, q.box.y0) + gap;
                        if (ox <= 0 || oy <= 0) continue;
                        const alongX =
                            ox / (p.box.x1 - p.box.x0 + q.box.x1 - q.box.x0) <
                            oy / (p.box.y1 - p.box.y0 + q.box.y1 - q.box.y0);
                        const sx = alongX ? Math.sign(q.cx - p.cx || 1) * ox : 0,
                            sy = alongX ? 0 : Math.sign(q.cy - p.cy || 1) * oy;
                        const f = a;
                        for (const n of p.g.members) {
                            n.vx -= sx * f;
                            n.vy -= sy * f;
                        }
                        for (const n of q.g.members) {
                            n.vx += sx * f;
                            n.vy += sy * f;
                        }
                        continue;
                    }
                    const dx = q.cx - p.cx,
                        dy = q.cy - p.cy,
                        d = Math.hypot(dx, dy) || 1;
                    const over = p.R + q.R + 24 - d;
                    if (over <= 0) continue;
                    const f = (over / d) * a * 1.5;
                    for (const n of p.g.members) {
                        n.vx -= dx * f;
                        n.vy -= dy * f;
                    }
                    for (const n of q.g.members) {
                        n.vx += dx * f;
                        n.vy += dy * f;
                    }
                }
            }
        }
        for (const n of ns) {
            if (n.fx != null && n.fy != null) {
                n.x = n.fx;
                n.y = n.fy;
                n.vx = n.vy = 0;
                continue;
            }
            n.vx *= 0.6;
            n.vy *= 0.6;
            n.x += n.vx;
            n.y += n.vy;
        }
        this.alpha += (this.alphaTarget - this.alpha) * 0.0228;
    }

    /**
     * Boxes in rows: each moves toward its place in its row, by the size it really is now, so boxes never overlap
     * however their theorems spread. Rows go top to bottom, centred; each row's boxes left to right, centred.
     */
    private layRows(hs: Hull<T & Placed>[]): void {
        const inRows = hs.filter((h): h is Hull<T & Placed> & { box: Box } => !!h.box && h.g.row !== undefined);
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
                h.g.pos.x += (x - h.box.x0) * 0.1;
                h.g.pos.y += (y + (heights[i]! - height(h)) / 2 - h.box.y0) * 0.1;
                x += width(h) + gapX;
            }
            y += heights[i]! + gapY;
        });
    }

    private bounds(): Box {
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
        for (const n of this.nodes) {
            const w = Math.max(n.r + 30, (n.labelWidth || 0) / 2 + 6);
            x0 = Math.min(x0, n.x - w);
            x1 = Math.max(x1, n.x + w);
            y0 = Math.min(y0, n.y - n.r - 30);
            y1 = Math.max(y1, n.y + n.r + this.o.labelRoom);
        }
        for (const h of this.hulls()) {
            if (h.box) {
                x0 = Math.min(x0, h.box.x0 - 12);
                x1 = Math.max(x1, h.box.x1 + 12, h.box.x0 + h.g.label.length * 8 + 30);
                y0 = Math.min(y0, h.box.y0 - 12);
                y1 = Math.max(y1, h.box.y1 + 12);
                continue;
            }
            const w = (h.g.label.length * 7.6) / 2;
            x0 = Math.min(x0, h.cx - h.R - 4, h.cx - w);
            x1 = Math.max(x1, h.cx + h.R + 4, h.cx + w);
            y0 = Math.min(y0, h.cy - h.R - 26);
            y1 = Math.max(y1, h.cy + h.R + 4);
        }
        return { x0, y0, x1, y1 };
    }

    /** Moves the view toward one that shows everything. Returns whether it is still moving. */
    private fit(now: boolean): boolean {
        if (!this.nodes.length || this.W < 20) return false;
        const b = this.bounds();
        const k = Math.min(1.4, Math.max(0.25, Math.min(this.W / (b.x1 - b.x0), this.H / (b.y1 - b.y0))));
        return this.ease(k, this.W / 2 - ((b.x0 + b.x1) / 2) * k, this.H / 2 - ((b.y0 + b.y1) / 2) * k, now);
    }

    private follow(): boolean {
        const n = this.focusId != null ? this.byId.get(this.focusId) : undefined;
        if (!n) {
            this.focusId = null;
            return false;
        }
        const k = Math.max(this.k, 0.8);
        const moving = this.ease(k, this.W / 2 - n.x * k, this.H / 2 - n.y * k, false);
        if (!moving && this.alpha < 0.01) this.focusId = null;
        return moving || this.alpha > 0.01;
    }

    private ease(k: number, tx: number, ty: number, now: boolean): boolean {
        const r = now || still.matches ? 1 : 0.12;
        this.k += (k - this.k) * r;
        this.tx += (tx - this.tx) * r;
        this.ty += (ty - this.ty) * r;
        return Math.abs(k - this.k) > 0.002 || Math.abs(tx - this.tx) > 0.5 || Math.abs(ty - this.ty) > 0.5;
    }

    /**
     * Brings a node into view only if it is out of it, as focus does. A node already on screen stays where it is, and
     * so does the view: what the person was looking at doesn't move.
     */
    reveal(id: string): void {
        const n = this.byId.get(id);
        if (!n) return;
        const x = this.tx + n.x * this.k,
            y = this.ty + n.y * this.k,
            m = 30;
        if (x < m || y < m || x > this.W - m || y > this.H - m) this.focus(id);
    }

    /** Pans to a node and keeps it in the middle while the graph settles. */
    focus(id: string): void {
        const n = this.byId.get(id);
        if (!n) return;
        this.autoFit = false;
        this.focusId = id;
        if (still.matches) {
            this.follow();
            const k = Math.max(this.k, 0.8);
            this.ease(k, this.W / 2 - n.x * k, this.H / 2 - n.y * k, true);
            this.draw();
        } else this.start();
    }

    /**
     * Each group's region: a circle round its own nodes and round the circles of the groups inside it
     * (a group's `parent`), so groups nest.
     */
    private hulls(): Hull<T & Placed>[] {
        const out = new Map<string, Hull<T & Placed>>();
        for (const g of [...this.groups].sort((a, b) => b.depth - a.depth)) {
            const items = this.nodes.filter((n) => n.group === g.id).map((n) => ({ x: n.x, y: n.y, r: n.r }));
            const inner = this.groups.filter((c) => c.parent === g.id && out.has(c.id)).map((c) => out.get(c.id)!);
            for (const h of inner)
                if (h.box) items.push({ x: h.box.x0, y: h.box.y0, r: 12 }, { x: h.box.x1, y: h.box.y1, r: 12 });
                else items.push({ x: h.cx, y: h.cy, r: h.R + 12 });
            if (!items.length) continue;
            if (g.rect) {
                // Close round what it holds: room above for its modules' names, and below for its own.
                const box = {
                    x0: Math.min(...items.map((i) => i.x - i.r)) - 12,
                    x1: Math.max(...items.map((i) => i.x + i.r)) + 12,
                    y0: Math.min(...items.map((i) => i.y - i.r)) - 26,
                    y1: Math.max(...items.map((i) => i.y + i.r)) + 26,
                };
                const cx = (box.x0 + box.x1) / 2,
                    cy = (box.y0 + box.y1) / 2;
                out.set(g.id, { g, cx, cy, R: Math.hypot(box.x1 - cx, box.y1 - cy), box });
                continue;
            }
            if (g.box) {
                // Room round what it holds, and above it for its name and the names of the circles at its top.
                const box = {
                    x0: Math.min(...items.map((i) => i.x - i.r)) - 26,
                    x1: Math.max(...items.map((i) => i.x + i.r)) + 26,
                    y0: Math.min(...items.map((i) => i.y - i.r)) - 60,
                    y1: Math.max(...items.map((i) => i.y + i.r)) + 26,
                };
                const cx = (box.x0 + box.x1) / 2,
                    cy = (box.y0 + box.y1) / 2;
                out.set(g.id, { g, cx, cy, R: Math.hypot(box.x1 - cx, box.y1 - cy), box });
                continue;
            }
            // Centred on the middle of what it holds, which keeps the circle close to the smallest that fits.
            const cx = (Math.min(...items.map((i) => i.x - i.r)) + Math.max(...items.map((i) => i.x + i.r))) / 2;
            const cy = (Math.min(...items.map((i) => i.y - i.r)) + Math.max(...items.map((i) => i.y + i.r))) / 2;
            const R = Math.max(...items.map((i) => Math.hypot(i.x - cx, i.y - cy) + i.r)) + (inner.length ? 8 : 26);
            out.set(g.id, { g, cx, cy, R });
        }
        return [...out.values()];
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
    private namePlaces({ g, cx, cy, R, box }: Hull<T & Placed>, f: number): (Box & { x: number; y: number })[] {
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
        return [over, ...(clear ? [inside] : []), ...(g.alone ? [under] : [])];
    }

    /**
     * Chooses the names to show: every one there is room for on screen. First what is selected, then drafts, modules
     * from the outside in, packages, and then nodes: the ones lit, then the biggest, which most depend on.
     */
    private chooseNames(): void {
        const k = this.k,
            f = Math.max(1, 1 / k);
        const px = (b: Box): Box => ({ x0: b.x0 * k, y0: b.y0 * k, x1: b.x1 * k, y1: b.y1 * k });
        const rank = (g: Group<T & Placed>) =>
            g.id === this.markedGroup ? -1 : g.box ? 0 : g.rect ? 100 : 1 + g.depth;
        const hulls = [...this.drawn].sort((a, b) => rank(a.g) - rank(b.g));
        const regions = hulls.map((h) => ({
            id: h.g.id,
            at: this.namePlaces(h, f).map(px),
            always: h.g.id === this.markedGroup,
        }));
        const groupAt = namesThatFit(regions);
        for (const { g } of hulls) {
            g.place = groupAt.get(g.id) ?? 0;
            g.text.classList.toggle('crowded', !groupAt.has(g.id));
        }
        const taken = regions.filter((r) => groupAt.has(r.id)).map((r) => r.at[groupAt.get(r.id)!]!);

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
            names.push({ id: n.id, at, always: this.chosen.has(n.id) });
            if (t.sub) subs.push({ id: `${n.id} sub`, at: [line(t.subW, t.mid, t.end)] });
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
        this.drawView();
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
        const edge = (h: Hull<T & Placed>, dx: number, dy: number) => {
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
        this.chooseNames();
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
        const k = Math.min(4, Math.max(0.2, this.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
        const f = k / this.k;
        this.tx = mx - (mx - this.tx) * f;
        this.ty = my - (my - this.ty) * f;
        this.k = k;
        this.autoFit = false;
        this.focusId = null;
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
            const label = closest(e, '.hull-label');
            if (label) {
                e.preventDefault();
                this.o.onGroupClick?.(label.dataset.group!);
                return;
            }
            const g = closest(e, '.node');
            const n = g ? this.byId.get(g.dataset.id!) : undefined;
            drag = { n, x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, moved: false };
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
                this.focusId = null;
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
                    this.alphaTarget = 0.3;
                    this.alpha = Math.max(this.alpha, 0.3);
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
                this.alphaTarget = 0;
                this.start();
            }
            if (!d.moved && e.type === 'pointerup') this.o.onClick(d.n ? d.n.id : null, e);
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
        this.focusId = null;
        if (still.matches) {
            this.fit(true);
            this.draw();
        } else this.start();
    }
}
