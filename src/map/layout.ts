// Where everything on the map goes: packages, the modules in them, and the theorems in those. Only sizes and places:
// nothing is drawn here. The same things, open in the same order, always lie the same way.

import { modKey, parseKey, pkgKey, type Key, type ModuleBox, type PackageBox, type TheoremBox } from './types';

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface Place extends Rect {
    key: Key;
    /** The box it is in. */
    up?: Key;
    open: boolean;
    pkg: PackageBox;
    module?: ModuleBox;
    theorem?: TheoremBox;
}
/** An arrow, from what uses to what is used: its ends are drawn. */
export interface Arrow {
    from: Key;
    to: Key;
}

/** A closed package. */
export const CLOSED = { w: 218, h: 62 };
const ACROSS = 92; // between columns: room for the arrows
const DOWN = 30;
/** What a box that had to move keeps from the one that moved it. */
export const GAP = 22;
/** A line of theorems: the mark, and the name under it. */
const LINE = 62;

/** How tall a box's title is: a finger needs more room than a mouse. */
export const titleHeight = (touch: boolean) => (touch ? 44 : 36);

interface Sized {
    w: number;
    h: number;
}
interface SizedModule extends Sized {
    module: ModuleBox;
    open: boolean;
    x: number;
    y: number;
    cells: (Rect & { theorem: TheoremBox })[];
}

/** An open module's theorems in lines, each below what it uses of the same module. */
function lines(theorems: TheoremBox[], across: number): TheoremBox[][] {
    const own = new Map(theorems.map((t) => [t.key, t]));
    const level = new Map<Key, number>();
    // Without recursion: a chain of proofs can be thousands long.
    for (const first of theorems) {
        const todo = [first];
        while (todo.length) {
            const t = todo.at(-1)!;
            if (level.has(t.key) && level.get(t.key)! >= 0) {
                todo.pop();
                continue;
            }
            const below = t.uses.map((u) => own.get(u)).filter((u): u is TheoremBox => !!u && u !== t);
            const wait = level.has(t.key) ? [] : below.filter((u) => !level.has(u.key));
            level.set(t.key, -1); // being looked at: a circle, which Unilog doesn't allow, ends here
            if (wait.length) todo.push(...wait);
            else {
                level.set(t.key, Math.max(0, ...below.map((u) => (level.get(u.key) ?? -1) + 1)));
                todo.pop();
            }
        }
    }
    const levels: TheoremBox[][] = [];
    for (const t of theorems) (levels[level.get(t.key)!] ??= []).push(t);
    const cut = (ts: TheoremBox[]) =>
        Array.from({ length: Math.ceil(ts.length / across) }, (_, i) => ts.slice(i * across, (i + 1) * across));
    const out = levels.flatMap(cut);
    // One long chain would be a box as tall as it is long: then they are in the order of the file.
    return out.length > 4 * Math.ceil(theorems.length / across) ? cut(theorems) : out;
}

function sizeModule(m: ModuleBox, touch: boolean): SizedModule {
    const toggle = touch ? 44 : 32;
    const at = { module: m, x: 0, y: 0, cells: [] as SizedModule['cells'] };
    const open = m.open;
    if (!open)
        return { ...at, open, w: Math.max(150, Math.ceil(m.name.length * 7.6) + toggle + 62), h: Math.max(40, toggle) };
    if (!m.theorems.length) return { ...at, open, w: Math.max(260, m.name.length * 8 + 90), h: 96 };
    const title = titleHeight(touch);
    const longest = m.theorems.reduce((n, t) => Math.max(n, t.name.length), 0);
    const w1 = Math.min(240, Math.max(92, longest * 7 + 18)); // a longer name is cut short
    // About as wide as it is tall, so that it is seen whole at the nearest zoom.
    const ls = lines(m.theorems, Math.max(2, Math.ceil(Math.sqrt((m.theorems.length * LINE * 1.4) / w1))));
    const cols = ls.reduce((n, l) => Math.max(n, l.length), 0);
    const w = Math.max(cols * w1 + 20, m.name.length * 8 + 90);
    for (const [row, l] of ls.entries())
        for (const [i, theorem] of l.entries())
            at.cells.push({ theorem, x: (w - l.length * w1) / 2 + i * w1, y: title + 2 + row * LINE, w: w1, h: 50 });
    return { ...at, open, w, h: title + ls.length * LINE + 6 };
}

/** What an open box says besides what is in it: why a package can't be read, or what is wrong with a draft. */
export const hasNote = (p: PackageBox) => p.read.k !== 'ok' || !!p.problem || !!p.lost;

/** An open package: its modules in rows. */
function sizePackage(p: PackageBox, touch: boolean) {
    const pad = 14;
    const modules = p.modules.map((m) => sizeModule(m, touch));
    // About as wide as it is tall, here too.
    const area = modules.reduce((n, m) => n + (m.w + pad) * (m.h + pad), 0);
    const widest = Math.max(430, Math.sqrt(area * 1.4), ...modules.map((m) => m.w));
    let x = pad,
        y = titleHeight(touch) + 4,
        row = 0,
        w = 200;
    for (const m of modules) {
        if (x > pad && x + m.w > widest + pad) {
            x = pad;
            y += row + pad;
            row = 0;
        }
        [m.x, m.y] = [x, y];
        x += m.w + pad;
        row = Math.max(row, m.h);
        w = Math.max(w, x);
    }
    const note = hasNote(p) ? 78 : modules.length ? 0 : 40;
    return {
        modules,
        w: Math.max(w, note ? 300 : 0, (p.nickname ?? p.title).length * 9 + 130),
        h: y + row + pad + note,
    };
}

const near = (a: Rect, b: Rect) =>
    a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;

export class MapLayout {
    /** Where the packages no open draft uses are, below the rest. One keeps its place while it is on the map. */
    private readonly slots = new Map<Key, number>();

    /**
     * The places of everything shown, by key: a box before what is in it. A package's column is its `depth`. Those
     * places are for closed boxes, and never depend on what is open: an open box grows right and down from its own, and
     * only what it would cover moves. What was opened first, by `open`, makes room first.
     */
    place(packages: PackageBox[], open: ReadonlySet<Key>, touch = false): Map<Key, Place> {
        const boxes = this.closed(packages);
        const sizes = new Map<Key, ReturnType<typeof sizePackage>>();
        const order = [...open];
        const first = (p: PackageBox) => order.indexOf(p.key);
        for (const p of packages.filter((p) => p.open).sort((a, b) => first(a) - first(b))) {
            const size = sizePackage(p, touch);
            sizes.set(p.key, size);
            this.grow(boxes, p.key, size);
        }
        const out = new Map<Key, Place>();
        const put = (place: Place) => out.set(place.key, place);
        for (const pkg of packages) {
            const box = boxes.get(pkg.key)!;
            put({ ...box, key: pkg.key, open: pkg.open, pkg });
            for (const { module, x, y, w, h, open, cells } of sizes.get(pkg.key)?.modules ?? []) {
                const at = { x: box.x + x, y: box.y + y };
                put({ ...at, w, h, key: module.key, up: pkg.key, open, pkg, module });
                for (const { theorem, x, y, w, h } of cells) {
                    const cell = { x: at.x + x, y: at.y + y, w, h };
                    put({ ...cell, key: theorem.key, up: module.key, open: false, pkg, module, theorem });
                }
            }
        }
        return out;
    }

    private closed(packages: PackageBox[]): Map<Key, Rect> {
        const { w, h } = CLOSED;
        const columns: Key[][] = [];
        for (const p of packages) if (p.depth !== null) (columns[p.depth] ??= []).push(p.key);
        const tall = columns.reduce((n, c) => Math.max(n, c.length), 0) * (h + DOWN);
        const out = new Map<Key, Rect>();
        columns.forEach((column, d) => {
            // A short column is beside the middle of the longest. The drafts, which everything starts from, are on top.
            const top = d ? (tall - column.length * (h + DOWN)) / 2 : 0;
            column.forEach((key, i) => out.set(key, { x: d * (w + ACROSS), y: top + i * (h + DOWN), w, h }));
        });
        const rest = packages.filter((p) => p.depth === null).map((p) => p.key);
        const here = new Set(rest);
        for (const key of this.slots.keys()) if (!here.has(key)) this.slots.delete(key);
        const taken = new Set(this.slots.values());
        let free = 0;
        for (const key of rest) {
            if (!this.slots.has(key)) {
                while (taken.has(free)) free++;
                taken.add(free);
                this.slots.set(key, free);
            }
            const i = this.slots.get(key)!;
            out.set(key, {
                x: (i % 4) * (w + 46),
                y: (tall ? tall + 50 : 0) + Math.floor(i / 4) * (h + DOWN + 10),
                w,
                h,
            });
        }
        return out;
    }

    /** Opens a box where it is. What it covers moves right or down, just clear of it, and what that covers in turn. */
    private grow(boxes: Map<Key, Rect>, key: Key, { w, h }: Sized): void {
        const box = boxes.get(key)!;
        const was = { ...box };
        Object.assign(box, { w, h });
        const todo: [Rect, 'x' | 'y' | null][] = [[box, null]];
        while (todo.length) {
            const [a, way] = todo.shift()!;
            for (const b of boxes.values()) {
                if (b === a || b === box || !near(a, b)) continue;
                const dx = a.x + a.w + GAP - b.x,
                    dy = a.y + a.h + GAP - b.y;
                // On the way it is already: what is right of the box moves right, and what is under it, down.
                const go =
                    way ?? (b.x >= was.x + was.w - 1 ? 'x' : b.y >= was.y + was.h - 1 ? 'y' : dx < dy ? 'x' : 'y');
                if (go === 'x') b.x += dx;
                else b.y += dy;
                todo.push([b, go]);
            }
        }
    }
}

/**
 * The arrows between what is drawn. A proof's go from theorem to theorem; where a box is closed, its theorems' go to and
 * from the box, and the same arrow is there once. Modules that no such arrow joins have one for an import, and packages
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
        if (to && !isIn(from, to) && !isIn(to, from)) out.set(`${from}>${to}`, { from, to });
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
