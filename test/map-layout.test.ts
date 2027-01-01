import { describe, expect, it } from 'vitest';
import { arrowsOf, GAP, MapLayout, type Place } from '../src/map/layout';
import { modKey, parseKey, pkgKey, thmKey, type Key, type PackageBox } from '../src/map/types';

const NONE: ReadonlySet<Key> = new Set<Key>();
/** A box of three modules. */
const box = (pkg: string, depth: number | null, counts: number[]): PackageBox => ({
    key: pkgKey(pkg),
    pkg,
    title: pkg,
    color: 'red',
    draft: depth === 0,
    current: false,
    depth,
    deps: [],
    count: counts.reduce((a, b) => a + b, 0),
    open: false,
    read: { k: 'ok' },
    modules: counts.map((count, m) => ({
        key: modKey(pkg, `M${m}`),
        name: `M${m}`,
        count,
        imports: [],
        open: false,
        theorems: Array.from({ length: count }, (_, i) => ({
            key: thmKey(pkg, `M${m}.t${i}`),
            name: `theorem_${i}`,
            axiom: !(i % 3),
            contra: false,
            prop: 'p',
            desc: '',
            rests: 1,
            uses: i % 3 ? [thmKey(pkg, `M${m}.t${i - 1}`)] : [],
        })),
    })),
});
/** 5 drafts and 40 packages: 20 of them in three columns, and 20 that nothing open uses. */
const many = () => [
    ...Array.from({ length: 5 }, (_, i) => box(`d${i}`, 0, [6, 4, 1])),
    ...Array.from({ length: 40 }, (_, i) => box(`k${i}`, i < 20 ? 1 + (i % 3) : null, [20, 12, 8])),
];
/** As it is with these open. */
const shown = (packages: PackageBox[], open: ReadonlySet<Key>) => {
    for (const p of packages) {
        p.open = open.has(p.key);
        for (const m of p.modules) {
            m.open = open.has(m.key);
            if (!p.open || !m.open) m.theorems = [];
        }
    }
    return packages;
};
const place = (layout: MapLayout, packages: PackageBox[], open = NONE) => layout.place(shown(packages, open), open);
const allOf = (id: string) => [pkgKey(id), ...['M0', 'M1', 'M2'].map((m) => modKey(id, m))];
const spots = (at: Map<Key, Place>) => [...at.values()].map((p) => [p.key, p.x, p.y, p.w, p.h]);
const boxes = (at: Map<Key, Place>) => [...at.values()].filter((p) => !p.module);

describe('the map', () => {
    it('opens a box where it is, moves only what that covers, and closes back to just how it was', () => {
        const layout = new MapLayout();
        const shut = place(layout, many());
        expect(shut.size).toBe(45);
        for (const id of ['d2', 'k5', 'k30']) {
            const open = place(layout, many(), new Set(allOf(id)));
            const [a, b] = [shut.get(pkgKey(id))!, open.get(pkgKey(id))!];
            expect([b.x, b.y]).toEqual([a.x, a.y]);
            const moved = boxes(open).filter((p) => p.x !== shut.get(p.key)!.x || p.y !== shut.get(p.key)!.y);
            expect(moved.length).toBeLessThan(40);
            expect(spots(place(layout, many()))).toEqual(spots(shut));
        }
    });

    it('never lays one box over another, whatever is open', () => {
        const ids = many().map((p) => p.pkg);
        for (let seed = 1; seed <= 30; seed++) {
            const open = ids.filter((_, i) => (i * 7919 * seed) % 11 < 1 + (seed % 5));
            if (seed % 2) open.reverse();
            const all = boxes(place(new MapLayout(), many(), new Set(open.flatMap(allOf))));
            all.forEach((a, i) => {
                for (const b of all.slice(i + 1)) {
                    const over = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
                    expect(over, `${a.key} over ${b.key}, seed ${seed}`).toBe(false);
                }
            });
        }
    });

    it('moves a box just clear of the one that grew', () => {
        const at = place(new MapLayout(), many(), new Set(allOf('d0')));
        const [a, b] = [at.get(pkgKey('d0'))!, at.get(pkgKey('d1'))!];
        expect(b.y).toBe(a.y + a.h + GAP);
        expect(b.x).toBe(a.x);
    });

    it('keeps what is in a box inside it, and each theorem below what it uses', () => {
        const open = new Set(allOf('k3'));
        const all = shown(many(), open);
        const at = new MapLayout().place(all, open);
        const inside = [...at.values()].filter((p) => p.up);
        expect(inside).toHaveLength(3 + 40);
        for (const p of inside) {
            const up = at.get(p.up!)!;
            expect(p.x).toBeGreaterThanOrEqual(up.x);
            expect(p.y).toBeGreaterThanOrEqual(up.y);
            expect(p.x + p.w).toBeLessThanOrEqual(up.x + up.w);
            expect(p.y + p.h).toBeLessThanOrEqual(up.y + up.h);
        }
        const arrows = arrowsOf(at);
        expect(arrows.length).toBeGreaterThan(20);
        for (const l of arrows) expect(at.get(l.from)!.y).toBeGreaterThan(at.get(l.to)!.y);
    });

    it('lays out a chain of 5,000 theorems, without a box 5,000 lines tall', () => {
        const long = box('d', 0, [5000]);
        const theorems = long.modules[0]!.theorems;
        long.open = long.modules[0]!.open = true;
        theorems.forEach((t, i) => (t.uses = i ? [theorems[i - 1]!.key] : []));
        theorems.reverse();
        const at = new MapLayout().place([long], new Set([long.key]));
        expect(at.size).toBe(5002);
        expect(at.get(long.key)!.h).toBeLessThan(10000);
    });

    it('keeps a package no draft uses where it is when others come and go', () => {
        const layout = new MapLayout();
        const ten = Array.from({ length: 10 }, (_, i) => box(`k${i}`, null, [1]));
        const before = place(layout, ten);
        const after = place(layout, [box('k99', null, [1]), ...ten.slice(3)]);
        for (const p of after.values()) {
            const was = before.get(p.key);
            if (was) expect([p.x, p.y]).toEqual([was.x, was.y]);
            else expect(parseKey(p.key)).toEqual({ k: 'p', pkg: 'k99' });
        }
    });

    it('joins arrows at a box while it is closed, and at what is in it once it is open', () => {
        const arrows = (...open: Key[]) => {
            const [d, k] = [box('d', 0, [2, 0]), box('k', 1, [1])];
            d.deps = [k.key];
            d.modules[0]!.imports = d.modules[1]!.imports = [modKey('k', 'M0')];
            d.modules[0]!.theorems[0]!.uses = [thmKey('k', 'M0.t0')];
            d.modules[0]!.theorems[1]!.uses = [];
            const at = place(new MapLayout(), [d, k], new Set(open));
            return arrowsOf(at).map((a) => `${a.from} ${a.to}`);
        };
        const [d, k, dm, km] = [pkgKey('d'), pkgKey('k'), modKey('d', 'M0'), modKey('k', 'M0')];
        expect(arrows()).toEqual(['p:d p:k']);
        expect(arrows(d)).toEqual(['m:d::M0 p:k', 'm:d::M1 p:k']);
        expect(arrows(k)).toEqual(['p:d m:k::M0']);
        expect(arrows(d, k)).toEqual(['m:d::M0 m:k::M0', 'm:d::M1 m:k::M0']);
        // The theorem's stands for its module's import.
        expect(arrows(d, dm, k)).toEqual(['t:d::M0.t0 m:k::M0', 'm:d::M1 m:k::M0']);
        expect(arrows(d, dm, k, km)).toEqual(['t:d::M0.t0 t:k::M0.t0', 'm:d::M1 m:k::M0']);
    });
});
