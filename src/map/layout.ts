// Where everything on the map goes: packages, the modules in them, and the theorems in those. Only places and sizes:
// nothing is drawn here. What is linked pulls together and everything pushes apart, as in any graph; but nothing is
// left to chance, so the same things always lie the same way.

import { shortCid } from '../model/packages';
import { reasonText } from '../packages/words';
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
    /** Its circle: of what is open, round all that is in it. */
    r: number;
    /** What it says in place of what isn't in it, or under that: how far down from its middle that starts. */
    note?: number;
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
export const sizeOfModule = (m: ModuleBox, p: PackageBox) => 14 + Math.min(20, Math.sqrt(countOf(m, p)) * 2.4);
/** The widest a name is drawn, and the line under it. A longer one is cut short. */
export const WIDEST = { package: 190, module: 180, theorem: 220 };
const nameOf = (p: PackageBox) => p.title;

/** Which modules are in a package and in each of its modules, and how many theorems are in each, with those. */
const nests = new WeakMap<PackageBox, { in: Map<Key, ModuleBox[]>; up: Map<Key, Key>; count: Map<Key, number> }>();
function nestOf(p: PackageBox) {
    let nest = nests.get(p);
    if (nest) return nest;
    nests.set(p, (nest = { in: new Map(), up: new Map(), count: new Map() }));
    for (const m of p.modules) {
        const up = m.parent ?? p.key;
        nest.up.set(m.key, up);
        (nest.in.get(up) ?? nest.in.set(up, []).get(up)!).push(m);
    }
    for (const m of p.modules)
        for (let k: Key | undefined = m.key; k; k = nest.up.get(k))
            nest.count.set(k, (nest.count.get(k) ?? 0) + m.count);
    return nest;
}
/** The modules right in a package, or in a module. */
export const modulesIn = (key: Key, p: PackageBox) => nestOf(p).in.get(key) ?? [];
/** How many theorems are in a module, with those of the modules in it. */
export const countOf = (m: ModuleBox, p: PackageBox) => nestOf(p).count.get(m.key)!;
/** A module's name as it is written in what it is in: Ethics.Core is Core in Ethics. */
export const nameIn = (m: ModuleBox) =>
    m.parent ? m.name.slice((parseKey(m.parent) as { name: string }).name.length + 1) : m.name;
/** Whether an open module says something: that it has no theorems, or why they don't show. */
export const moduleHasNote = (m: ModuleBox, p: PackageBox) =>
    !m.theorems.length && (m.count > 0 || !modulesIn(m.key, p).length);
/** Whether a package is fetched still, or can't be had: nothing of it is known but its CID. */
export const isAway = (p: PackageBox) => p.here.k !== 'ok';
/** Whether it glows, as what isn't pinned does: what is unavailable isn't, unless the node says so. */
export const glows = (p: PackageBox) => p.pinned === false || (p.here.k === 'unavailable' && !p.pinned);
/** What an open one says, besides what is in it: why a package doesn't load, or what is wrong with a draft. */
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
    /** Its circle. */
    r: number;
    /** It is open: nothing but its circle, so that others lie close round it. */
    round?: boolean;
    /** It stays where it is. */
    fixed?: boolean;
}
type Pull = [Body, Body];

/** How far to move `b` from `a`, each way, for them to be `gap` apart. Null when they are. */
function push(a: Body, b: Body, gap: number): [number, number] | null {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    if (a.round || b.round) {
        if (!a.round) {
            const back = push(b, a, gap);
            return back && [-back[0], -back[1]];
        }
        // From the middle of `a` to what is nearest of `b`.
        const { x0, y0, x1, y1 } = b.room;
        const [nx, ny] = b.round
            ? [dx, dy]
            : [Math.max(dx + x0, Math.min(0, dx + x1)), Math.max(dy + y0, Math.min(0, dy + y1))];
        const d = Math.hypot(nx, ny);
        const over = a.r + (b.round ? b.r : 0) + gap - d;
        if (over <= 0) return null;
        const long = Math.hypot(dx, dy);
        if (d < 1) return long < 1 ? [over, 0] : [(dx / long) * over, (dy / long) * over];
        return [(nx / d) * over, (ny / d) * over];
    }
    // How far over each other they are, each way, and the way apart from middle to middle.
    const wide = (dx >= 0 ? a.room.x1 - b.room.x0 : b.room.x1 - a.room.x0) + gap - Math.abs(dx);
    const tall = (dy >= 0 ? a.room.y1 - b.room.y0 : b.room.y1 - a.room.y0) + gap - Math.abs(dy);
    if (wide <= 0 || tall <= 0) return null;
    const [px, py] = wide < tall ? [dx < 0 ? -wide : wide, dy * 0.12] : [dx * 0.12, dy < 0 ? -tall : tall];
    const most = Math.min(wide, tall) / (Math.hypot(px, py) || 1);
    return [px * most, py * most];
}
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
                    const way = a.fixed && b.fixed ? null : push(a, b, gap);
                    if (!way) continue;
                    met = true;
                    const [px, py] = [way[0] * firm, way[1] * firm];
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
 * Finds places for `bodies`: `pulls` end up about `apart` from each other, the rest further, all round the middle and
 * wider than tall, as windows are. Those that are `fixed` stay, and the rest settles round them. `loose`: they may still
 * cover each other, as something else takes them apart.
 */
function settle(bodies: Body[], pulls: Pull[], apart: number, wide = 1.35, loose = false): void {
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
        if (!loose && heat < 0.6 && !(round % 3)) part(bodies, 12, 0.7);
        for (let i = 0; i < n; i++) {
            xs[i] = bodies[i]!.x / wide;
            ys[i] = bodies[i]!.y;
        }
    }
    if (!loose) clear(bodies, 10);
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
        for (let i = 1; placed.some((a) => push(a, b, 4)); i++) {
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

/** Spots from the middle out, as seeds are in a sunflower: evenly spread, and in no rows. */
const SPIRAL = Array.from({ length: 4000 }, (_, i) => ({
    x: Math.cos(i * 2.399963) * Math.sqrt(i),
    y: Math.sin(i * 2.399963) * Math.sqrt(i),
}));
/** Whether `a` is over the name on top of `b`, which is open. */
function hidesName(a: Body, b: Body): boolean {
    if (!a.round || !b.round) return false;
    const [dx, dy] = [a.x - b.x, a.y - (b.y - b.r)];
    return Math.hypot(Math.max(0, Math.abs(dx) - NAME.in - 15), Math.max(0, Math.abs(dy) - NAME.up)) < a.r + 3;
}
/**
 * Draws them all in round the middle, so that what is in a circle fills it: each, from the middle out, takes the free
 * spot that is nearest to the middle, to where it was and to what it is linked to.
 */
function gather(bodies: Body[], gap: number, pulls: Pull[] = []): void {
    // So many are laid close already: only what has grown makes room.
    if (bodies.length > 120) {
        if (bodies.some((b) => b.round)) clear(bodies, 4);
        return;
    }
    const size = (b: Body) => (b.round ? b.r : Math.hypot(b.room.x1 - b.room.x0, b.room.y1 - b.room.y0) / 2);
    /** From the middle to what is furthest from it, of this at a spot. */
    const reach = (b: Body, x: number, y: number) =>
        b.round
            ? Math.hypot(x, y) + b.r
            : Math.hypot(Math.max(x + b.room.x1, -x - b.room.x0), Math.max(y + b.room.y1, -y - b.room.y0));
    const far = (b: Body) => (b.round ? -b.r : Math.hypot(b.x, b.y));
    const placed: Body[] = [];
    for (const b of [...bodies].sort((a, b) => far(a) - far(b))) {
        const was = { x: b.x, y: b.y };
        const inTheWay = (a: Body) =>
            a.round || b.round ? !!push(a, b, gap) || hidesName(a, b) || hidesName(b, a) : meet(a, b, gap);
        const to = pulls.flatMap(([p, q]) => (p === b ? [q] : q === b ? [p] : [])).filter((q) => placed.includes(q));
        const step = Math.max(6, size(b) / 7);
        let [best, x, y] = [Infinity, b.x, b.y];
        for (let i = 0; i < 4000; i++) {
            const out = step * Math.sqrt(i);
            // From here on all of them are worse.
            if (out > best) break;
            b.x = SPIRAL[i]!.x * step;
            b.y = SPIRAL[i]!.y * step;
            let cost = reach(b, b.x, b.y) + 0.05 * Math.hypot(b.x - was.x, b.y - was.y);
            for (const q of to) cost += (0.3 / to.length) * Math.hypot(b.x - q.x, b.y - q.y);
            if (cost < best && !placed.some(inTheWay)) [best, x, y] = [cost, b.x, b.y];
        }
        [b.x, b.y] = [x, y];
        placed.push(b);
    }
    clear(bodies, gap * 0.5);
}

type Circle = Spot & { r: number };
/** The smallest circle round these spots. */
function smallest(points: Spot[]): Circle {
    const out = (c: Circle, p: Spot) => Math.hypot(p.x - c.x, p.y - c.y) > c.r + 1e-6;
    const two = (a: Spot, b: Spot): Circle => ({
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        r: Math.hypot(a.x - b.x, a.y - b.y) / 2,
    });
    const three = (a: Spot, b: Spot, c: Spot): Circle => {
        const [bx, by, cx, cy] = [b.x - a.x, b.y - a.y, c.x - a.x, c.y - a.y];
        const d = 2 * (bx * cy - by * cx);
        if (Math.abs(d) < 1e-9) return [two(a, b), two(a, c), two(b, c)].sort((p, q) => q.r - p.r)[0]!;
        const [x, y] = [
            (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d,
            (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d,
        ];
        return { x: a.x + x, y: a.y + y, r: Math.hypot(x, y) };
    };
    // The furthest out first: then hardly any of the others is outside.
    const mid = points.reduce((m, p) => ({ x: m.x + p.x / points.length, y: m.y + p.y / points.length }), {
        x: 0,
        y: 0,
    });
    const ps = points
        .map((p) => [Math.hypot(p.x - mid.x, p.y - mid.y), p] as const)
        .sort((a, b) => b[0] - a[0])
        .map(([, p]) => p);
    let c: Circle = { ...ps[0]!, r: 0 };
    for (let i = 1; i < ps.length; i++) {
        if (!out(c, ps[i]!)) continue;
        c = { ...ps[i]!, r: 0 };
        for (let j = 0; j < i; j++) {
            if (!out(c, ps[j]!)) continue;
            c = two(ps[i]!, ps[j]!);
            for (let k = 0; k < j; k++) if (out(c, ps[k]!)) c = three(ps[i]!, ps[j]!, ps[k]!);
        }
    }
    return c;
}
/**
 * A circle round these and their names, `pad` off: names may come nearer. Hardly larger than the smallest one, with as
 * much room over them as under them, and room for its own name, half as wide as `title`, over them.
 */
function circleRound(bodies: Pick<Body, 'x' | 'y' | 'r' | 'room'>[], pad: number, title: number): Circle {
    const points = bodies.flatMap(({ x, y, r, room }) => {
        const points: Spot[] = [];
        if (r)
            for (let i = 0; i < 16; i++)
                points.push({
                    x: x + Math.cos((i * Math.PI) / 8) * (r + pad),
                    y: y + Math.sin((i * Math.PI) / 8) * (r + pad),
                });
        // The name is under its circle, or over it.
        const wide = room.y1 > r ? [room.x0 - 5, room.x1 + 5] : room.y0 < -r ? [-NAME.in, NAME.in] : [];
        const high = room.y1 > r ? [room.y1 - 16, room.y1 + 3] : [room.y0 - 6];
        for (const w of wide) for (const h of high) points.push({ x: x + w, y: y + h });
        return points;
    });
    // Of very many, those that are furthest out in some direction say enough: `round` is round all of them.
    const outer = new Set<Spot>(points.length > 1000 ? [] : points);
    for (let i = 0; i < 64 && points.length > 1000; i++) {
        const [dx, dy] = [Math.cos((i * Math.PI) / 32), Math.sin((i * Math.PI) / 32)];
        let far = points[0]!;
        for (const p of points) if (p.x * dx + p.y * dy > far.x * dx + far.y * dy) far = p;
        outer.add(far);
    }
    const least = smallest([...outer]);
    const ys = points.map((p) => p.y);
    const [top, low] = [Math.min(...ys), Math.max(...ys)];
    const round = (y: number): Circle => {
        let r = 0;
        for (const p of points) {
            r = Math.max(r, Math.hypot(p.x - least.x, p.y - y));
            if (Math.abs(p.x - least.x) < title + 12) r = Math.max(r, y - p.y + NAME.up + 6);
        }
        return { x: least.x, y, r };
    };
    for (let t = 1; t > 0; t -= 0.25) {
        const c = round(least.y + ((top - NAME.up + low) / 2 - least.y) * t);
        if (c.r < least.r * 1.12) return c;
    }
    return round(least.y);
}

/** The line under a closed package's name. */
export function underName(p: PackageBox): string {
    if (isAway(p)) return p.here.k === 'unavailable' ? 'Unavailable' : 'Fetching';
    if (p.lost) return p.lost;
    if (p.problem) return "Doesn't check";
    if (p.read.k === 'bad') return "Doesn't check";
    const [gone] = p.unavailable;
    if (gone)
        return p.unavailable.length > 1
            ? `${p.unavailable.length} dependencies unavailable`
            : `${shortCid(parseKey(gone).pkg)} is unavailable`;
    // There is room for the dependency's CID, and not for why: that is in the tree, and inside once it is open.
    if (p.read.k === 'missing')
        return `Missing ${p.read.needs.length === 1 ? shortCid(p.read.needs[0]!) : `${p.read.needs.length} dependencies`}`;
    if (p.read.k !== 'ok') return reasonText(p.read);
    return p.modules.map((m) => m.name).join(', ') || 'Empty';
}

/** The name of what is open is on the top of its circle: how far up that reaches, and about how far in. */
const NAME = { up: 13, in: 40 };
/** What is inside something open: where each thing is, from the middle. */
interface Inside {
    spots: Map<Key, Spot>;
    r: number;
    room: Room;
    note?: number;
    /** Of the modules in it, the open ones. */
    open?: Map<Key, Inside>;
}

export class MapLayout {
    /** Where each package is while all are closed. It stays there, whatever opens, comes or goes. */
    readonly base = new Map<Key, Spot>();
    /** What somebody put where it is: it gives way to what opens, and to nothing else. */
    readonly put = new Set<Key>();
    /** Where a module or a theorem was last, from the middle of what it is in. */
    private readonly inner = new Map<Key, Spot>();
    /** Where everything was the last time. */
    private places: ReadonlyMap<Key, Place> = new Map();
    /** Worked out already: what is in something, while nothing in it changes. */
    private readonly known = new Map<Key, { what: string; inside: Inside }>();

    /** `before`: where packages were the last time Revival was open. */
    constructor(before: Iterable<[Key, Spot]> = [], put: Iterable<Key> = []) {
        for (const [k, s] of before) this.base.set(k, s);
        for (const k of put) this.put.add(k);
    }

    /**
     * The places of everything shown, by key: what something is in comes before it. What is open grows round where it
     * was, and only what it would cover moves: what was opened first, by `open`, makes room first. `at` is where packages
     * are instead, while one of them is being dragged.
     */
    place(packages: PackageBox[], open: ReadonlySet<Key>, at?: ReadonlyMap<Key, Spot>): Map<Key, Place> {
        // One that isn't here any more is a circle with nothing in it, though it was open.
        packages = packages.map((p) => (p.open && isAway(p) ? { ...p, open: false } : p));
        this.findBase(packages);
        const order = [...open];
        const first = (p: PackageBox) => order.indexOf(p.key);
        const insides = new Map<Key, Inside>();
        const bodies = new Map<Key, Body>();
        for (const p of packages)
            bodies.set(p.key, {
                key: p.key,
                ...(at?.get(p.key) ?? this.base.get(p.key)!),
                room: closedRoom(p),
                r: sizeOf(p),
            });
        for (const p of packages.filter((p) => p.open).sort((a, b) => first(a) - first(b))) {
            const got = this.packageInside(p);
            insides.set(p.key, got);
            Object.assign(bodies.get(p.key)!, { room: got.room, r: got.r });
            if (!at) makeRoom([...bodies.values()], bodies.get(p.key)!);
        }
        if (!at) untangle(packages, bodies, this.put);
        const out = new Map<Key, Place>();
        const put = (place: Place) => out.set(place.key, place);
        /** What is in something open, whose middle is `at`. */
        const fill = (up: Key, pkg: PackageBox, inside: Inside, at: Spot, module?: ModuleBox) => {
            const mid = (key: Key) => {
                const s = inside.spots.get(key)!;
                return { x: at.x + s.x, y: at.y + s.y };
            };
            for (const theorem of module?.theorems ?? []) {
                const { key } = theorem;
                put({ ...mid(key), room: theoremRoom(theorem), key, up, open: false, pkg, module, theorem, r: DOT });
            }
            for (const m of modulesIn(up, pkg)) {
                const own = inside.open?.get(m.key);
                const spot = mid(m.key);
                put({
                    ...spot,
                    room: own?.room ?? moduleRoom(m, pkg),
                    key: m.key,
                    up,
                    open: m.open,
                    pkg,
                    module: m,
                    r: own?.r ?? sizeOfModule(m, pkg),
                    note: own?.note,
                });
                if (own) fill(m.key, pkg, own, spot, m);
            }
        };
        for (const pkg of packages) {
            const { x, y, room } = bodies.get(pkg.key)!;
            const got = insides.get(pkg.key);
            put({ x, y, room, key: pkg.key, open: pkg.open, pkg, r: got?.r ?? sizeOf(pkg), note: got?.note });
            if (got) fill(pkg.key, pkg, got, { x, y });
        }
        this.places = out;
        this.turnInside(out);
        return out;
    }

    /**
     * Turns the modules of an open package round its middle, or swaps its sides, if fewer arrows to and from them then go
     * through another module. Not where somebody put one of them.
     */
    private turnInside(places: ReadonlyMap<Key, Place>): void {
        const all = [...places.values()];
        if (places.size > 2000) return;
        const arrows = all.some((p) => p.module && p.open) ? arrowsOf(places) : [];
        for (const box of all) {
            if (!box.open || box.up || this.moved.has(box.key)) continue;
            const modules = all.filter((p) => p.up === box.key);
            const round = modules.filter((p) => p.open);
            if (modules.length < 2 || !round.length) continue;
            /** Which of the modules this is in, if any. */
            const holder = (k: Key) => {
                let p = places.get(k);
                while (p && p.up !== box.key) p = p.up && places.get(p.up);
                return p ?? null;
            };
            const ends = arrows.flatMap(({ from, to }) => {
                const [a, b] = [holder(from), holder(to)];
                return a === b || (!a && from === box.key) || (!b && to === box.key)
                    ? []
                    : [{ from: places.get(from)!, to: places.get(to)!, a, b }];
            });
            if (!ends.length) continue;
            const spots = new Map<Place, Spot>();
            /** Turned by `turn`, and its sides swapped for `side` -1: how much is in the way then. */
            const cost = (turn: number, side: number) => {
                const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
                for (const m of modules) {
                    const [x, y] = [(m.x - box.x) * side, m.y - box.y];
                    spots.set(m, { x: box.x + x * cos - y * sin, y: box.y + x * sin + y * cos });
                }
                if (turn || side < 0)
                    for (const [i, m] of modules.entries()) {
                        const a = body(m, spots.get(m)!);
                        const top = a.y + a.room.y0 - (box.y - box.r);
                        if (top < NAME.up + 4 && Math.abs(a.x - box.x) < nameOf(box.pkg).length * 4.3 + 50)
                            return Infinity;
                        for (const [x, y] of [
                            [a.room.x0, a.room.y1],
                            [a.room.x1, a.room.y1],
                        ] as const)
                            if (!m.open && Math.hypot(a.x + x - box.x, a.y + y - box.y) > box.r) return Infinity;
                        for (const n of modules.slice(i + 1)) {
                            const b = body(n, spots.get(n)!);
                            if (push(a, b, 4) || hidesName(a, b) || hidesName(b, a)) return Infinity;
                        }
                    }
                let sum = (turn || side < 0 ? 0.5 : 0) + Math.min(turn, 2 * Math.PI - turn) * 0.05;
                for (const { from, to, a, b } of ends) {
                    const at = (p: Place, m: Place | null) =>
                        m ? { x: p.x - m.x + spots.get(m)!.x, y: p.y - m.y + spots.get(m)!.y } : p;
                    const [s, e] = [at(from, a), at(to, b)];
                    const [dx, dy] = [e.x - s.x, e.y - s.y];
                    for (const m of round) {
                        if (m === a || m === b) continue;
                        const { x, y } = spots.get(m)!;
                        const t = Math.min(
                            1,
                            Math.max(0, ((x - s.x) * dx + (y - s.y) * dy) / (dx * dx + dy * dy || 1)),
                        );
                        const near = Math.hypot(s.x + dx * t - x, s.y + dy * t - y);
                        if (near < m.r + 8) sum += 1 + (m.r + 8 - near) / m.r;
                    }
                }
                return sum;
            };
            let [least, best] = [cost(0, 1), [0, 1]];
            if (least < 1) continue;
            for (const side of [1, -1])
                for (let i = 0; i < 48; i++) {
                    const turn = (i * Math.PI) / 24;
                    const sum = cost(turn, side);
                    if (sum < least - 0.1) [least, best] = [sum, [turn, side]];
                }
            cost(best[0]!, best[1]!);
            for (const m of modules) {
                const by = { x: spots.get(m)!.x - m.x, y: spots.get(m)!.y - m.y };
                for (const p of m.open ? all : [m])
                    if (holder(p.key) === m) {
                        p.x += by.x;
                        p.y += by.y;
                    }
            }
        }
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
            if (was) return { key: p.key, ...was, room: closedRoom(p), r: sizeOf(p), fixed: true };
            const near = p.deps.map((d) => this.base.get(d)).find((s) => !!s);
            const [dx, dy] = scatter(p.key);
            const far = apart * 0.6 * Math.sqrt(i + 0.5);
            const mid = near ?? { x: Math.cos(i * 2.4) * far * 1.4, y: Math.sin(i * 2.4) * far * 0.8 };
            return {
                key: p.key,
                x: mid.x + dx * apart * 0.6,
                y: mid.y + dy * apart * 0.6,
                room: closedRoom(p),
                r: sizeOf(p),
            };
        });
        const by = new Map(bodies.map((b) => [b.key, b]));
        const links = packages.map((p): [Key, Key[]] => [p.key, p.deps]);
        if (missing.length) settle(bodies, pullsOf(links, by), apart);
        for (const b of bodies) b.fixed = stays.has(b.key);
        clear(bodies, 4);
        for (const b of bodies) this.base.set(b.key, whole(b));
    }

    private packageInside(p: PackageBox): Inside {
        const note = hasNote(p) ? { w: 220, h: 54 } : p.modules.length ? null : { w: 160, h: 20 };
        return this.inside(p.key, p, [], 8, note, nameOf(p).length * 8.6);
    }
    private moduleInside(m: ModuleBox, p: PackageBox): Inside {
        const note = moduleHasNote(m, p) ? { w: 190, h: m.count ? 54 : 20 } : null;
        return this.inside(m.key, p, m.theorems, 9, note, nameIn(m).length * 7.6);
    }
    /** What is in something open: theorems, and modules. */
    private inside(
        key: Key,
        p: PackageBox,
        theorems: TheoremBox[],
        pad: number,
        note: { w: number; h: number } | null,
        title: number,
    ): Inside {
        const modules = modulesIn(key, p);
        const open = new Map<Key, Inside>();
        for (const m of modules) if (m.open) open.set(m.key, this.moduleInside(m, p));
        const what = JSON.stringify([
            note,
            theorems.map((t) => [t.key, t.uses]),
            modules.map((m) => [m.key, countOf(m, p), m.imports, m.open && this.known.get(m.key)?.what]),
        ]);
        return this.remember(key, what, () => {
            /** What is linked to something in one of the modules is linked to that one here. */
            const here = (k: Key): Key => {
                if (!modules.length || parseKey(k).pkg !== p.pkg) return k;
                let at: Key | undefined = k.startsWith('t:') ? moduleOf(k) : k;
                while (at && at !== key && nestOf(p).up.get(at) !== key) at = nestOf(p).up.get(at);
                return at && at !== key ? at : k;
            };
            const links = [
                ...theorems.map((t): [Key, Key[]] => [t.key, t.uses.map(here)]),
                ...modules.map((m): [Key, Key[]] => [m.key, m.imports.map(here)]),
            ];
            // As with packages: places for all of them closed, and then room made for what is open.
            const spots = this.find(
                [
                    ...theorems.map((t) => ({ key: t.key, x: 0, y: 0, room: theoremRoom(t), r: DOT })),
                    ...modules.map((m) => ({ key: m.key, x: 0, y: 0, room: moduleRoom(m, p), r: sizeOfModule(m, p) })),
                ],
                links,
                theorems.length ? 50 : 82,
                theorems.length ? 5 : 10,
            );
            const grown = spots.filter((b) => open.has(b.key));
            for (const g of grown) {
                const own = open.get(g.key)!;
                const more = own.r - g.r;
                Object.assign(g, { r: own.r, room: own.room, round: true });
                // Where somebody put it, it stays.
                if (this.moved.has(key)) continue;
                for (const b of spots) {
                    const d = Math.hypot(b.x - g.x, b.y - g.y);
                    if (b === g || !d) continue;
                    b.x += ((b.x - g.x) / d) * more;
                    b.y += ((b.y - g.y) / d) * more;
                }
            }
            if (modules.length && this.moved.has(key)) clear(spots, 10);
            // Theorems stay by what they are linked to, or their arrows would go round what is open.
            else if (grown.length)
                gather(spots, 7, theorems.length ? pullsOf(links, new Map(spots.map((b) => [b.key, b]))) : []);
            const turned = smallestTurn(spots, (at) => around(at, pad, note, title), !this.moved.has(key));
            return { ...turned, open };
        });
    }
    private remember(key: Key, what: string, make: () => Inside): Inside {
        const was = this.known.get(key);
        if (was?.what === what) return was.inside;
        const inside = make();
        this.known.set(key, { what, inside });
        return inside;
    }
    /** What somebody moved something in. */
    private readonly moved = new Set<Key>();
    /** Places inside something, each thing where it was before if it was there. */
    private find(bodies: Body[], links: [Key, Key[]][], apart: number, gap: number): Body[] {
        const fresh = bodies.filter((b) => !this.inner.has(b.key)).length;
        const mostly = fresh <= bodies.length / 2;
        for (const [i, b] of bodies.entries()) {
            const was = mostly ? this.inner.get(b.key) : undefined;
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
        const pulls = pullsOf(links, by);
        if (fresh) settle(bodies, pulls, apart, 1, !mostly);
        if (fresh && !mostly) gather(bodies, gap, pulls);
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
            // As they are seen: the middle of it all is found again after.
            x: p.x,
            y: p.y,
            room: p.room,
            r: p.r,
            round: p.open && !!p.up,
            fixed: p.key === key,
        }));
        const at = siblings.find((p) => p.key === key)!;
        this.moved.add(at.up!);
        follow(bodies, arrows, key, { x: at.x + by.x, y: at.y + by.y }, key.startsWith('t:') ? 3 : 8);
        for (const b of bodies) this.inner.set(b.key, { x: b.x, y: b.y });
        for (let k = at.up; k; k = this.places.get(k)?.up) this.known.delete(k);
    }
    /** Where packages go while one of them is dragged to `to`. */
    drag(key: Key, to: Spot, shown: Place[], arrows: Arrow[]): Map<Key, Spot> {
        const bodies = shown.map((p): Body => ({
            key: p.key,
            x: p.x,
            y: p.y,
            room: p.room,
            r: p.r,
            round: p.open && !!p.up,
            fixed: p.key === key,
        }));
        follow(bodies, arrows, key, to);
        return new Map(bodies.map((b) => [b.key, { x: b.x, y: b.y }]));
    }
    /** What was dragged, `key`, stays: each package by as much as it moved on the map, and clear of each other. */
    drop(key: Key, was: ReadonlyMap<Key, Spot>, now: ReadonlyMap<Key, Spot>): void {
        this.put.add(key);
        const bodies = this.shown.map((p): Body => {
            const [b, from, to] = [this.base.get(p.key)!, was.get(p.key), now.get(p.key)];
            const by = from && to ? { x: to.x - from.x, y: to.y - from.y } : { x: 0, y: 0 };
            return {
                key: p.key,
                ...(p.key === key && to ? to : { x: b.x + by.x, y: b.y + by.y }),
                room: closedRoom(p),
                r: sizeOf(p),
                fixed: p.key === key,
            };
        });
        clear(bodies, 6);
        for (const b of bodies) this.base.set(b.key, whole(b));
    }
}

/** As it is remembered, so that nothing is a little off the next time. */
const whole = ({ x, y }: Spot): Spot => ({ x: Math.round(x), y: Math.round(y) });

/** One step of a drag: what is linked to it comes along, and what it runs into gives way. */
function follow(bodies: Body[], arrows: Arrow[], key: Key, to: Spot, gap = 8): void {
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
    for (let i = 0; i < 6 && part(bodies, gap, 0.7); i++);
}

const pullsOf = (links: [Key, Key[]][], by: Map<Key, Body>): Pull[] =>
    links.flatMap(([from, to]) =>
        [...new Set(to)].flatMap((k): Pull[] => (k !== from && by.has(k) ? [[by.get(from)!, by.get(k)!]] : [])),
    );

/** The middle of the circle round it all becomes the middle. `note` is the room of what it says, under the rest. */
function around(bodies: Body[], pad: number, note: { w: number; h: number } | null, title: number): Inside {
    const items: Parameters<typeof circleRound>[0] = [...bodies];
    let low = -(note?.h ?? 0) / 2;
    if (note) {
        for (const b of bodies) low = Math.max(low, b.y + b.room.y1 + 10);
        // As the name of a circle of no size.
        items.push({ x: 0, y: low, r: 0, room: { x0: -note.w / 2, x1: note.w / 2, y0: 0, y1: note.h } });
    }
    const c = circleRound(items, pad, title / 2);
    // ▾ is before the name.
    const wide = title / 2 + 26;
    const r = Math.max(c.r, wide);
    return {
        spots: new Map(bodies.map((b) => [b.key, { x: b.x - c.x, y: b.y - c.y }])),
        r,
        room: { x0: -r, x1: r, y0: -r - NAME.up, y1: r },
        ...(note ? { note: low - c.y } : {}),
    };
}

/** What `circle` makes of these, turned round their middle to where that is smallest. */
function smallestTurn(bodies: Body[], circle: (at: Body[]) => Inside, may: boolean): Inside {
    let best = circle(bodies);
    if (!may || bodies.length < 2 || bodies.length > 40 || !bodies.some((b) => b.round)) return best;
    for (let i = 1; i < 12; i++) {
        const [cos, sin] = [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)];
        const at = bodies.map((b) => ({ ...b, x: b.x * cos - b.y * sin, y: b.x * sin + b.y * cos }));
        if (at.some((a, j) => at.some((b, k) => (k > j && push(a, b, 4)) || (k !== j && hidesName(a, b))))) continue;
        const next = circle(at);
        if (next.r < best.r - 1) best = next;
    }
    return best;
}

const body = (p: Place, at: Spot): Body => ({ key: p.key, ...at, room: p.room, r: p.r, round: p.open && !!p.up });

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
            let on = placed.find((a) => meet(a, b, a === grown ? GAP : 8));
            on;
            on = placed.find((a) => meet(a, b, a === grown ? GAP : 8))
        ) {
            // As far along its way as it takes to be clear of that one.
            const gap = (on === grown ? GAP : 8) + 0.5;
            const x = ux > 0 ? on.x + on.room.x1 + gap - b.room.x0 - b.x : on.x + on.room.x0 - gap - b.room.x1 - b.x;
            const y = uy > 0 ? on.y + on.room.y1 + gap - b.room.y0 - b.y : on.y + on.room.y0 - gap - b.room.y1 - b.y;
            const go = Math.min(Math.abs(ux) > 1e-3 ? x / ux : Infinity, Math.abs(uy) > 1e-3 ? y / uy : Infinity);
            b.x += ux * Math.max(go, 0.5);
            b.y += uy * Math.max(go, 0.5);
        }
        placed.push(b);
    }
}

/**
 * Takes closed packages round what is open, so that what links them to others doesn't go through it: each to the free
 * spot beside something open, or near those it is linked to, where the fewest links do.
 */
function untangle(packages: PackageBox[], bodies: ReadonlyMap<Key, Body>, stay: ReadonlySet<Key>): void {
    const opened = packages.filter((p) => p.open).map((p) => bodies.get(p.key)!);
    if (!opened.length || packages.length > 300) return;
    const next = new Map<Key, Set<Body>>(packages.map((p) => [p.key, new Set()]));
    for (const p of packages)
        for (const k of [...p.deps, ...p.modules.flatMap((m) => m.imports.map((i) => pkgKey(parseKey(i).pkg)))]) {
            const to = bodies.get(k);
            if (!to || k === p.key) continue;
            next.get(p.key)!.add(to);
            next.get(k)!.add(bodies.get(p.key)!);
        }
    const all = [...bodies.values()];
    /** How much of what is open, or of closed circles, the links of this go through. */
    const crossed = (b: Body) => {
        let sum = 0;
        for (const c of next.get(b.key)!) {
            const [dx, dy] = [c.x - b.x, c.y - b.y];
            const long = dx * dx + dy * dy || 1;
            const among = (o: Body, room: number) => {
                if (o === b || o === c) return 0;
                const t = Math.min(1, Math.max(0, ((o.x - b.x) * dx + (o.y - b.y) * dy) / long));
                return Math.max(0, 1 - Math.hypot(b.x + dx * t - o.x, b.y + dy * t - o.y) / (o.r + room));
            };
            for (const o of opened) {
                const deep = among(o, 16);
                if (deep) sum += 400 + deep * 600;
            }
            for (const o of all) if (among(o, 4)) sum += 40;
        }
        return sum;
    };
    const closed = packages.filter((p) => !p.open && !stay.has(p.key)).map((p) => bodies.get(p.key)!);
    for (let round = 0; round < 3; round++) {
        let moved = false;
        for (const b of closed) {
            const now = crossed(b);
            if (now < 400) continue;
            const was = { x: b.x, y: b.y };
            const cost = () => {
                let sum = crossed(b) + 0.35 * Math.hypot(b.x - was.x, b.y - was.y);
                for (const c of next.get(b.key)!) sum += 0.25 * Math.max(0, Math.hypot(c.x - b.x, c.y - b.y) - c.r);
                return sum;
            };
            let [best, to] = [cost() - 200, was];
            for (const o of [...opened, ...next.get(b.key)!])
                for (let i = 0; i < 96; i++) {
                    const turn = (i * Math.PI) / 16;
                    const far = o.r + b.r + 45 + Math.floor(i / 32) * 70;
                    [b.x, b.y] = [o.x + Math.cos(turn) * far * 1.1, o.y + Math.sin(turn) * far];
                    if (all.some((a) => a !== b && meet(a, b, 8))) continue;
                    const sum = cost();
                    if (sum < best) [best, to] = [sum, { x: b.x, y: b.y }];
                }
            Object.assign(b, to);
            moved ||= to !== was;
        }
        if (!moved) return;
    }
}

function closedRoom(p: PackageBox): Room {
    const r = sizeOf(p);
    const w =
        Math.min(WIDEST.package, Math.max(nameOf(p).length * (p.draft ? 8.6 : 8.2) + 8, underName(p).length * 7 + 12)) /
        2;
    // Why it is unavailable is a line more.
    const why = p.here.k === 'unavailable' ? p.here.reason.length * 7 + 12 : 0;
    const x = Math.max(w, r + 9, why / 2);
    return { x0: -x, x1: x, y0: -r - 9, y1: r + (why ? 66 : 50) };
}
function moduleRoom(m: ModuleBox, p: PackageBox): Room {
    const r = sizeOfModule(m, p);
    const w = Math.min(WIDEST.module, nameIn(m).length * 7) / 2 + 6;
    return { x0: -Math.max(w, r + 4), x1: Math.max(w, r + 4), y0: -r - 4, y1: r + 29 };
}
function theoremRoom(t: TheoremBox): Room {
    const w = Math.min(WIDEST.theorem, t.name.length * 6.95 + 6) / 2;
    return { x0: -w, x1: w, y0: -DOT - 2, y1: DOT + 18 };
}

/** The bends tried, in this order, until an arrow is clear of what it has nothing to do with. */
const BENDS = [0.07, 0.035, 0.14, 0.22, 0.32, 0.45, 0.6, 0.8, 1.05, 1.35, 1.7].flatMap((b) => [b, -b]);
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
    const opened = [...places.values()].filter((p) => p.open);
    const isIn = (key: Key, box: Key) => {
        for (let k: Key | undefined = key; k; k = places.get(k)?.up) if (k === box) return true;
        return false;
    };
    for (const arrow of arrows) {
        const [a, b] = [places.get(arrow.from)!, places.get(arrow.to)!];
        const long = Math.hypot(a.x - b.x, a.y - b.y);
        const steps = Math.min(60, Math.ceil(long / 14));
        // What both ends are in: the arrow stays in it, if it can.
        const both = opened.filter((p) => isIn(a.key, p.key) && isIn(b.key, p.key)).at(-1);
        const others = opened.filter((p) => ![a.key, b.key].some((k) => p.up === k || isIn(k, p.key)));
        let least = Infinity;
        for (const bend of BENDS) {
            // The shortest way, unless that is over something.
            let cost = bend * bend * 3 * Math.min(2, Math.max(0.5, long / 300)) + (bend < 0 ? 0.005 : 0);
            for (let s = 1; s < steps && cost < least; s++) {
                const { x, y } = onCurve(a, b, bend, s / steps);
                if (both && Math.hypot(x - both.x, y - both.y) > both.r) cost += 0.5;
                for (const p of others) {
                    const d = Math.hypot(x - p.x, y - p.y);
                    if (d < p.r + 5) cost += 20 + (p.r - d) / 20;
                }
                for (const p of grid.get(cell(Math.floor(x / SIDE), Math.floor(y / SIDE))) ?? []) {
                    if (p === a || p === b || p.up === a.key || p.up === b.key) continue;
                    const [dx, dy] = [x - p.x, y - p.y];
                    if (dx * dx + dy * dy < (p.r + 5) ** 2) cost += 1.5;
                    else if (dy > 0 && dy < p.room.y1 && dx > p.room.x0 && dx < p.room.x1) cost += 0.12;
                }
            }
            if (cost < least) [least, arrow.bend] = [cost, bend];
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
            join(module!.key, moduleOf(u));
            join(pkg.key, pkgKey(parseKey(u).pkg));
        }
    }
    // Of a closed package too, the modules say what they import: it goes from the package then.
    for (const p of places.values()) {
        if (p.module) continue;
        for (const m of p.pkg.modules)
            for (const i of m.imports) {
                if (!joined.has(`${m.key}>${i}`)) tie(standsFor(places, m.key)!, i);
                join(p.key, pkgKey(parseKey(i).pkg));
            }
    }
    for (const { key, module, pkg } of places.values())
        if (!module) for (const d of pkg.deps) if (!joined.has(`${key}>${d}`)) tie(key, d);
    return [...out.values()];
}

/** The module a theorem is in. */
function moduleOf(theorem: Key): Key {
    const at = parseKey(theorem) as { pkg: string; name: string };
    return modKey(at.pkg, at.name.slice(0, at.name.lastIndexOf('.')));
}
/** What is drawn for this: itself, or the closed circle it is in. Undefined when its package isn't on the map. */
export function standsFor(places: ReadonlyMap<Key, Place>, key: Key): Key | undefined {
    const top = pkgKey(parseKey(key).pkg);
    const pkg = places.get(top)?.pkg;
    if (!pkg) return undefined;
    let k = key;
    while (!places.has(k)) k = k.startsWith('t:') ? moduleOf(k) : (nestOf(pkg).up.get(k) ?? top);
    return k;
}
