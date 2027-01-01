// What is expanded and selected, for the tree and the map alike.
import { beforeEach, describe, expect, it } from 'vitest';
import { createMapState, rowExpanded } from '../src/map/state';
import { type Key, modKey, pkgKey, thmKey } from '../src/map/types';

const held: Record<string, string[]> = { one: ['Beliefs'], two: ['Ethics', 'Ethics.Core', 'Logic'] };
const ONE = pkgKey('one');
const TWO = pkgKey('two');
const ETHICS = modKey('two', 'Ethics');
const CORE = modKey('two', 'Ethics.Core');
const WRONG = thmKey('two', 'Ethics.Core.wrong');
const GOOD = thmKey('two', 'Ethics.good');

let s: ReturnType<typeof createMapState>;
beforeEach(() => void (s = createMapState((pkg) => held[pkg] ?? [])));
const open = () => [...s.at.open].sort();
const one = (key: Key) => ({ k: 'one' as const, key });

describe('what is expanded', () => {
    it('is a package with its one module, but not with one of several', () => {
        s.expand(ONE);
        s.expand(TWO);
        expect(open()).toEqual([modKey('one', 'Beliefs'), ONE, TWO]);
    });
    it('is so again in what was collapsed round it', () => {
        s.expand(CORE);
        s.collapse(TWO);
        expect(open()).toEqual([ETHICS, CORE]);
        s.expand(TWO);
        expect(open()).toEqual([ETHICS, CORE, TWO]);
    });
});

describe('selecting', () => {
    it('expands what it is in, and not the thing itself', () => {
        s.select(one(CORE));
        expect(open()).toEqual([ETHICS, TWO]);
        s.select(one(ONE));
        expect(open()).toEqual([ETHICS, TWO]);
    });
    it('leaves a module collapsed that is the one in its package', () => {
        s.expand(ONE);
        s.collapse(modKey('one', 'Beliefs'));
        s.select(one(modKey('one', 'Beliefs')));
        expect(open()).toEqual([ONE]);
    });
    it('goes to what is collapsed round it, the nearest that can still be seen', () => {
        s.select(one(WRONG));
        expect(s.collapse(pkgKey('one'))).toEqual(one(WRONG));
        expect(s.collapse(CORE)).toEqual(one(CORE));
        s.select(one(WRONG));
        expect(s.collapse(ETHICS)).toEqual(one(ETHICS));
        s.select(one(WRONG));
        expect(s.collapseAll()).toEqual(one(TWO));
        expect(open()).toEqual([]);
    });
    it('stays when what is collapsed is what is selected, or one module everywhere', () => {
        s.select(one(CORE));
        expect(s.collapse(CORE)).toEqual(one(CORE));
        const everywhere = { k: 'everywhere' as const, module: 'Ethics.Core' };
        s.select(everywhere);
        expect(s.collapseAll()).toEqual(everywhere);
    });
    it('of several, lets go of those that are hidden', () => {
        s.select(one(GOOD), [WRONG]);
        expect(s.collapse(CORE)).toEqual(one(GOOD));
        expect(s.at.also).toEqual([]);
    });
});

describe('a filtered tree', () => {
    it('is expanded to what matches, and its arrows change it alone', () => {
        s.filter('wrong');
        expect([rowExpanded(s.at, TWO, true), rowExpanded(s.at, ONE, false)]).toEqual([true, false]);
        s.setRow(TWO, false);
        s.setRow(ONE, true);
        expect([rowExpanded(s.at, TWO, true), rowExpanded(s.at, ONE, false)]).toEqual([false, true]);
        expect(open()).toEqual([]);
        s.filter('wro'); // typed on: as what matches now has it
        expect([rowExpanded(s.at, TWO, true), rowExpanded(s.at, ONE, false)]).toEqual([true, false]);
        s.expand(TWO); // on the map
        s.filter('');
        expect([rowExpanded(s.at, TWO), rowExpanded(s.at, ONE)]).toEqual([true, false]);
    });
    it('shows what is selected, and is collapsed with everything else', () => {
        s.filter('ethics');
        s.setRow(TWO, false);
        s.select(one(CORE));
        expect(rowExpanded(s.at, TWO)).toBe(true);
        s.collapseAll();
        expect(rowExpanded(s.at, TWO, true)).toBe(false);
        s.setRow(TWO, true);
        expect(rowExpanded(s.at, TWO, true)).toBe(true);
    });
});
