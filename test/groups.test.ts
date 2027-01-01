import { describe, expect, it } from 'vitest';
import { groupPackages, titleOfModules, type PackageFacts } from '../src/packages/groups';

/** A package holding `modules`, with theorems given as "name" or "name: proposition" in the first of them. */
const pkg = (cid: string, modules: string[], theorems: string[], more: Partial<PackageFacts> = {}): PackageFacts => ({
    cid,
    modules,
    theorems: theorems.map((t) => {
        const [name, prop = 'p'] = t.split(': ');
        return { module: modules[0]!, name: name!, prop };
    }),
    deps: [],
    ...more,
});
const core = (cid: string, theorems: string[], more: Partial<PackageFacts> = {}) =>
    pkg(cid, ['Ethics.Core'], theorems, more);
/** Each package of the first group: its CID, and how it differs from the first, leaving out what is empty. */
const told = (ps: PackageFacts[]) =>
    groupPackages(ps)[0]!.packages.map((p) => [
        p.cid,
        p.differs && Object.fromEntries(Object.entries(p.differs).filter(([, v]) => v.length)),
    ]);

describe('packages in groups', () => {
    it('puts those holding the same modules together, whatever order they were found in', () => {
        const ps = [
            pkg('d', ['Logic'], ['x']),
            core('c', ['a', 'b']),
            core('b', ['a']),
            pkg('e', ['Ethics.Kant', 'Ethics.Core'], ['k']),
            core('a', ['a', 'c']),
        ];
        const shape = (list: PackageFacts[]) =>
            groupPackages(list).map((g) => [g.title, g.packages.map((p) => p.cid).join('')]);
        expect(shape(ps)).toEqual([
            ['Ethics.Core', 'bac'],
            ['Ethics.Core, Ethics.Kant', 'e'],
            ['Logic', 'd'],
        ]);
        expect(groupPackages([...ps].reverse())).toEqual(groupPackages(ps));
    });

    it('holds a package once, however often it is given', () => {
        expect(told([core('a', ['x']), core('a', ['x'])])).toEqual([['a', undefined]]);
    });

    it('takes its title from the modules', () => {
        expect(titleOfModules([])).toBe('No modules');
        expect(titleOfModules(['A', 'B', 'C'])).toBe('A, B, C');
        expect(titleOfModules(['A', 'B', 'C', 'D'])).toBe('A, B + 2 more');
    });

    it('gives the short CID, and passes on whether it is pinned and its nickname', () => {
        const p = groupPackages([core('bafybeia3sqfhji', [], { pinned: false, nickname: 'mine' })])[0]!.packages[0]!;
        expect([p.short, p.pinned, p.nickname]).toEqual(['…a3sqfhji', false, 'mine']);
        expect(groupPackages([core('a', [])])[0]!.packages[0]!.pinned).toBeUndefined();
    });
});

describe('what differs in a group', () => {
    it('compares each to the first, which has the fewest theorems', () => {
        expect(
            told([
                core('b', ['wrong_excludes_permitted', 'permitted_is_not_wrong']),
                core('a', ['wrong_excludes_permitted']),
                core('c', ['good_permitted', 'also_good']),
            ]),
        ).toEqual([
            ['a', undefined],
            ['b', { from: 'a', adds: ['permitted_is_not_wrong'] }],
            ['c', { from: 'a', adds: ['also_good', 'good_permitted'], lacks: ['wrong_excludes_permitted'] }],
        ]);
    });

    it('says when the same name says something else', () => {
        expect(told([core('a', ['x: p']), core('b', ['x: q'])])[1]).toEqual([
            'b',
            { from: 'a', restates: [{ name: 'x', prop: 'q' }] },
        ]);
    });

    it('gives the module of a theorem only when two modules have one of that name', () => {
        const two = (cid: string, theorems: [string, string][]): PackageFacts => ({
            cid,
            modules: ['A', 'B'],
            theorems: theorems.map(([module, name]) => ({ module, name, prop: 'p' })),
            deps: [],
        });
        const ps = [
            two('a', [['A', 'x']]),
            two('b', [
                ['A', 'x'],
                ['B', 'x'],
                ['B', 'y'],
            ]),
        ];
        expect(told(ps)[1]).toEqual(['b', { from: 'a', adds: ['B.x', 'y'] }]);
    });

    it('tells a package from the same one rebased, by what each depends on', () => {
        expect(
            told([core('a', ['x'], { deps: ['bafyold00000'] }), core('b', ['x'], { deps: ['bafynew00000'] })]),
        ).toEqual([
            ['a', undefined],
            ['b', { from: 'a', uses: ['bafynew00000'], spares: ['bafyold00000'] }],
        ]);
    });

    it('says so when theorems and dependencies are the same', () => {
        const [a, b, c] = groupPackages([core('a', ['x']), core('b', ['x']), core('c', ['x', 'y'])])[0]!.packages;
        expect([a!.sameAs, b!.sameAs, c!.sameAs]).toEqual([['b'], ['a'], []]);
    });

    it('puts a package whose theorems cannot be read last, and says nothing of them', () => {
        const unread = core('a', [], { theorems: undefined });
        expect(told([unread, core('b', ['x'])])).toEqual([
            ['b', undefined],
            ['a', { from: 'b' }],
        ]);
        expect(groupPackages([unread, core('b', [])])[0]!.packages.map((p) => p.sameAs)).toEqual([[], []]);
    });
});

describe('who uses a package', () => {
    it('gives the drafts whose trees hold it, and the packages that depend on it', () => {
        const ps = [core('core', []), pkg('kant', ['Kant'], [], { deps: ['core'] })];
        const usedBy = Object.fromEntries(
            groupPackages(ps, [
                { name: 'notes', deps: ['kant'] },
                { name: 'essay', deps: ['core', 'kant'] },
            ]).flatMap((g) => g.packages.map((p) => [p.cid, p.usedBy])),
        );
        expect(usedBy).toEqual({
            core: { drafts: ['essay', 'notes'], packages: ['kant'] },
            kant: { drafts: ['essay', 'notes'], packages: [] },
        });
    });
});
