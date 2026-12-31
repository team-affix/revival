import { describe, expect, it, vi } from 'vitest';
import { LONGEST, nicknames } from '../src/model/nicknames';

/** The browser's storage, in memory. */
const storage = (kept: Record<string, string> = {}) => ({
    kept,
    getItem: (k: string) => kept[k] ?? null,
    setItem: (k: string, v: string) => void (kept[k] = v),
});
const KEY = 'revival.nicknames';

describe('nicknames for packages', () => {
    it('keeps a name for each CID, across windows and restarts, until it is cleared', () => {
        const s = storage();
        const n = nicknames(() => s);
        expect(n.get('cid1')).toBeUndefined();
        expect([n.set('cid1', 'Kant'), n.set('cid2', 'Mill')]).toEqual([true, true]);
        const other = nicknames(() => s);
        expect([...other.all()]).toEqual([
            ['cid1', 'Kant'],
            ['cid2', 'Mill'],
        ]);
        other.set('cid1', 'Kant, 2nd');
        expect(n.get('cid1')).toBe('Kant, 2nd');
        expect(n.clear('cid1')).toBe(true);
        n.set('cid2', '  '); // blank: as clearing it
        expect([...other.all()]).toEqual([]);
    });

    it('trims a name to one line, and to a length that cuts no character in half', () => {
        const s = storage();
        const n = nicknames(() => s);
        n.set('cid', '  my\n\tethics\u0000 ');
        expect(n.get('cid')).toBe('my ethics');
        n.set('cid', '🙂'.repeat(100));
        expect(n.get('cid')).toBe('🙂'.repeat(LONGEST));
    });

    it.each(['{ oops', 'null', '["a"]', '"x"', '7'])(
        'reads %s as no nicknames, and can still keep new ones',
        (junk) => {
            const s = storage({ [KEY]: junk });
            const n = nicknames(() => s);
            expect([...n.all()]).toEqual([]);
            expect(n.set('cid', 'Kant')).toBe(true);
            expect(n.get('cid')).toBe('Kant');
        },
    );

    it('leaves out what is not a name, and keeps the rest', () => {
        const s = storage({ [KEY]: '{"a":1,"b":"Kant","c":" ","d":null}' });
        expect([...nicknames(() => s).all()]).toEqual([['b', 'Kant']]);
        expect(nicknames(() => s).get('constructor')).toBeUndefined();
    });

    it('says when the browser keeps nothing, and never throws', () => {
        const blocked = nicknames(() => {
            throw new Error('SecurityError');
        });
        expect([blocked.get('cid'), blocked.set('cid', 'Kant'), blocked.clear('cid')]).toEqual([
            undefined,
            false,
            true,
        ]);
        const full = {
            ...storage({ [KEY]: '{"cid":"Kant"}' }),
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
        };
        const n = nicknames(() => full);
        expect([n.set('cid', 'Mill'), n.clear('cid'), n.get('cid')]).toEqual([false, false, 'Kant']);
    });

    it("uses the browser's own storage, and sends nothing", () => {
        const s = storage();
        const sent = vi.fn();
        vi.stubGlobal('localStorage', s);
        vi.stubGlobal('fetch', sent);
        nicknames().set('cid', 'Kant');
        expect(nicknames().get('cid')).toBe('Kant');
        vi.unstubAllGlobals();
        expect(Object.keys(s.kept)).toEqual([KEY]);
        expect(sent).not.toHaveBeenCalled();
    });
});
