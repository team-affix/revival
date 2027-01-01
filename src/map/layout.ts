// Where everything on the map goes: packages, the modules in them, and the theorems in those. Only places and sizes:
// nothing is drawn here. What is linked pulls together and everything pushes apart, as in any graph; but nothing is
// left to chance, so the same things always lie the same way.

import { modKey, parseKey, pkgKey, type Key, type ModuleBox, type PackageBox, type TheoremBox } from './types';

export interface Spot {
    x: number;
    y: number;
}
/** What something takes up, its name too, from its middle. */
export interface Room {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
export interface Place extends Spot {
    key: Key;
    /** What it is in. */
    up?: Key;
    open: boolean;
    pkg: PackageBox;
    module?: ModuleBox;
    theorem?: TheoremBox;
    room: Room;
    /** The circle of a theorem, or of what is closed. */
    r: number;
    /** The outline of what is open, round all that is in it, from its middle. */
    blob?: Spot[];
}
/** An arrow, from what uses to what is used: its ends are drawn. */
export interface Arrow {
    from: Key;
    to: Key;
    /** How far it bends aside, of its length: to the left if more than none. */
    bend: number;
}

export const DOT = 10;
/** Circles grow with what is in them: by area, or a large one would hide the rest. */
export const sizeOf = (p: PackageBox) => 22 + Math.min(30, Math.sqrt(p.count) * 3.4);
const sizeOfModule = (m: ModuleBox) => 14 + Math.min(20, Math.sqrt(m.count) * 2.4);
/** The widest a name is drawn, and the line under it. A longer one is cut short. */
export const WIDEST = { package: 190, module: 180, theorem: 220 };
const nameOf = (p: PackageBox) => p.nickname ?? p.title;
/** What an open one says, besides what is in it: why a package can't be read, or what is wrong with a draft. */
export const hasNote = (p: PackageBox) => p.read.k !== 'ok' || !!p.problem || !!p.lost;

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

/** Something to find a place for, among others like it. */
interface Body extends Spot {
    key: Key;
    room: Room;
    /** Its edge: what an outline goes round. */
    edge: Spot[];
    /** It stays where it is. */
    fixed?: boolean;
}
type Pull = [Body, Body];

/** Moves apart whatever covers anything, a little: whether anything did. Only neighbours are compared. */
function part(bodies: Body[], gap: number, firm: number): boolean {
    let side = 60;
    for (const { room } of bodies) side = Math.max(side, room.x1 - room.x0, room.y1 - room.y0);
    side += gap;
    const grid = new Map<number, Body[]>();
    const at = (x: number, y: number) => Math.floor(x / side) * 100003 + Math.floor(y / side);
    let met = false;
    for (const b of bodies) {
        for (let i = -1; i <= 1; i++)
            for (let j = -1; j <= 1; j++)
                for (const a of grid.get(at(b.x + i * side, b.y + j * side)) ?? []) {
                    const [dx, dy] = [b.x - a.x, b.y - a.y];
                    // How far over each other they are, each way, and the way apart from middle to middle.
                    const wide = (dx >= 0 ? a.room.x1 - b.room.x0 : b.room.x1 - a.room.x0) + gap - Math.abs(dx);
                    const tall = (dy >= 0 ? a.room.y1 - b.room.y0 : b.room.y1 - a.room.y0) + gap - Math.abs(dy);
                    if (wide <= 0 || tall <= 0 || (a.fixed && b.fixed)) continue;
                    met = true;
                    let [px, py] =
                        wide < tall ? [dx < 0 ? -wide : wide, dy * 0.12] : [dx * 0.12, dy < 0 ? -tall : tall];
                    const most = Math.min(wide, tall);
                    const long = Math.hypot(px, py) || 1;
                    [px, py] = [(px / long) * most * firm, (py / long) * most * firm];
                    const share = a.fixed ? 0 : b.fixed ? 1 : 0.5;
                    a.x -= px * share;
                    a.y -= py * share;
                    b.x += px * (1 - share);
                    b.y += py * (1 - share);
                }
        const cell = at(b.x, b.y);
        const there = grid.get(cell);
        if (there) there.push(b);
        else grid.set(cell, [b]);
    }
    return met;
}

/**
 * Finds places for `bodies`: `pulls` are kept about `apart` from each other, the rest further, all round the middle and
 * wider than tall, as windows are. Those that are `fixed` stay, and the rest settles round them.
 */
function settle(bodies: Body[], pulls: Pull[], apart: number, wide = 1.35): void {
    const n = bodies.length;
    if (!n) return;
    if (n > 120) return pack(bodies, pulls, wide);
    // Plain numbers, in arrays: this is gone through hundreds of times, for every two of them.
    const [xs, ys] = [Float64Array.from(bodies, (b) => b.x / wide), Float64Array.from(bodies, (b) => b.y)];
    const [mx, my] = [new Float64Array(n), new Float64Array(n)];
    const index = new Map(bodies.map((b, i) => [b, i]));
    const ends = pulls.map(([a, b]) => [index.get(a)!, index.get(b)!] as const);
    const much = new Float64Array(n);
    for (const [a, b] of ends) {
        much[a]!++;
        much[b]!++;
    }
    const near = apart * apart;
    const rounds = n > 30 ? 100 : 300;
    for (let round = 0; round < rounds; round++) {
        const heat = 1 - round / rounds;
        mx.fill(0);
        my.fill(0);
        for (let i = 0; i < n; i++)
            for (let j = i + 1; j < n; j++) {
                let dx = xs[j]! - xs[i]!,
                    dy = ys[j]! - ys[i]!;
                if (Math.abs(dx) + Math.abs(dy) < 0.5) [dx, dy] = scatter(bodies[i]!.key + bodies[j]!.key);
                const f = Math.min(40, near / (dx * dx + dy * dy)) * 0.16;
                mx[i]! -= dx * f * wide;
                my[i]! -= dy * f;
                mx[j]! += dx * f * wide;
                my[j]! += dy * f;
            }
        for (const [i, j] of ends) {
            const dx = (xs[j]! - xs[i]!) * wide,
                dy = ys[j]! - ys[i]!;
            const d = Math.hypot(dx, dy) || 1;
            // One that much is linked to would pull all of it into a knot.
            const f = ((d - apart * 0.8) / d) * (0.5 / Math.sqrt(Math.min(much[i]!, much[j]!)));
            mx[i]! += dx * f;
            my[i]! += dy * f;
            mx[j]! -= dx * f;
            my[j]! -= dy * f;
        }
        for (let i = 0; i < n; i++) {
            const b = bodies[i]!;
            if (b.fixed) continue;
            const x = mx[i]! - b.x * 0.3;
            const y = my[i]! - b.y * 0.3 * wide;
            const d = Math.hypot(x, y) || 1;
            const step = Math.min(d * 0.5, apart * 0.5 * heat);
            b.x += (x / d) * step;
            b.y += (y / d) * step;
        }
        if (heat < 0.6 && !(round % 3)) part(bodies, 12, 0.7);
        for (let i = 0; i < n; i++) {
            xs[i] = bodies[i]!.x / wide;
            ys[i] = bodies[i]!.y;
        }
    }
    clear(bodies, 10);
}

const meet = (a: Body, b: Body, gap: number) =>
    a.x + a.room.x0 < b.x + b.room.x1 + gap &&
    b.x + b.room.x0 < a.x + a.room.x1 + gap &&
    a.y + a.room.y0 < b.y + b.room.y1 + gap &&
    b.y + b.room.y0 < a.y + a.room.y1 + gap;
/** Moves what isn't fixed until nothing covers anything. */
function clear(bodies: Body[], gap: number): void {
    for (let i = 0; i < 200; i++) if (!part(bodies, gap, 1)) return;
    // Something is stuck between others: it goes to the nearest free spot.
    const placed = bodies.filter((b) => b.fixed);
    for (const b of bodies) {
        if (b.fixed) continue;
        const { x, y } = b;
        for (let i = 1; placed.some((a) => meet(a, b, 4)); i++) {
            b.x = x + Math.cos(i * 2.4) * 12 * Math.sqrt(i);
            b.y = y + Math.sin(i * 2.4) * 12 * Math.sqrt(i);
        }
        placed.push(b);
    }
}

/** As settle(), for hundreds or thousands: round the middle in a spiral, what is linked near each other. */
function pack(bodies: Body[], pulls: Pull[], wide: number): void {
    const next = new Map<Body, Body[]>();
    for (const [a, b] of pulls) {
        (next.get(a) ?? next.set(a, []).get(a)!).push(b);
        (next.get(b) ?? next.set(b, []).get(b)!).push(a);
    }
    const seen = new Set<Body>();
    for (const start of [...bodies].sort((a, b) => (next.get(b)?.length ?? 0) - (next.get(a)?.length ?? 0))) {
        if (seen.has(start)) continue;
        seen.add(start);
        // What is in a Set while it is gone through is gone through too: each after what it is linked to.
        const near = new Set([start]);
        for (const b of near)
            for (const c of next.get(b) ?? [])
                if (!seen.has(c)) {
                    seen.add(c);
                    near.add(c);
                }
    }
    let area = 0;
    for (const { room } of bodies) area += (room.x1 - room.x0 + 14) * (room.y1 - room.y0 + 14);
    const step = Math.sqrt(((area / bodies.length) * 1.15) / Math.PI);
    let i = 0;
    for (const b of seen) {
        const turn = i * 2.399963;
        const far = step * Math.sqrt(i++);
        if (!b.fixed) [b.x, b.y] = [Math.cos(turn) * far * Math.sqrt(wide), (Math.sin(turn) * far) / Math.sqrt(wide)];
    }
    for (let i = 0; i < 12 && part(bodies, 6, 0.9); i++);
}

const corners = ({ x0, y0, x1, y1 }: Room): Spot[] => [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x0, y: y1 },
    { x: x1, y: y1 },
];
/** The edge of a circle, and of the name under it. */
const edgeOf = (r: number, room: Room): Spot[] => [
    ...Array.from({ length: 16 }, (_, i) => ({
        x: Math.cos((i * Math.PI) / 8) * r,
        y: Math.sin((i * Math.PI) / 8) * r,
    })),
    ...corners({ ...room, y0: r + 4 }),
];
/** How many sides an outline has. */
const SIDES = 48;
/** The outline round these, `pad` off or more: it bends the same way all round, and has no corners. */
function outline(items: Pick<Body, 'x' | 'y' | 'edge'>[], pad: number): Spot[] {
    const turn = (Math.PI * 2) / SIDES;
    const ways = Array.from({ length: SIDES }, (_, i) => ({ x: Math.cos(i * turn), y: Math.sin(i * turn) }));
    // How far it all reaches each way.
    const far = ways.map((u) => {
        let most = -Infinity;
        for (const { x, y, edge } of items)
            for (const p of edge) most = Math.max(most, (x + p.x) * u.x + (y + p.y) * u.y);
        return most + pad;
    });
    // The middle of how far it reaches that way and the ways beside it: that is what makes it round.
    const at = (of: number[], i: number) => of[(i + SIDES) % SIDES]!;
    const soft = far.map((_, i) => {
        let [sum, all] = [0, 0];
        for (let j = -3; j <= 3; j++) {
            sum += at(far, i + j) * (4 - Math.abs(j));
            all += 4 - Math.abs(j);
        }
        return sum / all;
    });
    const more = Math.max(0, ...far.map((d, i) => d - pad * 0.75 - soft[i]!));
    return ways.map((u, i) => {
        const d = soft[i]! + more;
        const along = (at(soft, i + 1) - at(soft, i - 1)) / (2 * turn);
        return { x: d * u.x - along * u.y, y: d * u.y + along * u.x };
    });
}
function roomOf(blob: Spot[], title: string, size: number): Room {
    const room = { x0: 0, y0: 0, x1: 0, y1: 0 };
    for (const { x, y } of blob) {
        room.x0 = Math.min(room.x0, x);
        room.x1 = Math.max(room.x1, x);
        room.y0 = Math.min(room.y0, y);
        room.y1 = Math.max(room.y1, y);
    }
    // Its name is over it, in the middle, and ▾ before that.
    const w = (title.length * size) / 2 + 30;
    const mid = (room.x0 + room.x1) / 2;
    return { x0: Math.min(room.x0, mid - w), x1: Math.max(room.x1, mid + w), y0: room.y0 - 28, y1: room.y1 };
}

/** The line under a closed package's name. */
export function underName(p: PackageBox): string {
    if (p.lost) return "Its folder can't be read";
    if (p.problem) return "Doesn't check";
    if (p.read.k === 'getting') return 'Getting what it needs…';
    if (p.read.k === 'bad') return "Doesn't check";
    if (p.read.k !== 'ok') return `Needs ${p.read.needs.length} more package${p.read.needs.length === 1 ? '' : 's'}`;
    return p.modules.map((m) => m.name).join(', ') || 'Empty';
}

/** What is inside something open: where each thing is, from the middle. */
interface Inside {
    spots: Map<Key, Spot>;
    blob: Spot[];
    room: Room;
    edge: Spot[];
}

export class MapLayout {
    /** Where each package is while all are closed. It stays there, whatever opens, comes or goes. */
    readonly base = new Map<Key, Spot>();
    /** Where a module or a theorem was last, from the middle of what it is in. */
    private readonly inner = new Map<Key, Spot>();
    /** Worked out already: what is in something, while nothing in it changes. */
    private readonly known = new Map<Key, { what: string; inside: Inside }>();

    /** `before`: where packages were the last time Revival was open. */
    constructor(before: Iterable<[Key, Spot]> = []) {
        for (const [k, s] of before) this.base.set(k, s);
    }

    /**
     * The places of everything shown, by key: what something is in comes before it. What is open grows round where it
     * was, and only what it would cover moves: what was opened first, by `open`, makes room first. `at` is where packages
     * are instead, while one of them is being dragged.
     */
    place(packages: PackageBox[], open: ReadonlySet<Key>, at?: ReadonlyMap<Key, Spot>): Map<Key, Place> {
        this.findBase(packages);
        const order = [...open];
        const first = (p: PackageBox) => order.indexOf(p.key);
        const insides = new Map<Key, { inside: Inside; modules: Map<Key, Inside> }>();
        const bodies = new Map<Key, Body>();
        for (const p of packages)
            bodies.set(p.key, {
                key: p.key,
                ...(at?.get(p.key) ?? this.base.get(p.key)!),
                room: closedRoom(p),
                edge: [],
            });
        for (const p of packages.filter((p) => p.open).sort((a, b) => first(a) - first(b))) {
            const got = this.packageInside(p);
            insides.set(p.key, got);
            bodies.get(p.key)!.room = got.inside.room;
            if (!at) makeRoom([...bodies.values()], bodies.get(p.key)!);
        }
        const out = new Map<Key, Place>();
        const put = (place: Place) => out.set(place.key, place);
        for (const pkg of packages) {
            const { x, y, room } = bodies.get(pkg.key)!;
            const got = insides.get(pkg.key);
            put({ x, y, room, key: pkg.key, open: pkg.open, pkg, r: got ? 0 : sizeOf(pkg), blob: got?.inside.blob });
            if (!got) continue;
            for (const module of pkg.modules) {
                const s = got.inside.spots.get(module.key)!;
                const own = got.modules.get(module.key);
                const mid = { x: x + s.x, y: y + s.y };
                const r = own ? 0 : sizeOfModule(module);
                put({
                    ...mid,
                    room: own?.room ?? moduleRoom(module),
                    key: module.key,
                    up: pkg.key,
                    open: module.open,
                    pkg,
                    module,
                    r,
                    blob: own?.blob,
                });
                for (const theorem of own ? module.theorems : []) {
                    const t = own!.spots.get(theorem.key)!;
                    put({
                        x: mid.x + t.x,
                        y: mid.y + t.y,
                        room: theoremRoom(theorem),
                        key: theorem.key,
                        up: module.key,
                        open: false,
                        pkg,
                        module,
                        theorem,
                        r: DOT,
                    });
                }
            }
        }
        return out;
    }

    /** The packages there were the last time. */
    private shown: PackageBox[] = [];
    /** Finds a place for the packages that have none: all at once at first, and later beside those that have. */
    private findBase(packages: PackageBox[]): void {
        const missing = packages.filter((p) => !this.base.has(p.key));
        // Those that were shown stay. What comes, or comes back, gives way.
        const stays = new Set(this.shown.map((p) => p.key));
        this.shown = packages;
        if (packages.every((p) => stays.has(p.key))) return;
        const apart = Math.min(210, Math.max(150, 0.55 * Math.sqrt((1100 * 640) / packages.length)));
        const bodies = packages.map((p, i): Body => {
            const was = this.base.get(p.key);
            if (was) return { key: p.key, ...was, room: closedRoom(p), edge: [], fixed: true };
            const near = p.deps.map((d) => this.base.get(d)).find((s) => !!s);
            const [dx, dy] = scatter(p.key);
            const far = apart * 0.6 * Math.sqrt(i + 0.5);
            const mid = near ?? { x: Math.cos(i * 2.4) * far * 1.4, y: Math.sin(i * 2.4) * far * 0.8 };
            return {
                key: p.key,
                x: mid.x + dx * apart * 0.6,
                y: mid.y + dy * apart * 0.6,
                room: closedRoom(p),
                edge: [],
            };
        });
        const by = new Map(bodies.map((b) => [b.key, b]));
        const links = packages.map((p): [Key, Key[]] => [p.key, p.deps]);
        if (missing.length) settle(bodies, pullsOf(links, by), apart);
        for (const b of bodies) b.fixed = stays.has(b.key);
        clear(bodies, 4);
        for (const b of bodies) this.base.set(b.key, whole(b));
    }

    private packageInside(p: PackageBox): { inside: Inside; modules: Map<Key, Inside> } {
        const modules = new Map<Key, Inside>();
        for (const m of p.modules) if (m.open) modules.set(m.key, this.moduleInside(m, p));
        const what = JSON.stringify([
            hasNote(p),
            p.modules.map((m) => [m.key, m.count, m.open, m.imports, m.open && this.known.get(m.key)?.what]),
        ]);
        const inside = this.remember(p.key, what, () => {
            const closed = (m: ModuleBox): Body => ({
                key: m.key,
                x: 0,
                y: 0,
                room: moduleRoom(m),
                edge: edgeOf(sizeOfModule(m), moduleRoom(m)),
            });
            // As with packages: places for all of them closed, and then room made for what is open.
            const spots = this.find(
                p.key,
                p.modules.map(closed),
                p.modules.map((m) => [m.key, m.imports]),
                82,
            );
            for (const m of p.modules) {
                const own = modules.get(m.key);
                if (!own) continue;
                const b = spots.find((s) => s.key === m.key)!;
                b.room = own.room;
                b.edge = own.edge;
                makeRoom(spots, b);
            }
            return around(spots, 20, hasNote(p) ? { w: 260, h: 40 } : null, nameOf(p), 8.6);
        });
        return { inside, modules };
    }
    private moduleInside(m: ModuleBox, p: PackageBox): Inside {
        const what = JSON.stringify([m.theorems.map((t) => [t.key, t.uses]), p.read.k]);
        return this.remember(m.key, what, () => {
            const dots = m.theorems.map((t): Body => ({
                key: t.key,
                x: 0,
                y: 0,
                room: theoremRoom(t),
                edge: edgeOf(DOT, theoremRoom(t)),
            }));
            const spots = this.find(
                m.key,
                dots,
                m.theorems.map((t) => [t.key, t.uses]),
                62,
            );
            return around(spots, 16, spots.length ? null : { w: 190, h: 24 }, m.name, 7.6);
        });
    }
    private remember(key: Key, what: string, make: () => Inside): Inside {
        const was = this.known.get(key);
        if (was?.what === what) return was.inside;
        const inside = make();
        this.known.set(key, { what, inside });
        return inside;
    }
    /** Places inside something, each thing where it was before if it was there. */
    private find(up: Key, bodies: Body[], links: [Key, Key[]][], apart: number): Body[] {
        const fresh = bodies.filter((b) => !this.inner.has(b.key)).length;
        const keep = fresh <= bodies.length / 2;
        for (const [i, b] of bodies.entries()) {
            const was = keep ? this.inner.get(b.key) : undefined;
            const [dx, dy] = scatter(b.key);
            const far = apart * 0.5 * Math.sqrt(i);
            Object.assign(
                b,
                was
                    ? { ...was, fixed: true }
                    : { x: Math.cos(i * 2.4) * far + dx * 30, y: Math.sin(i * 2.4) * far + dy * 30 },
            );
        }
        const by = new Map(bodies.map((b) => [b.key, b]));
        if (fresh) settle(bodies, pullsOf(links, by), apart, 1.35);
        for (const b of bodies) {
            this.inner.set(b.key, { x: b.x, y: b.y });
            b.fixed = false;
        }
        return bodies;
    }

    /** Moves a module or a theorem to another place in what it is in, and what is linked to it a little. */
    moveInside(key: Key, by: Spot, siblings: Place[], arrows: Arrow[]): void {
        const bodies = siblings.map((p): Body => ({
            key: p.key,
            ...this.inner.get(p.key)!,
            room: p.room,
            edge: [],
            fixed: p.key === key,
        }));
        const at = this.inner.get(key)!;
        follow(bodies, arrows, key, { x: at.x + by.x, y: at.y + by.y });
        for (const b of bodies) this.inner.set(b.key, { x: b.x, y: b.y });
        for (let k = boxOf(key); k; k = boxOf(k)) this.known.delete(k);
    }
    /** Where packages go while one of them is dragged to `to`. */
    drag(key: Key, to: Spot, shown: Place[], arrows: Arrow[]): Map<Key, Spot> {
        const bodies = shown.map((p): Body => ({
            key: p.key,
            x: p.x,
            y: p.y,
            room: p.room,
            edge: [],
            fixed: p.key === key,
        }));
        follow(bodies, arrows, key, to);
        return new Map(bodies.map((b) => [b.key, { x: b.x, y: b.y }]));
    }
    /** What was dragged, `key`, stays: each package by as much as it moved on the map, and clear of each other. */
    keep(key: Key, was: ReadonlyMap<Key, Spot>, now: ReadonlyMap<Key, Spot>): void {
        const bodies = this.shown.map((p): Body => {
            const [b, from, to] = [this.base.get(p.key)!, was.get(p.key), now.get(p.key)];
            const by = from && to ? { x: to.x - from.x, y: to.y - from.y } : { x: 0, y: 0 };
            return { key: p.key, x: b.x + by.x, y: b.y + by.y, room: closedRoom(p), edge: [], fixed: p.key === key };
        });
        clear(bodies, 6);
        for (const b of bodies) this.base.set(b.key, whole(b));
    }
}

/** As it is remembered, so that nothing is a little off the next time. */
const whole = ({ x, y }: Spot): Spot => ({ x: Math.round(x), y: Math.round(y) });

/** One step of a drag: what is linked to it comes along, and what it runs into gives way. */
function follow(bodies: Body[], arrows: Arrow[], key: Key, to: Spot): void {
    const by = new Map(bodies.map((b) => [b.key, b]));
    const held = by.get(key)!;
    const [dx, dy] = [to.x - held.x, to.y - held.y];
    Object.assign(held, to);
    // The nearer by links, the more of the way.
    const next = new Map<Key, Key[]>();
    for (const { from, to } of arrows)
        if (by.has(from) && by.has(to)) {
            (next.get(from) ?? next.set(from, []).get(from)!).push(to);
            (next.get(to) ?? next.set(to, []).get(to)!).push(from);
        }
    const seen = new Set([key]);
    let ring = [key];
    for (let share = 0.55; share > 0.1 && ring.length; share *= 0.45) {
        ring = ring.flatMap((k) => next.get(k) ?? []).filter((k) => !seen.has(k) && seen.add(k));
        for (const k of ring) {
            by.get(k)!.x += dx * share;
            by.get(k)!.y += dy * share;
        }
    }
    for (let i = 0; i < 6 && part(bodies, 8, 0.7); i++);
}

const pullsOf = (links: [Key, Key[]][], by: Map<Key, Body>): Pull[] =>
    links.flatMap(([from, to]) =>
        [...new Set(to)].flatMap((k): Pull[] => (k !== from && by.has(k) ? [[by.get(from)!, by.get(k)!]] : [])),
    );

/** The middle of it all becomes the middle. `note` is the room of what it says, under the rest. */
function around(
    bodies: Body[],
    pad: number,
    note: { w: number; h: number } | null,
    title: string,
    size: number,
): Inside {
    const items: Pick<Body, 'x' | 'y' | 'edge'>[] = [...bodies];
    if (note) {
        const low = bodies.reduce((y, b) => Math.max(y, b.y + b.room.y1 + 8), -Infinity);
        const edge = corners({ x0: -note.w / 2, x1: note.w / 2, y0: 0, y1: note.h });
        items.push({ x: 0, y: bodies.length ? low : 0, edge });
    }
    const blob = outline(items, pad);
    const mid = roomOf(blob, '', 0);
    const [cx, cy] = [(mid.x0 + mid.x1) / 2, (mid.y0 + 28 + mid.y1) / 2];
    const shifted = blob.map((p) => ({ x: p.x - cx, y: p.y - cy }));
    const w = (title.length * size) / 2 + 16;
    const room = roomOf(shifted, title, size);
    return {
        spots: new Map(bodies.map((b) => [b.key, { x: b.x - cx, y: b.y - cy }])),
        blob: shifted,
        room,
        edge: [...shifted, { x: -w, y: room.y0 + 4 }, { x: w, y: room.y0 + 4 }],
    };
}

/** Moves whatever `grown` now covers straight away from it, just clear of everything: the nearest first. */
function makeRoom(bodies: Body[], grown: Body): void {
    const GAP = 14;
    const far = (b: Body) => Math.hypot(b.x - grown.x, b.y - grown.y);
    const placed = [grown];
    for (const b of bodies.filter((b) => b !== grown).sort((a, b) => far(a) - far(b) || (a.key < b.key ? -1 : 1))) {
        let [ux, uy] = [b.x - grown.x, b.y - grown.y];
        const d = Math.hypot(ux, uy);
        [ux, uy] = d < 1 ? [1, 0] : [ux / d, uy / d];
        // Only what touches something that moved, or what grew. What was near each other before may stay so.
        for (
            let on = placed.find((a) => meet(a, b, a === grown ? GAP : 4));
            on;
            on = placed.find((a) => meet(a, b, a === grown ? GAP : 4))
        ) {
            // As far along its way as it takes to be clear of that one.
            const gap = (on === grown ? GAP : 4) + 0.5;
            const x = ux > 0 ? on.x + on.room.x1 + gap - b.room.x0 - b.x : on.x + on.room.x0 - gap - b.room.x1 - b.x;
            const y = uy > 0 ? on.y + on.room.y1 + gap - b.room.y0 - b.y : on.y + on.room.y0 - gap - b.room.y1 - b.y;
            const go = Math.min(Math.abs(ux) > 1e-3 ? x / ux : Infinity, Math.abs(uy) > 1e-3 ? y / uy : Infinity);
            b.x += ux * Math.max(go, 0.5);
            b.y += uy * Math.max(go, 0.5);
        }
        placed.push(b);
    }
}

function closedRoom(p: PackageBox): Room {
    const r = sizeOf(p);
    const isCid = !p.draft && !p.nickname;
    const w =
        Math.min(WIDEST.package, Math.max(nameOf(p).length * (isCid ? 8.2 : 8.6) + 8, underName(p).length * 7 + 12)) /
        2;
    return { x0: -Math.max(w, r + 9), x1: Math.max(w, r + 9), y0: -r - 9, y1: r + 50 };
}
function moduleRoom(m: ModuleBox): Room {
    const r = sizeOfModule(m);
    const w = Math.min(WIDEST.module, m.name.length * 7) / 2 + 6;
    return { x0: -Math.max(w, r + 4), x1: Math.max(w, r + 4), y0: -r - 4, y1: r + 29 };
}
function theoremRoom(t: TheoremBox): Room {
    const w = Math.min(WIDEST.theorem, t.name.length * 7 + 6) / 2;
    return { x0: -w, x1: w, y0: -DOT - 3, y1: DOT + 25 };
}

/** The bends tried, in this order, until an arrow is clear of what it has nothing to do with. */
const BENDS = [0.07, -0.07, 0.18, -0.18, 0.3, -0.3, 0.45, -0.45, 0.65, -0.65];
/** A spot of an arrow's curve, from 0, its start, to 1. */
export function onCurve(a: Spot, b: Spot, bend: number, t: number): Spot {
    const [cx, cy] = [(a.x + b.x) / 2 - (b.y - a.y) * bend, (a.y + b.y) / 2 + (b.x - a.x) * bend];
    const [p, q, r] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
    return { x: p * a.x + q * cx + r * b.x, y: p * a.y + q * cy + r * b.y };
}
/** Bends each arrow clear of the circles, and if it can of the names, of what it doesn't belong to. */
export function bendClear(arrows: Arrow[], places: ReadonlyMap<Key, Place>): void {
    if (arrows.length > 1500) return;
    const SIDE = 120;
    const grid = new Map<number, Place[]>();
    const cell = (i: number, j: number) => i * 100003 + j;
    for (const p of places.values()) {
        if (p.open) continue;
        const room = p.room;
        for (let i = Math.floor((p.x + room.x0 - 8) / SIDE); i <= Math.floor((p.x + room.x1 + 8) / SIDE); i++)
            for (let j = Math.floor((p.y + room.y0 - 8) / SIDE); j <= Math.floor((p.y + room.y1 + 8) / SIDE); j++) {
                const k = cell(i, j);
                (grid.get(k) ?? grid.set(k, []).get(k)!).push(p);
            }
    }
    for (const arrow of arrows) {
        const [a, b] = [places.get(arrow.from)!, places.get(arrow.to)!];
        const steps = Math.min(60, Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) / 14));
        let least = Infinity;
        for (const [i, bend] of BENDS.entries()) {
            let cost = i * 0.01;
            for (let s = 1; s < steps && cost < least; s++) {
                const { x, y } = onCurve(a, b, bend, s / steps);
                for (const p of grid.get(cell(Math.floor(x / SIDE), Math.floor(y / SIDE))) ?? []) {
                    if (p === a || p === b || p.up === a.key || p.up === b.key) continue;
                    const [dx, dy] = [x - p.x, y - p.y];
                    if (dx * dx + dy * dy < (p.r + 7) ** 2) cost += 3;
                    else if (dy > 0 && dy < p.room.y1 && dx > p.room.x0 && dx < p.room.x1) cost += 0.4;
                }
            }
            if (cost < least) [least, arrow.bend] = [cost, bend];
            if (cost < 0.1) break;
        }
    }
}

/**
 * The arrows between what is drawn. A proof's go from theorem to theorem; where a box is closed, its theorems' go to and
 * from that, and the same arrow is there once. Modules that no such arrow joins have one for an import, and packages
 * that neither joins, one for a dependency.
 */
export function arrowsOf(places: ReadonlyMap<Key, Place>): Arrow[] {
    const out = new Map<string, Arrow>();
    const joined = new Set<string>();
    const join = (a: Key, b: Key) => joined.add(`${a}>${b}`);
    const isIn = (key: Key, box: Key) => {
        for (let k: Key | undefined = key; k; k = places.get(k)?.up) if (k === box) return true;
        return false;
    };
    const tie = (from: Key, key: Key) => {
        const to = standsFor(places, key);
        if (to && !isIn(from, to) && !isIn(to, from)) out.set(`${from}>${to}`, { from, to, bend: BENDS[0]! });
    };
    for (const { key, theorem, module, pkg } of places.values()) {
        for (const u of theorem?.uses ?? []) {
            tie(key, u);
            join(module!.key, boxOf(u)!);
            join(pkg.key, pkgKey(parseKey(u).pkg));
        }
    }
    // Of a closed package too, the modules say what they import: it goes from the package then.
    for (const p of places.values()) {
        if (p.module) continue;
        for (const m of p.pkg.modules)
            for (const i of m.imports) {
                if (!joined.has(`${m.key}>${i}`)) tie(p.open ? m.key : p.key, i);
                join(p.key, pkgKey(parseKey(i).pkg));
            }
    }
    for (const { key, module, pkg } of places.values())
        if (!module) for (const d of pkg.deps) if (!joined.has(`${key}>${d}`)) tie(key, d);
    return [...out.values()];
}

/** The box a theorem's or a module's is in. */
function boxOf(key: Key): Key | undefined {
    const at = parseKey(key);
    if (at.k === 'p') return undefined;
    return at.k === 'm' ? pkgKey(at.pkg) : modKey(at.pkg, at.name.slice(0, at.name.lastIndexOf('.')));
}
/** What is drawn for this: itself, or the closed box it is in. Undefined when its package isn't on the map. */
export function standsFor(places: ReadonlyMap<Key, unknown>, key: Key): Key | undefined {
    let k: Key | undefined = key;
    while (k && !places.has(k)) k = boxOf(k);
    return k;
}
