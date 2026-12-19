import { describe, expect, it } from 'vitest';
import { refutation } from '../src/model/refutation';
import { tree } from './load';

describe('keeping a refutation', () => {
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

    it('is true by logic alone, wherever it is kept', () => {
        const R = refutation(clash, S.byKey);
        // Kept in a package that holds none of the premises, and imports nothing.
        const text = `clash_refuted : ${R.prop} = ${R.proof};\n`;
        const L = tree('my-beliefs', { 'Heron7f3a/Kept.ul': text });
        expect(L.problems).toEqual([]);
        const kept = L.byKey.get('Heron7f3a.Kept.clash_refuted')!;
        expect(kept.kind).toBe('inference');
        expect(kept.restsOn).toEqual([]);
    });

    it('names each premise after the axiom it assumes', () => {
        const R = refutation(clash, S.byKey);
        expect(R.proof).toMatch(/^\\Wrong_excludes_permitted /);
    });
});
