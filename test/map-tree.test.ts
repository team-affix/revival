import { describe, expect, it } from 'vitest';
import { treeHtml, type TreePackage, type TreeView } from '../src/map/tree';
import { type Key, modKey, pkgKey } from '../src/map/types';
import { compareModule, type HolderFacts } from '../src/packages/groups';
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

describe('the tree', () => {
    /** A package holding these modules: each with its axioms, and what it is under. */
    const pkg = (id: string, modules: Record<string, [string[], parent?: string]>, more: Partial<TreePackage> = {}) => {
        const boxes = Object.entries(modules).map(([name, [names, parent]]) => ({
            key: modKey(id, name),
            name,
            count: names.length,
            names: names.map((n) => ({ name: n, axiom: true })),
            ...(parent ? { parent: modKey(id, parent) } : {}),
        }));
        const box = {
            key: pkgKey(id),
            title: `…${id}`,
            color: 'red',
            draft: false,
            current: false,
            here: { k: 'ok' } as const,
            count: 1,
        };
        return { ...box, modules: boxes, ...more };
    };
    const packages = [
        pkg('mine', { Trolley: [['lever']] }, { title: 'mine', draft: true, current: true }),
        pkg('aaa', { Ethics: [['good']], 'Ethics.Core': [['wrong', 'right'], 'Ethics'] }),
        pkg('bbb', { 'Ethics.Core': [['wrong']], Logic: [[]] }, { trouble: 'Missing dependency <b>' }),
    ];
    const tree = (typed = '', more: Partial<TreeView> = {}) =>
        treeHtml({ packages, picked: new Set(), state: { open: new Set(), filter: filter(typed) }, ...more });
    const filter = (text: string, ...expanded: Key[]) => ({
        text,
        rows: new Map(expanded.map((k) => [k, true])),
        collapsed: false,
    });
    /** Each row: how deep, and its key. */
    const rows = (html: string) =>
        [...html.matchAll(/aria-level="(\d)".*?data-box="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`);
    const open = (...keys: string[]) => ({ state: { open: new Set(keys as Key[]), filter: filter('') } });

    it('has every draft and every package, collapsed until they are open', () => {
        expect(rows(tree())).toEqual(['1 p:mine', '1 p:aaa', '1 p:bbb']);
        expect(rows(tree('', open('p:mine')))).toEqual(['1 p:mine', '2 m:mine::Trolley', '1 p:aaa', '1 p:bbb']);
        expect(tree()).toContain('title="Missing dependency &lt;b&gt;"');
    });
    it('has modules under a package, modules and theorems under a module', () => {
        const html = tree('', open('p:aaa', 'm:aaa::Ethics', 'm:aaa::Ethics.Core', 'p:bbb'));
        expect(rows(html).slice(1)).toEqual([
            '1 p:aaa',
            '2 m:aaa::Ethics',
            '3 m:aaa::Ethics.Core',
            '4 t:aaa::Ethics.Core.wrong',
            '4 t:aaa::Ethics.Core.right',
            '3 t:aaa::Ethics.good',
            '1 p:bbb',
            '2 m:bbb::Ethics.Core',
            '2 m:bbb::Logic',
        ]);
        expect(html).toMatch(/Ethics<\/span><small class="ml-count">3</); // with those of Ethics.Core
        // Under Ethics it is Core; where there is no Ethics, it is Ethics.Core.
        expect([...html.matchAll(/is-mod.*?ml-name">([^<]*)</g)].map((m) => m[1])).toEqual([
            'Ethics',
            'Core',
            'Ethics.Core',
            'Logic',
        ]);
    });
    it('filters by theorem, module and CID, whatever is open, expanding to what matches', () => {
        const wrong = ['1 p:bbb', '2 m:bbb::Ethics.Core', '3 t:bbb::Ethics.Core.wrong'];
        expect(rows(tree('wrong'))).toEqual([
            '1 p:aaa',
            '2 m:aaa::Ethics',
            '3 m:aaa::Ethics.Core',
            '4 t:aaa::Ethics.Core.wrong',
            ...wrong,
        ]);
        expect(rows(tree('…bbb ethics.core.wrong'))).toEqual(wrong);
        expect(rows(tree('logic'))).toEqual(['1 p:bbb', '2 m:bbb::Logic']);
        expect(rows(tree('bbb'))).toEqual(['1 p:bbb']);
        // What matches by itself can be expanded, to all that is in it.
        expect(rows(tree('', { state: { open: new Set(), filter: filter('bbb', 'p:bbb') } }))).toEqual([
            '1 p:bbb',
            '2 m:bbb::Ethics.Core',
            '2 m:bbb::Logic',
        ]);
        expect(plain(tree('zzz'))).toContain('is called “zzz”');
    });
    it('says what is not pinned, and what is not here and why', () => {
        const html = tree('', {
            packages: [
                pkg('aaa', { Logic: [[]] }, { pinned: false }),
                pkg('bbb', {}, { here: { k: 'unavailable', reason: 'could not be located' } }),
                pkg('ccc', {}, { here: { k: 'fetching' } }),
            ],
        });
        expect(html.match(/aria-label="Not pinned"/g)).toHaveLength(1);
        expect(plain(html)).toContain('…bbb Unavailable: could not be located');
        expect(plain(html)).toContain('…ccc Fetching');
        expect(html.match(/data-fold/g)).toHaveLength(1); // nothing to expand in what is not here
    });
});
