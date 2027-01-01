import { describe, expect, it } from 'vitest';
import type { ReadState } from '../src/packages/data';
import { badgesOf, readLine, reasonText } from '../src/packages/words';
import { plain } from '../src/ui/html';

describe('why something does not show', () => {
    const needs = ['bafyaaaaaaaa', 'bafybbbbbbbb', 'bafycccccccc'];
    const one = needs.slice(0, 1);
    const say = (s: ReadState) => plain(readLine(s, 'x'));
    it('says what is missing and why, and what can be done', () => {
        expect(say({ k: 'ok' })).toBe('');
        expect(say({ k: 'missing', needs: one, why: {}, partly: false })).toBe('…aaaaaaaa unavailable. Try again');
        const gone = { [needs[0]!]: 'could not be located' };
        expect(say({ k: 'missing', needs: one, why: gone, partly: false })).toBe(
            '…aaaaaaaa unavailable: could not be located. Try again',
        );
        const silent = Object.fromEntries(needs.map((c) => [c, 'no IPFS node answers']));
        expect(say({ k: 'missing', needs, why: silent, partly: true })).toBe(
            'Part of it: …aaaaaaaa, …bbbbbbbb and 1 more unavailable: no IPFS node answers. Try again',
        );
        expect(
            say({
                k: 'missing',
                needs: needs.slice(0, 2),
                why: { ...gone, [needs[1]!]: 'not a Unilog package' },
                partly: false,
            }),
        ).toBe('…aaaaaaaa unavailable: could not be located; …bbbbbbbb unavailable: not a Unilog package. Try again');
        expect(say({ k: 'getting', needs: one, partly: false })).toBe('Fetching …aaaaaaaa');
        expect(say({ k: 'bad', message: 'a <b>', partly: false })).toBe("Doesn't check: a <b>");
    });
    it('says what is wrong with an import', () => {
        expect(reasonText({ k: 'nowhere', name: 'M' })).toBe('Missing module M');
        expect(reasonText({ k: 'elsewhere', name: 'M', in: ['…x'] })).toBe('M is in …x, not a dependency');
        expect(reasonText({ k: 'ambiguous', name: 'M', in: ['…x', '…y'] })).toBe('M is in 2 packages: …x and …y');
        expect(reasonText({ k: 'imports', name: 'N', why: { k: 'nowhere', name: 'M' } })).toBe(
            'Imports N: Missing module M',
        );
    });
});

it('says whether a package is pinned only when a node said, and who uses it', () => {
    const texts = (pinned: boolean | undefined, drafts: string[]) => badgesOf(pinned, drafts).map((b) => b.text);
    expect(texts(undefined, [])).toEqual([]);
    expect(texts(true, ['notes'])).toEqual(['Pinned', 'Used by notes']);
    expect(texts(false, ['a', 'b'])).toEqual(['Used by 2 drafts', 'Not pinned']);
});
