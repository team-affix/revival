import { describe, expect, it } from 'vitest';
import { holding, tree } from './load';

describe('loading a package with Unilog', () => {
    it('checks every folder and package in samples/', () => {
        for (const root of [
            'my-beliefs',
            'kant-vs-mill',
            ...['Logic.Quantifiers', 'Arithmetic.Peano', 'Ethics.Mill'].map(holding),
        ])
            expect(tree(root).problems, root).toEqual([]);
    });

    it('says what each theorem is and what it rests on', () => {
        const L = tree('my-beliefs');
        const d = L.byKey.get('Heron7f3a.Beliefs.lie_is_wrong')!;
        expect(d.kind).toBe('inference');
        expect(d.prop).toBe('wrong answering_the_murderer');
        expect(d.restsOn.sort()).toEqual(['Ethics.Kant.lying_is_wrong', 'Ethics.MurdererAtTheDoor.lie_to_murderer']);
        expect(L.byKey.get('Ethics.Kant.lying_is_wrong')!.kind).toBe('axiom');
    });

    it('gives each proof step the proposition it proves there', () => {
        const d = tree('my-beliefs').byKey.get('Heron7f3a.Beliefs.lie_is_wrong')!;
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
        const L = tree('my-beliefs', { 'Heron7f3a/Bad.ul': 'oops = no_such_theorem;\n' });
        expect(L.problems.length).toBeGreaterThan(0);
        expect(L.problems[0]!.message).toMatch(/no_such_theorem/);
    });

    it('finds theorems by pattern', () => {
        const L = tree('my-beliefs');
        expect(L.provesQuery('wrong answering_the_murderer')).toContain('Heron7f3a.Beliefs.lie_is_wrong');
        expect(L.matchQuery('wrong X')).toContain('Heron7f3a.Beliefs.lie_is_wrong');
    });
});
