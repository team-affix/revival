import { describe, expect, it } from 'vitest';
import { plain } from '../src/ui/html';
import { layout, reading } from '../src/ui/words';
import { syntax } from '../src/unilog';

const say = (prop: string) => plain(reading(prop));
const laid = (prop: string, names: string[] = []) => {
    const html = layout(syntax(prop), names);
    return plain(html.replace(/<\/(div|span|code)><(div|span|code)/g, '</$1> <$2'))
        .replace(/\s+/g, ' ')
        .trim();
};

describe('a proposition in words', () => {
    it('reads rules, negations and contradictions', () => {
        expect(say('\\X. lies X => wrong X')).toBe('For every X: if lies X, then wrong X');
        expect(say('lies m => false')).toBe('Not lies m');
        expect(say('a => b => false')).toBe('Not both a and b');
        expect(say('a => b => c => false')).toBe('Not all of: a; b; c');
    });

    it('reads a quantifier by its own name', () => {
        expect(say('exists \\X. loves X lois')).toBe('exists X: loves X lois');
        expect(say('\\X. exists \\Y. loves X Y')).toBe('For every X: exists Y: loves X Y');
    });
});

describe('a proposition laid out', () => {
    it('puts each antecedent on a line of its own, then the conclusion', () => {
        expect(laid('a => b => c', ['A', 'B'])).toBe('if a A and b B then c');
    });

    it('says what a contradiction means', () => {
        expect(laid('a => b => false')).toBe('if a and b then ⊥ false so not both can be true');
    });

    it('opens a block for each quantifier', () => {
        expect(laid('\\X. exists \\Y. loves X Y')).toBe('for every X exists Y loves X Y');
    });
});
