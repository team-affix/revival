import { app, atom, lam, whnf } from '@team-affix/unilog/dist/term.js';
import { describe, expect, it } from 'vitest';
import { load, propositionError, type Decl, type Loaded } from '../src/unilog';
import { holding, tree } from './load';

describe('loading a package with Unilog', () => {
    it('checks every draft and package in test/fixtures/', () => {
        for (const root of [
            'my-beliefs',
            'kant-vs-mill',
            ...['Logic.Quantifiers', 'Arithmetic.Order', 'Ethics.Mill'].map(holding),
        ])
            expect(tree(root).problems, root).toEqual([]);
    });

    it('says what each theorem is and what it rests on', () => {
        const L = tree('my-beliefs');
        const d = L.byKey.get('Beliefs.lie_is_wrong')!;
        expect(d.kind).toBe('inference');
        expect(d.prop).toBe('wrong answering_the_murderer');
        expect(d.restsOn.sort()).toEqual(['Ethics.Kant.lying_is_wrong', 'Ethics.MurdererAtTheDoor.lie_to_murderer']);
        expect(L.byKey.get('Ethics.Kant.lying_is_wrong')!.kind).toBe('axiom');
    });

    it('gives each proof step the proposition it proves there', () => {
        const d = tree('my-beliefs').byKey.get('Beliefs.lie_is_wrong')!;
        expect(d.proof).toMatchObject({
            k: 'app',
            prop: 'wrong answering_the_murderer',
            fn: {
                k: 'use',
                key: 'Ethics.Kant.lying_is_wrong',
                prop: 'lies answering_the_murderer => wrong answering_the_murderer',
            },
            arg: { k: 'use', key: 'Ethics.MurdererAtTheDoor.lie_to_murderer' },
        });
    });

    it('keeps the gap a quantifier is handed, for showing', () => {
        const L = tree(holding('Logic.Quantifiers'));
        const d = L.byKey.get('Logic.Quantifiers.nobody_is_perfect')!;
        expect(d.prop).toBe('none perfect');
        expect(d.view).toBe('none \\X. perfect X');
        expect(L.byKey.get('Logic.Quantifiers.everyone_loves_someone')!.view).toBe('\\X. exists \\Y. loves X Y');
    });

    it('reports a module that does not check', () => {
        const L = tree('my-beliefs', { 'Bad.ul': 'oops = no_such_theorem;\n' });
        expect(L.problems.length).toBeGreaterThan(0);
        expect(L.problems[0]!.message).toMatch(/no_such_theorem/);
    });

    it('finds theorems by pattern', () => {
        const L = tree('my-beliefs');
        expect(L.provesQuery('wrong answering_the_murderer')).toContain('Beliefs.lie_is_wrong');
        expect(L.matchQuery('wrong X')).toContain('Beliefs.lie_is_wrong');
    });
});

describe("a module Unilog can't get through", () => {
    const fine = { '/p/b/Fine.ul': 'fine : wrong lying;\n' };
    const nested = (n: number) => `${'('.repeat(n)}p${')'.repeat(n)}`;
    /** A proposition that doubles in size with each step. */
    const doubling = (n: number) => Array.from({ length: n }).reduce<string>((t) => `((\\X. X => X) (${t}))`, 'p');
    const withFine = (files: Record<string, string>) => load({ ...fine, ...files }, ['/p/a', '/p/b']);

    it('is its own problem when it is nested too deeply, and the rest is loaded', () => {
        const L = withFine({
            '/p/a/Deep.ul': `deep : ${nested(5000)};\n`,
            '/p/a/Uses.ul': 'import Deep;\nuses = deep;\n',
            '/p/b/Uses2.ul': 'import Uses;\nother : q;\n',
        });
        expect(L.decls.map((d) => d.key)).toEqual(['Fine.fine']);
        expect(L.problems).toHaveLength(1);
        expect(L.problems[0]).toMatchObject({ file: '/p/a/Deep.ul' });
        expect(L.problems[0]!.message).toMatch(/nested too deeply/);
        expect([...L.failed.keys()].sort()).toEqual(['/p/a/Deep.ul', '/p/a/Uses.ul', '/p/b/Uses2.ul']);
        expect(L.matchQuery('wrong X')).toEqual(['Fine.fine']);
        expect(L.concludesQuery('wrong X')).toEqual(['Fine.fine']);
    });

    it('is named even when the module that imports it is loaded first', () => {
        const L = withFine({
            '/p/a/A.ul': 'import Deep;\na : q;\n',
            '/p/a/Deep.ul': `deep : ${nested(5000)};\n`,
        });
        expect(L.problems.map((p) => p.file)).toEqual(['/p/a/Deep.ul']);
    });

    it('is its own problem when what it says is too large to work out', () => {
        const L = withFine({ '/p/a/Big.ul': `big : ${doubling(20)};\n`, '/p/a/Uses.ul': 'import Big;\nu : q;\n' });
        expect(L.decls.map((d) => d.key)).toEqual(['Fine.fine']);
        expect(L.problems).toEqual([
            { file: '/p/a/Big.ul', message: 'This proposition is too large to check\n  (in Big)' },
        ]);
        expect([...L.failed.keys()]).toEqual(['/p/a/Big.ul', '/p/a/Uses.ul']);
    });

    it('is not found by a query it is too large for, and other theorems are', () => {
        const L = withFine({ '/p/a/Some.ul': `some : wrong ${doubling(2)};\n` });
        // Unilog's limit on work is one count for the whole program. What was used up before a search is not held
        // against it.
        const step = app(lam('X', 't', atom('p')), atom('q'));
        expect(() => {
            for (;;) whnf(step);
        }).toThrow(/too large/);
        expect(L.concludesQuery(`wrong ${doubling(2)}`)).toEqual(['Some.some']);
        expect(L.matchQuery(`wrong ${doubling(20)}`)).toEqual([]);
        expect(L.matchQuery('wrong X')).toEqual(['Some.some', 'Fine.fine']);
    });

    it('is said of a query too', () => {
        expect(propositionError(nested(5000))).toMatch(/nested too deeply/);
    });

    it('is named by its file when its name is not a module name, or is in two packages', () => {
        const L = withFine({
            '/p/a/draft-notes.ul': 'n : p;\n',
            '/p/a/Twice.ul': 't : p;\n',
            '/p/b/Twice.ul': 't : p;\n',
            '/p/b/Uses.ul': 'import Twice;\nu : q;\n',
        });
        expect(L.problems.map((p) => p.file)).toEqual(['/p/a/Twice.ul', '/p/a/draft-notes.ul']);
        expect([...L.failed.keys()].sort()).toEqual([
            '/p/a/Twice.ul',
            '/p/a/draft-notes.ul',
            '/p/b/Twice.ul',
            '/p/b/Uses.ul',
        ]);
        expect(L.decls.map((d) => d.key)).toEqual(['Fine.fine']);
    });
});

describe('loading again', () => {
    const base = Object.fromEntries(
        [0, 1, 2].map((i) => [`/p/base/B${i}.ul`, `${i ? `import B${i - 1};\n` : ''}b${i} : p${i} => q${i};\n`]),
    );
    const roots = ['/p/me', '/p/base'];
    const mine = {
        '/p/me/Mine.ul': 'import B2;\nm : p2;\nn = b2 m;\n',
        '/p/me/Uses.ul': 'import Mine;\nu : q2 = n;\n',
    };
    const says = (L: Loaded) => JSON.stringify([L.decls, L.problems, [...L.failed]]);
    /** What a load gives that has nothing to go by: the same files, in a place no load has seen. */
    let place = 0;
    const afresh = (files: Record<string, string>) => {
        const at = `/new${place++}`;
        const L = load(
            Object.fromEntries(Object.entries(files).map(([f, t]) => [at + f, t])),
            roots.map((r) => at + r),
        );
        return says(L).replaceAll(at, '');
    };

    it('gives what loading for the first time does, whatever changed in between', () => {
        const changes: Record<string, string | null>[] = [
            {},
            { '/p/me/Mine.ul': 'import B2;\n\nm : p2;\nn = b2 m;\n' },
            { '/p/base/B2.ul': 'import B1;\nb2 : p2 => r;\n' }, // Mine says something else now, and Uses is wrong
            { '/p/base/B0.ul': 'b0 : (;\n' },
            { '/p/base/B0.ul': 'import Mine;\nb0 : p;\n' }, // a cycle
            { '/p/base/B1.ul': null },
            { '/p/me/B1.ul': 'b1 : z;\n' }, // two of that name
            {},
        ];
        for (const c of changes) {
            const files = Object.fromEntries(
                Object.entries({ ...base, ...mine, ...c }).filter((e): e is [string, string] => e[1] !== null),
            );
            expect(says(load(files, roots)), JSON.stringify(c)).toBe(afresh(files));
        }
    });

    it('keeps what did not change', () => {
        const first = load({ ...base, ...mine }, roots);
        const next = load({ ...base, ...mine, '/p/me/Uses.ul': 'import Mine;\nu = n;\n' }, roots);
        const of = (L: Loaded, key: string) => L.decls.find((d) => d.key === key);
        expect(of(next, 'B0.b0')).toBe(of(first, 'B0.b0'));
        expect(of(next, 'Mine.n')).toBe(of(first, 'Mine.n'));
        expect(of(next, 'Uses.u')).not.toBe(of(first, 'Uses.u'));
    });

    it('asks a query only of the theorems it is about', () => {
        const L = load({ ...base, ...mine }, roots);
        const asked: string[] = [];
        const among = (d: Decl) => (asked.push(d.key), d.file.startsWith('/p/me/'));
        expect(L.provesQuery('q2')).toEqual(['Mine.n', 'Uses.u']);
        expect(L.concludesQuery('q2')).toEqual(['B2.b2', 'Mine.n', 'Uses.u']);
        expect(L.concludesQuery('q2', among)).toEqual(['Mine.n', 'Uses.u']);
        expect(asked).toHaveLength(L.decls.length);
    });
});
