// What the map is told: the session and the packages as the app makes them, with a host in memory.
import { describe, expect, it } from 'vitest';
import { createMapData } from '../src/map/data';
import { type Key, type MapState, modKey, parseKey, type Picked, pkgKey, thmKey } from '../src/map/types';
import type { Files, Host, Package } from '../src/model/packages';
import { createPackagesData } from '../src/packages/data';
import { createSession } from '../src/session/session';
import type { Nav } from '../src/shell/page';
import type { UiState } from '../src/shell/state';

const cid = (c: string) => `bafybei${c.repeat(52)}`;
const [CORE, KANT, ALONE, LACKS] = [cid('a'), cid('b'), cid('c'), cid('d')] as const;
const packages: Package[] = [
    { cid: CORE, deps: [], files: { 'Core.ul': 'x : a;\ny = x;\nz : b;\n' } },
    { cid: KANT, deps: [CORE], files: { 'Kant.ul': 'import Core;\nk = Core.y;\n' } },
    { cid: ALONE, deps: [], files: { 'Core.ul': '# Mine.\nx : false;\n', 'Ethics/More.ul': '' } },
    { cid: LACKS, deps: [cid('e')], files: { 'Lost.ul': 'import Gone;\nl = Gone.g;\n' } },
];
const mine: Files = { 'Mine.ul': 'import Kant;\nm = Kant.k;\nn : c;\n' };

function app(drafts: Record<string, Files>, first: Partial<MapState> = {}) {
    const host = {} as Host;
    const session = createSession(host, () => undefined);
    session.addPackages(packages);
    for (const [name, files] of Object.entries(drafts))
        session.work(session.takeIn({ folder: { name, path: `/${name}`, deps: [KANT], files }, packages: [] }));
    if (drafts.mine) session.work('mine');
    const state = {
        tab: 'map' as const,
        open: new Set<Key>(),
        picked: null as Picked | null,
        also: [],
        filter: { text: '', rows: new Map(), collapsed: false },
    };
    Object.assign(state, first);
    const data = createMapData(session, createPackagesData(host, session, {} as UiState, {} as Nav), state);
    return { session, state, data };
}
const one = (key: Key): Picked => ({ k: 'one', key });

describe('keys', () => {
    it('name a package, a module in it, or a theorem in that', () => {
        expect(parseKey(pkgKey(CORE))).toEqual({ k: 'p', pkg: CORE });
        expect(parseKey(modKey('mine', 'Ethics.Core'))).toEqual({ k: 'm', pkg: 'mine', name: 'Ethics.Core' });
        expect(parseKey(thmKey('mine', 'Ethics.Core.x'))).toEqual({ k: 't', pkg: 'mine', name: 'Ethics.Core.x' });
    });
});

describe('what is on the map', () => {
    it('is every draft and package: the drafts and what they use in columns, and then the rest', () => {
        const { data } = app({ mine });
        expect(data.packages().map((p) => [p.pkg, p.depth])).toEqual([
            ['mine', 0],
            [KANT, 1],
            [CORE, 2],
            [ALONE, null],
            [LACKS, null],
        ]);
    });
    it('is what a draft depends on that is not here too, with an arrow to it and nothing in it', () => {
        const { data, session } = app({ mine });
        const folder = { name: 'other', path: '/other', deps: [LACKS, cid('f')], files: {} };
        session.work(session.takeIn({ folder, packages: [] }));
        session.node = { api: '', error: 'refused', packages: [] };
        data.stale();
        const box = (pkg: string) => data.packages().find((p) => p.pkg === pkg);
        expect(box('other')!.deps).toEqual([pkgKey(LACKS), pkgKey(cid('f'))]);
        expect(box('other')!.unavailable).toEqual([pkgKey(cid('f')), pkgKey(cid('e'))]);
        expect(box(cid('f'))).toMatchObject({
            depth: 1,
            here: { k: 'unavailable', reason: 'no IPFS node answers' },
            modules: [],
        });
        expect(box(cid('e'))).toBeUndefined(); // only LACKS, which isn't pinned, depends on it
        expect(box(LACKS)).toMatchObject({ here: { k: 'ok' }, deps: [], unavailable: [pkgKey(cid('e'))] });
    });
});

describe('boxes', () => {
    it('say how much is in them and what they import without loading anything', () => {
        const { data, session } = app({});
        const [core, kant, alone] = data.packages();
        expect([core!.count, kant!.count, alone!.count]).toEqual([3, 1, 1]);
        expect(kant!.deps).toEqual([pkgKey(CORE)]);
        expect(kant!.modules[0]).toMatchObject({ imports: [modKey(CORE, 'Core')], count: 1, theorems: [] });
        expect(alone!.modules.map((m) => [m.name, m.count])).toEqual([
            ['Core', 1],
            ['Ethics.More', 0],
        ]);
        expect([...session.browse.keys()]).toEqual([LACKS]); // only to say what it needs
    });
    it('hold their theorems once they are open, each with what its proof uses', () => {
        const key = modKey(KANT, 'Kant');
        const { data, state } = app({ mine }, { open: new Set([key]) });
        const box = () => data.packages().find((p) => p.pkg === KANT)!.modules[0]!;
        expect(box()).toMatchObject({ open: true, theorems: [] }); // its package is closed
        state.open = new Set([key, pkgKey(KANT)]);
        data.stale();
        expect(box().theorems).toEqual([
            {
                key: thmKey(KANT, 'Kant.k'),
                name: 'k',
                axiom: false,
                contra: false,
                prop: 'a',
                desc: '',
                rests: 1,
                uses: [thmKey(CORE, 'Core.y')],
            },
        ]);
    });
    it('of modules say which they are nested in, what is written in them, and show theorems only in open ones', () => {
        const files: Files = { 'Ethics.ul': 'top : a;\n', 'Ethics/A/Core.ul': 'x : a;\ny = x;\n', 'Lone/Deep.ul': '' };
        const core = modKey('mine', 'Ethics.A.Core');
        const ethics = modKey('mine', 'Ethics');
        const { data, state } = app({ mine: files }, { open: new Set([pkgKey('mine'), core]) });
        const modules = () => data.packages()[0]!.modules;
        expect(modules().map((m) => [m.name, m.parent, m.count])).toEqual([
            ['Ethics', undefined, 1],
            ['Ethics.A.Core', ethics, 2],
            ['Lone.Deep', undefined, 0],
        ]);
        expect(modules()[1]!.names).toEqual([
            { name: 'x', axiom: true },
            { name: 'y', axiom: false },
        ]);
        expect(modules()[1]!.theorems).toEqual([]); // Ethics, which it is in, is closed
        state.open = new Set([pkgKey('mine'), ethics, core]);
        data.stale();
        expect(modules()[1]!.theorems.map((t) => t.name)).toEqual(['x', 'y']);
        state.picked = one(thmKey('mine', 'Ethics.A.Core.x'));
        data.stale();
        expect(data.lit()).toContain(ethics);
        expect(data.lit()).not.toContain(thmKey('mine', 'Ethics.top'));
    });
    it('say what a package needs that is not here, and what is wrong with a draft', () => {
        const { data } = app({ mine: { 'Bad.ul': 'x : ;\n' } });
        const at = (pkg: string) => data.packages().find((p) => p.pkg === pkg)!;
        expect(at(LACKS).read).toMatchObject({ k: 'missing', needs: [cid('e')] });
        expect(at(ALONE).read).toEqual({ k: 'ok' });
        expect(at('mine').problem).toBeTruthy();
        expect(at('mine').modules).toMatchObject([{ name: 'Bad', count: 1 }]);
    });
});

describe('modules, in every package', () => {
    it('are each there once, those of the draft worked in first', () => {
        const { data } = app({ other: { 'Core.ul': '' }, mine });
        expect(data.modules().map((m) => [m.name, m.holders.map((h) => h.pkg)])).toEqual([
            ['Mine', ['mine']],
            ['Core', ['other', CORE, ALONE]],
            ['Ethics.More', [ALONE]],
            ['Kant', [KANT]],
            ['Lost', [LACKS]],
        ]);
    });
});

describe('what stays lit', () => {
    const open = new Set([pkgKey('mine'), pkgKey(KANT), pkgKey(CORE), modKey('mine', 'Mine'), modKey(CORE, 'Core')]);
    const lit = (picked: Picked | null) => {
        const l = app({ mine }, { open, picked }).data.lit();
        return l && [...l].sort();
    };
    it('is everything while nothing is picked', () => expect(lit(null)).toBeNull());
    it('is, for a theorem, all it rests on and all that uses it, and their boxes', () => {
        const all = [
            ...[pkgKey('mine'), modKey('mine', 'Mine'), thmKey('mine', 'Mine.m')],
            ...[pkgKey(KANT), modKey(KANT, 'Kant'), thmKey(KANT, 'Kant.k')],
            ...[pkgKey(CORE), modKey(CORE, 'Core'), thmKey(CORE, 'Core.y')],
        ];
        expect(lit(one(thmKey(CORE, 'Core.y')))).toEqual([...all, thmKey(CORE, 'Core.x')].sort());
        expect(lit(one(thmKey(CORE, 'Core.z')))).toEqual(
            [pkgKey(CORE), modKey(CORE, 'Core'), thmKey(CORE, 'Core.z')].sort(),
        );
    });
    it('is, for a module, what it imports and what imports it, with what is in them', () => {
        const l = lit(one(modKey(KANT, 'Kant')))!;
        expect(l).toContain(thmKey('mine', 'Mine.n'));
        expect(l).toContain(thmKey(CORE, 'Core.z'));
        expect(lit(one(modKey('mine', 'Mine')))).not.toContain(modKey(CORE, 'Core'));
    });
    it('is, for one module everywhere, that module in each package that has it', () => {
        const l = lit({ k: 'everywhere', module: 'Core' })!;
        expect(l).toContain(modKey(CORE, 'Core'));
        expect(l).toContain(modKey(ALONE, 'Core'));
        expect(l).not.toContain(modKey(ALONE, 'Ethics.More'));
        expect(l).not.toContain(pkgKey('mine'));
    });
});
