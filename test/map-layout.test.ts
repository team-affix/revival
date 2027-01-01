import { describe, expect, it } from 'vitest';
import { arrowsOf, bendClear, MapLayout, onCurve, type Place } from '../src/map/layout';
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
    here: { k: 'ok' },
    unavailable: [],
    modules: counts.map((count, m) => ({
        key: modKey(pkg, `M${m}`),
        name: `M${m}`,
        count,
        names: [],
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
const spots = (at: Map<Key, Place>) => [...at.values()].map((p) => [p.key, p.x, p.y, p.r, p.room]);
const boxes = (at: Map<Key, Place>) => [...at.values()].filter((p) => !p.module);

/** Where something's four sides are, its name's too. */
const sides = ({ x, y, room }: Place) => [x + room.x0, y + room.y0, x + room.x1, y + room.y1] as const;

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

    it('has a module in the module it is under, and closes back to how it was', () => {
        const nested = () => {
            const p = box('e', 0, [6, 4, 3, 2]);
            // M0 holds M0.Core, which holds M0.Core.Deep. M3 is beside them.
            for (const [i, name] of [
                [1, 'M0.Core'],
                [2, 'M0.Core.Deep'],
            ] as const) {
                const m = p.modules[i]!;
                m.key = modKey('e', name);
                m.name = name;
                m.parent = p.modules[i - 1]!.key;
                for (const t of m.theorems) {
                    t.key = thmKey('e', `${name}.${t.name}`);
                    t.uses = [];
                }
                m.imports = [p.modules[3]!.key];
            }
            return p;
        };
        const [top, core, deep, beside] = nested().modules.map((m) => m.key) as [Key, Key, Key, Key];
        const layout = new MapLayout();
        const e = pkgKey('e');
        const shut = place(layout, [nested()], new Set([e, top]));
        expect(shut.get(core)).toMatchObject({ up: top, open: false });
        expect(shut.has(deep)).toBe(false);
        // What is in a closed module has its arrows from that.
        expect(arrowsOf(shut).map((l) => [l.from, l.to])).toContainEqual([core, beside]);
        const open = place(layout, [nested()], new Set([e, top, core, deep, beside]));
        for (const p of open.values()) {
            if (!p.up) continue;
            const up = open.get(p.up)!;
            expect(Math.hypot(p.x - up.x, p.y - up.y) + p.r, `${p.key} in ${p.up}`).toBeLessThanOrEqual(up.r);
            for (const q of open.values())
                if (q.up === p.up && q !== p)
                    expect(Math.hypot(p.x - q.x, p.y - q.y), `${p.key}, ${q.key}`).toBeGreaterThan(p.r + q.r);
        }
        expect(open.get(deep)).toMatchObject({ up: core, open: true });
        expect([...open.values()].filter((p) => p.up === deep)).toHaveLength(3);
        expect(spots(place(layout, [nested()], new Set([e, top])))).toEqual(spots(shut));
    });

    it('closes a package that is not here any more, where it was, with its arrows', () => {
        const all = (here: PackageBox['here']) => {
            const [a, b] = [box('a', 0, [2]), box('b', null, [3, 2])];
            return [
                { ...a, deps: [b.key] },
                { ...b, here, modules: here.k === 'ok' ? b.modules : [] },
            ];
        };
        const layout = new MapLayout();
        const open = new Set(allOf('b'));
        const was = place(layout, all({ k: 'ok' }), open).get(pkgKey('b'))!;
        const gone = place(layout, all({ k: 'unavailable', reason: 'could not be located' }), open);
        expect(gone.get(pkgKey('b'))).toMatchObject({ open: false, x: was.x, y: was.y });
        expect(arrowsOf(gone).map((l) => [l.from, l.to])).toEqual([[pkgKey('a'), pkgKey('b')]]);
    });

    it('takes no arrow through something open that it has nothing to do with', () => {
        const all = [box('a', 0, [3]), box('o', 0, [12, 4]), box('b', null, [2])];
        all[0]!.deps = [all[2]!.key];
        const layout = new MapLayout([
            [pkgKey('a'), { x: -160, y: 0 }],
            [pkgKey('o'), { x: 0, y: 0 }],
            [pkgKey('b'), { x: 160, y: 0 }],
        ]);
        const at = place(layout, all, new Set(allOf('o')));
        const arrows = arrowsOf(at);
        bendClear(arrows, at);
        const [a, o, b] = ['a', 'o', 'b'].map((id) => at.get(pkgKey(id))!) as [Place, Place, Place];
        const { bend } = arrows.find((l) => l.from === a.key)!;
        for (let t = 0; t <= 1; t += 0.01) {
            const { x, y } = onCurve(a, b, bend, t);
            expect(Math.hypot(x - o.x, y - o.y)).toBeGreaterThan(o.r);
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
                    const [p, q] = [sides(a), sides(b)];
                    const over = p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
                    expect(over, `${a.key} over ${b.key}, seed ${seed}`).toBe(false);
                }
            });
        }
    });

    it('puts packages near those they are linked to, and none in rows', () => {
        const all = many();
        for (const [i, p] of all.entries()) if (i < 20) p.deps = [all[20 + i]!.key];
        const at = place(new MapLayout(), all);
        const far = (a: PackageBox, b: PackageBox) => {
            const [p, q] = [at.get(a.key)!, at.get(b.key)!];
            return Math.hypot(p.x - q.x, p.y - q.y);
        };
        const mean = (ns: number[]) => ns.reduce((a, b) => a + b, 0) / ns.length;
        const linked = all.slice(0, 20).map((p, i) => far(p, all[20 + i]!));
        const not = all.slice(0, 20).map((p, i) => far(p, all[20 + ((i + 7) % 20)]!));
        expect(mean(linked)).toBeLessThan(mean(not) / 2);
        expect(new Set([...at.values()].map((p) => Math.round(p.y))).size).toBeGreaterThan(40);
    });

    it('remembers where packages were, and moves what is dragged, with what it is linked to', () => {
        const all = many();
        all[0]!.deps = [all[9]!.key];
        const layout = new MapLayout();
        const before = place(layout, all);
        const [a, b] = [before.get(all[0]!.key)!, before.get(all[9]!.key)!];
        const now = layout.drag(a.key, { x: a.x - 900, y: a.y }, boxes(before), arrowsOf(before));
        layout.drop(a.key, before, now);
        const after = place(new MapLayout(layout.base), all);
        expect(after.get(a.key)!.x).toBe(a.x - 900);
        expect(spots(after)).toEqual(spots(place(layout, all)));
        expect(after.get(b.key)!.x).toBeLessThan(b.x - 200);
    });

    it('has a package that comes back give way to one that took its place', () => {
        const layout = new MapLayout([
            [pkgKey('a'), { x: 0, y: 0 }],
            [pkgKey('b'), { x: 20, y: 10 }],
        ]);
        const before = place(layout, [box('a', 0, [1])]);
        const after = place(layout, [box('a', 0, [1]), box('b', null, [1])]);
        const [a, b] = [after.get(pkgKey('a'))!, after.get(pkgKey('b'))!];
        expect([a.x, a.y]).toEqual([before.get(a.key)!.x, before.get(a.key)!.y]);
        const [p, q] = [sides(a), sides(b)];
        expect(p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3]).toBe(false);
    });

    it('keeps what is in a package or a module inside its outline', () => {
        const open = new Set(allOf('k3'));
        const all = shown(many(), open);
        const at = new MapLayout().place(all, open);
        const inside = [...at.values()].filter((p) => p.up);
        expect(inside).toHaveLength(3 + 40);
        for (const p of inside) {
            const [p0, up] = [sides(p), sides(at.get(p.up!)!)];
            expect(p0[0]).toBeGreaterThanOrEqual(up[0]);
            expect(p0[1]).toBeGreaterThanOrEqual(up[1]);
            expect(p0[2]).toBeLessThanOrEqual(up[2]);
            expect(p0[3]).toBeLessThanOrEqual(up[3]);
        }
        expect(arrowsOf(at).length).toBeGreaterThan(20);
    });

    it('lays out a chain of 5,000 theorems, without a box 5,000 lines tall', () => {
        const long = box('d', 0, [5000]);
        const theorems = long.modules[0]!.theorems;
        long.open = long.modules[0]!.open = true;
        theorems.forEach((t, i) => (t.uses = i ? [theorems[i - 1]!.key] : []));
        theorems.reverse();
        const at = new MapLayout().place([long], new Set([long.key]));
        expect(at.size).toBe(5002);
        const [, top, , low] = sides(at.get(long.key)!);
        expect(low - top).toBeLessThan(10000);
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
