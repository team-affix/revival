import { describe, expect, it } from 'vitest';
import { groupPackages, type PackageFacts } from '../src/packages/groups';
import { differsHtml, matches, packageList, showsAsList, type PackageList } from '../src/packages/picker';
import { plain } from '../src/ui/html';

const pkg = (cid: string, module: string, names: string[], more: Partial<PackageFacts> = {}): PackageFacts => ({
    cid,
    modules: [module],
    theorems: names.map((name) => ({ module, name, prop: 'p' })),
    deps: [],
    ...more,
});
const A = pkg('bafybeiaaaaaaaa1', 'Ethics.Core', ['wrong_excludes_permitted'], { kept: true });
const B = pkg('bafybeiaarcz7x2i', 'Ethics.Core', ['wrong_excludes_permitted', 'permitted_is_not_wrong'], {
    kept: false,
});
const C = pkg('bafybeiccccccccc', 'Logic', ['explode'], { nickname: '<Mine>', deps: [A.cid] });
const draw = (o: Partial<PackageList> = {}, ps = [A, B, C]) =>
    packageList({
        id: 'x',
        label: 'packages',
        choice: 'many',
        parts: [{ groups: groupPackages(ps, [{ name: 'notes', deps: [B.cid] }]) }],
        ...o,
    });
/** Each row of a list, as text. */
const rows = (html: string) =>
    [...html.matchAll(/<li class="pkg-row".*?<\/li>/gs)].map((m) =>
        plain(m[0].replaceAll('<', ' <')).replace(/\s+/g, ' ').trim(),
    );

describe('the list of packages', () => {
    it('says what each is, whether it is kept, how it differs and who uses it', () => {
        expect(rows(draw())).toEqual([
            '…aaaaaaa1 Kept 1 theorem · 1 package depends on it',
            '…arcz7x2i Used by notes Not kept 2 theorems · adds permitted_is_not_wrong to …aaaaaaa1',
            '<Mine> Logic …cccccccc 1 theorem',
        ]);
        expect(draw()).toContain('Ethics.Core <small>in 2 packages</small>');
        expect(draw()).not.toContain('<Mine>');
    });

    it('never calls a package a version', () => {
        expect(draw()).not.toMatch(/version/i);
    });

    it('is ticked, chosen from, or opened', () => {
        expect(draw({ chosen: [B.cid] })).toMatch(/type="checkbox" name="x" value="bafybeiaarcz7x2i" checked/);
        expect(draw({ choice: 'one' })).toContain('type="radio"');
        const open = draw({ choice: 'open', chosen: [B.cid] });
        expect(open).toContain(`data-act="pkg-of" data-pkg="${B.cid}" aria-current="true"`);
        expect(open).not.toContain('<input');
    });

    it('keeps a chosen package it does not have, rather than dropping it', () => {
        const html = draw({ chosen: ['bafybeigone00000'] });
        expect(html).toMatch(/value="bafybeigone00000" checked/);
        expect(rows(html)[0]).toBe('…one00000 Not here yet');
    });

    it('says why it is empty, and has a filter only when it is long', () => {
        expect(plain(draw({ choice: 'open', empty: 'Nothing here.' }, []))).toBe('Nothing here.');
        expect(draw()).not.toContain('pkg-filter');
        const many = Array.from({ length: 6 }, (_, i) => pkg(`c${i}`, 'M', []));
        expect(draw({}, many)).toContain('pkg-filter');
    });

    it('puts open drafts over the packages when it is a page', () => {
        const html = draw({ choice: 'open', drafts: [{ name: 'notes', modules: 'Mine' }] });
        expect(rows(html)[0]).toBe('notes Draft Mine');
        expect(html).toContain('data-act="pkg-of" data-pkg="notes"');
    });

    it('takes the place of the graph on a phone, or with many packages', () => {
        expect([showsAsList(3, true), showsAsList(25, false), showsAsList(26, false)]).toEqual([true, false, true]);
    });
});

describe('a difference in words', () => {
    const none = { from: 'bafy1', adds: [], lacks: [], restates: [], uses: [], spares: [] };
    const say = (d: object) => plain(differsHtml({ ...none, ...d }));
    it('says once what it is compared to', () => {
        expect(say({})).toBe('');
        expect(say({ adds: ['a', 'b'] })).toBe('adds a and b to …bafy1');
        expect(say({ adds: ['a', 'b', 'c', 'd'], lacks: ['e'] })).toBe('adds a, b and 2 more to …bafy1; lacks e');
        expect(say({ lacks: ['e'] })).toBe('lacks e, unlike …bafy1');
        expect(say({ restates: [{ name: 'x', prop: 'q' }] })).toBe('states x differently from …bafy1');
        expect(say({ uses: ['bafyA'], spares: ['bafyB'] })).toBe('depends on …bafyA, not …bafyB');
        expect(say({ spares: ['bafyB'] })).toBe("doesn't depend on …bafyB, unlike …bafy1");
    });
});

describe('the filter', () => {
    const find = 'bafybeiaarcz7x2i\nmy core\nethics.core';
    const names = ['wrong_excludes_permitted', 'permitted_is_not_wrong'];
    it('looks in the CID, the nickname, the modules and the theorems', () => {
        for (const f of ['', 'bafybei', '…arcz7x2i', 'My Core', 'ethics', 'ETHICS my'])
            expect(matches(find, names, f), f).toEqual({});
        expect(matches(find, names, 'kant')).toBeNull();
        expect(matches(find, names, 'core kant')).toBeNull();
    });
    it('says which theorem it found', () => {
        expect(matches(find, names, 'not_wrong')).toEqual({ theorem: 'permitted_is_not_wrong' });
        expect(matches(find, names, 'core permitted not')).toEqual({ theorem: 'permitted_is_not_wrong' });
        expect(matches(find, names, 'excludes not_wrong')).toBeNull();
    });
});
