import { describe, expect, it } from 'vitest';
import { type ListBox, type MapList, rowsHtml } from '../src/map/list';
import { compareModule, groupModules, type HolderFacts } from '../src/packages/groups';
import { namesNow } from '../src/packages/names';
import { differsHtml } from '../src/packages/picker';
import { plain } from '../src/ui/html';

const core = (id: string, theorems: string[] | undefined, from: string[] = []): HolderFacts => ({
    id,
    theorems: theorems?.map((t) => {
        const [name, prop = 'p'] = t.split(': ');
        return { name: name!, prop };
    }),
    from,
});

describe('modules across packages', () => {
    it('puts every package holding a module under its name, drafts and what they use first', () => {
        const boxes = [
            { id: 'z', modules: ['Ethics.Core', 'Zoo'] },
            { id: 'a', modules: ['Ethics.Core', 'Ethics.Kant'] },
            { id: 'mine', modules: ['Trolley'], draft: true },
            { id: 'other', modules: ['Ethics.Core', 'Clash'], draft: true },
        ];
        const first = ['mine', 'other', 'z'];
        const shape = (b: typeof boxes) => groupModules(b, first).map((m) => `${m.name}: ${m.holders.join(' ')}`);
        expect(shape(boxes)).toEqual([
            'Trolley: mine',
            'Clash: other',
            'Ethics.Core: other z a',
            'Ethics.Kant: a',
            'Zoo: z',
        ]);
        expect(shape([...boxes].reverse())).toEqual(shape(boxes));
    });

    it('compares each with the one the drafts use, and only what can be read', () => {
        const all = compareModule(
            'Ethics.Core',
            [core('few', []), core('gone', undefined), core('used', ['a', 'b']), core('more', ['a: q', 'b', 'c'])],
            ['mine', 'gone', 'used'],
        );
        expect(all.map((h) => [h.id, h.differs && plain(differsHtml(h.differs, (id) => id))])).toEqual([
            ['used', undefined],
            ['few', 'lacks a and b, unlike used'],
            ['more', 'adds c to used; states a differently'],
            ['gone', ''],
        ]);
    });

    it('starts from the one with the fewest theorems when no draft uses any', () => {
        expect(compareModule('M', [core('b', ['x', 'y']), core('c', ['x']), core('a', ['x'])])[0]!.id).toBe('a');
    });

    it('tells apart the same theorems when what they import from differs', () => {
        const [, same, other] = compareModule('M', [
            core('a', ['x'], ['k']),
            core('b', ['x'], ['k']),
            core('c', ['x'], ['l']),
        ]);
        expect([same!.sameAs, other!.sameAs]).toEqual([['a'], []]);
        expect(other!.differs).toMatchObject({ uses: ['l'], spares: ['k'] });
    });
});

it('calls a package by its nickname, and a draft by its own name', () => {
    const session = {
        titleOf: (id: string) => (id === 'mine' ? id : `…${id}`),
        isLocal: (id: string) => id === 'mine',
    };
    const named = namesNow(
        session,
        new Map([
            ['a', 'core, corrected'],
            ['mine', 'not this'],
        ]),
    );
    expect(named('a')).toEqual({ name: 'core, corrected', nickname: 'core, corrected', title: '…a' });
    expect(named('b')).toEqual({ name: '…b', title: '…b' });
    expect(named('mine').name).toBe('mine');
});

describe('the left column', () => {
    const box = (id: string, modules: string[], more: Partial<ListBox> = {}): ListBox => ({
        id,
        title: `…${id}`,
        color: 'red',
        modules,
        ...more,
    });
    const boxes = [
        box('mine', ['Trolley'], { title: 'mine', draft: true, count: 2 }),
        box('aaa', ['Ethics.Core'], { nickname: 'core <b>', kept: true }),
        box('bbb', ['Ethics.Core', 'Logic'], { kept: false, trouble: 'Needs …ccc' }),
    ];
    const list = (more: Partial<MapList> = {}): MapList => ({
        boxes,
        modules: groupModules(boxes, ['mine']),
        current: 'mine',
        open: new Set(),
        allOpen: false,
        canAdd: true,
        ...more,
    });
    /** What each row opens, and what is marked. */
    const rows = (html: string) =>
        [...html.matchAll(/class="ml-go" data-act="([^"]*)"((?: data-[a-z]+="[^"]*")*)( aria-current)?/g)].map(
            (m) => `${m[1]} ${[...m[2]!.matchAll(/="([^"]*)"/g)].map((x) => x[1]).join(' ')}${m[3] ? ' *' : ''}`,
        );

    it('has drafts, modules by name, and packages folded away', () => {
        const html = rowsHtml(list());
        expect(rows(html)).toEqual([
            'map-draft mine',
            'map-module mine Trolley',
            'map-same Ethics.Core',
            'map-module bbb Logic',
        ]);
        expect(plain(html)).toContain('in 2 packages');
        expect(plain(html)).toContain('All packages 2 ▸');
    });
    it('shows the packages under an unfolded module, and every package, as they are called', () => {
        const html = rowsHtml(list({ open: new Set(['Ethics.Core']), allOpen: true }));
        expect(rows(html)).toEqual(
            expect.arrayContaining([
                'map-module aaa Ethics.Core',
                'map-module bbb Ethics.Core',
                'map-package aaa',
                'map-package bbb',
            ]),
        );
        expect(html).toContain('core &lt;b&gt;');
        expect(html).not.toContain('<b>');
        expect(plain(html)).toContain('Ethics.Core, Logic · not kept');
        expect(html).toContain('title="Needs …ccc"');
    });
    it('marks one row: the package chosen under a module, or the module while it is folded', () => {
        const chosen = { k: 'module', name: 'Ethics.Core', id: 'bbb' } as const;
        const marked = (v: MapList) => rows(rowsHtml(v)).filter((r) => r.endsWith('*'));
        expect(marked(list({ chosen, open: new Set(['Ethics.Core']) }))).toEqual(['map-module bbb Ethics.Core *']);
        expect(marked(list({ chosen }))).toEqual(['map-same Ethics.Core *']);
        expect(marked(list({ chosen: { k: 'module', name: 'Ethics.Core' }, open: new Set(['Ethics.Core']) }))).toEqual([
            'map-same Ethics.Core *',
        ]);
    });
    it('filters by module, nickname and CID, unfolding what matches', () => {
        expect(rows(rowsHtml(list(), 'logic'))).toEqual(['map-module bbb Logic', 'map-package bbb']);
        expect(rows(rowsHtml(list(), '…aaa'))).toEqual([
            'map-same Ethics.Core',
            'map-module aaa Ethics.Core',
            'map-package aaa',
        ]);
        expect(rows(rowsHtml(list(), 'corrected core'))).toEqual([]);
        expect(plain(rowsHtml(list(), 'zzz'))).toContain('matches “zzz”');
    });
});
