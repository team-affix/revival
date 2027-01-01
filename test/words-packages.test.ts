import { describe, expect, it } from 'vitest';
import type { ReadState } from '../src/packages/data';
import { badgesOf, readLine } from '../src/packages/words';
import { plain } from '../src/ui/html';

describe("why a package can't be read", () => {
    const needs = ['bafyaaaaaaaa', 'bafybbbbbbbb', 'bafycccccccc'];
    const say = (s: ReadState) => plain(readLine(s, 'x'));
    it('says what it needs, and what can be done', () => {
        expect(say({ k: 'ok' })).toBe('');
        expect(say({ k: 'lost', needs: needs.slice(0, 1), partly: false })).toBe(
            "Can't be read yet: it needs …aaaaaaaa, which couldn't be found. Try again",
        );
        expect(say({ k: 'nonode', needs, partly: true })).toBe(
            "Part of it can't be read yet: it needs …aaaaaaaa, …bbbbbbbb and 1 more, and no IPFS node answers. Try again",
        );
        expect(say({ k: 'bad', message: 'a <b>', partly: false })).toBe("Doesn't check: a <b>");
    });
    it('offers Cancel while it is being got, and to get it after', () => {
        const s: ReadState = { k: 'getting', needs: needs.slice(0, 1), partly: false };
        expect(say(s)).toBe('Getting what it needs: …aaaaaaaa… Cancel');
        expect(say({ ...s, k: 'cancelled' })).toBe("Can't be read yet: it needs …aaaaaaaa. Get it");
    });
});

it('says whether a package is pinned only when a node said, and who uses it', () => {
    const texts = (pinned: boolean | undefined, drafts: string[]) => badgesOf(pinned, drafts).map((b) => b.text);
    expect(texts(undefined, [])).toEqual([]);
    expect(texts(true, ['notes'])).toEqual(['Pinned', 'Used by notes']);
    expect(texts(false, ['a', 'b'])).toEqual(['Used by 2 drafts', 'Not pinned']);
});
