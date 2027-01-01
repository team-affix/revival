import { describe, expect, it } from 'vitest';
import { treeHtml, type TreePackage, type TreeView } from '../src/map/tree';
import { type Key, modKey, pkgKey } from '../src/map/types';
import { compareModule, type HolderFacts } from '../src/packages/groups';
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
        const box = { key: pkgKey(id), title: `…${id}`, color: 'red', draft: false, current: false, count: 1 };
        return { ...box, modules: boxes, ...more };
    };
    const packages = [
        pkg('mine', { Trolley: [['lever']] }, { title: 'mine', draft: true, current: true }),
        pkg('aaa', { Ethics: [['good']], 'Ethics.Core': [['wrong', 'right'], 'Ethics'] }, { nickname: 'core <b>' }),
        pkg('bbb', { 'Ethics.Core': [['wrong']], Logic: [[]] }, { trouble: 'It needs …ccc' }),
    ];
    const tree = (typed = '', more: Partial<TreeView> = {}) =>
        treeHtml({ packages, folds: new Map(), picked: new Set(), ...more }, typed);
    /** Each row: how deep, and its key. */
    const rows = (html: string) =>
        [...html.matchAll(/aria-level="(\d)".*?data-box="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`);
    const open = (...keys: string[]) => ({ folds: new Map(keys.map((k) => [k as Key, true])) });

    it('has every draft, unfolded, and every package, folded', () => {
        expect(rows(tree())).toEqual(['1 p:mine', '2 m:mine::Trolley', '1 p:aaa', '1 p:bbb']);
        expect(tree()).toContain('core &lt;b&gt;');
        expect(tree()).not.toContain('<b>');
        expect(tree()).toContain('title="It needs …ccc"');
    });
    it('has modules under a package, modules and theorems under a module', () => {
        const html = tree('', open('p:aaa', 'm:aaa::Ethics', 'm:aaa::Ethics.Core', 'p:bbb'));
        expect(rows(html).slice(2)).toEqual([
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
            'Trolley',
            'Ethics',
            'Core',
            'Ethics.Core',
            'Logic',
        ]);
    });
    it('filters by theorem, module, nickname and CID, unfolding to what matches', () => {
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
        expect(rows(tree('core <b>'))).toContain('1 p:aaa');
        expect(rows(tree('bbb'))).toEqual(['1 p:bbb']);
        // What matches by itself can be unfolded, to all that is in it.
        expect(rows(tree('bbb', open('p:bbb')))).toEqual(['1 p:bbb', '2 m:bbb::Ethics.Core', '2 m:bbb::Logic']);
        expect(plain(tree('zzz'))).toContain('is called “zzz”');
    });
});
