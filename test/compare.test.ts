import { describe, expect, it } from 'vitest';
import { comparePanel, type Comparison, type Holder } from '../src/map/compare';
import { plain } from '../src/ui/html';

const holder = (id: string, more: Partial<Holder> = {}): Holder => ({
    pkg: { id, title: `…${id}`, color: 'red' },
    key: `m:${id}::Ethics.Core`,
    theorems: ['lying_is_wrong'],
    ...more,
});
const none = { adds: [], lacks: [], restates: [] };
const panel = (holders: Holder[], more: Partial<Comparison> = {}) =>
    comparePanel({ name: 'Ethics.Core', holders, ...more });

describe('the comparison panel', () => {
    it('says which package the others are compared with, and how each differs from it', () => {
        const says = plain(
            panel(
                [
                    holder('a'),
                    holder('b', { differs: { ...none, adds: ['kind'], lacks: ['lying_is_wrong'] } }),
                    holder('c', { differs: { ...none, restates: [{ name: 'lying_is_wrong', prop: 'false' }] } }),
                    holder('d', { differs: none }),
                ],
                { used: true },
            ),
        );
        expect(says).toContain('Module, in 4 packages');
        expect(says).toContain('compared with …a, which your drafts use');
        expect(says).toContain('adds kind');
        expect(says).toContain('lacks lying_is_wrong');
        expect(says).toContain('says lying_is_wrong differently');
        expect(says).toContain('The same theorems.');
        expect(says).toContain('Open all 4 on the map');
    });
    it('never says what one that could not be read holds, or that it is the same', () => {
        const says = plain(
            panel([holder('a'), holder('b', { theorems: undefined, unread: 'Missing dependency …x', differs: none })]),
        );
        expect(says).toContain('Missing dependency …x');
        expect(says).not.toContain('The same theorems');
        expect(plain(panel([holder('a'), holder('b', { theorems: undefined })]))).not.toContain('compared with');
    });
    it('says when the same theorems rest on other packages', () => {
        const differs = { ...none, uses: ['…x'], spares: ['…y'] };
        const says = plain(panel([holder('a'), holder('b', { differs })]));
        expect(says).toContain('The same theorems.');
        expect(says).toContain('imports from …x, not …y');
    });
    it('has nothing to compare when one package holds it', () => {
        const says = plain(panel([holder('a')]));
        expect(says).toContain('Module, in 1 package');
        expect(says).not.toContain('They share a name');
        expect(says).not.toContain('on the map');
    });
    it('lists the first of many names, and counts the rest', () => {
        const adds = Array.from({ length: 30 }, (_, i) => `t${i}`);
        expect(plain(panel([holder('a'), holder('b', { differs: { ...none, adds } })]))).toContain('and 22 more');
    });
    it('shows names as text', () => {
        expect(panel([holder('a', { theorems: ['<b>x</b>'] })])).not.toContain('<b>x');
    });
});
