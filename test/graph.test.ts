import { describe, expect, it } from 'vitest';
import { namesThatFit, type Name } from '../src/ui/graph';

const box = (x0: number, y0: number, w = 40, h = 10) => ({ x0, y0, x1: x0 + w, y1: y0 + h });
const name = (id: string, ...at: Name['at']): Name => ({ id, at });

describe('the names there is room for', () => {
    it('shows the first of two that would cover one another, and every one that covers nothing', () => {
        const fit = namesThatFit([name('a', box(0, 0)), name('b', box(20, 5)), name('c', box(300, 0))]);
        expect([...fit.keys()]).toEqual(['a', 'c']);
    });
    it('uses another of its places when the first is taken', () => {
        const fit = namesThatFit([name('a', box(0, 0)), name('b', box(20, 5), box(20, 40))]);
        expect(fit.get('b')).toBe(1);
    });
    it('covers no dot but its own, and nothing already taken', () => {
        const dots = [
            { id: 'a', ...box(0, 0, 8, 8) },
            { id: 'b', ...box(500, 0, 8, 8) },
        ];
        const names = [name('a', box(0, 0)), name('c', box(490, 0)), name('d', box(200, 0))];
        expect([...namesThatFit(names, dots, [box(210, 0)]).keys()]).toEqual(['a']);
    });
    it('always shows what is selected', () => {
        const fit = namesThatFit([name('a', box(0, 0)), { ...name('b', box(5, 0)), always: true }]);
        expect(fit.get('b')).toBe(0);
    });
});
