import { describe, expect, it } from 'vitest';
import { refutation } from '../src/model/refutation';
import { tree } from './load';

describe('adding a refutation', () => {
    const S = tree('kant-vs-mill');
    const clash = S.byKey.get('Debate.Clash.clash')!;

    it('starts from a contradiction', () => {
        expect(clash.prop).toBe('false');
    });

    it('makes every axiom the contradiction rests on a premise, and nothing else', () => {
        const R = refutation(clash, S.byKey);
        expect([...R.hyps].sort()).toEqual([...clash.restsOn].sort());
        expect(R.prop.endsWith(' => false')).toBe(true);
        expect(R.prop.split(' => false')[0]).not.toContain('false =>');
    });

    it('is true by logic alone, wherever it is added', () => {
        const R = refutation(clash, S.byKey);
        // Added to a package that holds none of the premises, and imports nothing.
        const text = `clash_refuted : ${R.prop} = ${R.proof};\n`;
        const L = tree('my-beliefs', { 'Added.ul': text });
        expect(L.problems).toEqual([]);
        const added = L.byKey.get('Added.clash_refuted')!;
        expect(added.kind).toBe('inference');
        expect(added.restsOn).toEqual([]);
    });

    it('names each premise after the axiom it assumes', () => {
        const R = refutation(clash, S.byKey);
        expect(R.proof).toMatch(/^\\Wrong_excludes_permitted /);
    });
});
