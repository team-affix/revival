import { describe, expect, it } from 'vitest';
import { causedBy, problemText } from '../src/model/problems';
import type { Files } from '../src/model/packages';
import { load } from '../src/unilog';

const check = (files: Files) =>
    load(
        Object.fromEntries(Object.entries(files).map(([f, t]) => [`/p/${f}`, t])),
        [...new Set(Object.keys(files).map((f) => f.split('/')[0]!))].map((n) => `/p/${n}`),
    );
/** What changing (or, with null, deleting) one file causes. */
function change(files: Files, file: string, text: string | null) {
    const after = Object.fromEntries(Object.entries(files).filter(([f]) => f !== file));
    if (text !== null) after[file] = text;
    return causedBy(check(files), check(after), `/p/${file}`);
}
const show = (f: string) => f.replace(/^\/p\/me\//, '').replace(/^\/p\//, 'deps/');

const good: Files = {
    'me/Base.ul': 'a : p;\n',
    'me/Uses.ul': 'import Base;\nb : p = a;\n',
    'me/Far.ul': 'import Uses;\nc : p = b;\n',
    'me/Other.ul': 'd : q;\n',
};

describe('what a change causes', () => {
    it('is nothing when everything still checks', () => {
        expect(change(good, 'me/Base.ul', 'a : p;\ne : r;\n')).toBeUndefined();
        expect(change(good, 'me/New.ul', 'e : r;\n')).toBeUndefined();
        expect(change(good, 'me/Far.ul', null)).toBeUndefined();
    });

    it('is the edited file not checking', () => {
        const p = change(good, 'me/Other.ul', 'd : q;\nd : (r;\n')!;
        expect(p).toMatchObject({ file: '/p/me/Other.ul', breaks: '/p/me/Other.ul', line: 2 });
        expect(problemText(p, show)).toMatch(/^Other\.ul, line 2: Syntax error/);
    });

    it('is a file that imports the edited one not checking, directly or not', () => {
        const p = change(good, 'me/Base.ul', 'a : z;\n')!;
        expect(p.file).toBe('/p/me/Uses.ul');
        expect(problemText(p, show)).toMatch(/^Uses\.ul, line 2: The proof does not prove/);
        // Uses still checks: what it proves changes, and that breaks Far.
        const free = { ...good, 'me/Uses.ul': 'import Base;\nb = a;\n' };
        expect(change(free, 'me/Base.ul', 'a : z;\n')).toMatchObject({ file: '/p/me/Far.ul' });
        expect(change(good, 'me/Base.ul', null)).toMatchObject({ file: '/p/me/Uses.ul' });
    });

    it('is not a problem that was there already', () => {
        const stray = { ...good, 'me/draft-notes.ul': 'n : p;\n', 'me/Half.ul': 'h : (p;\n' };
        expect(change(stray, 'me/Other.ul', 'd : q;\ne : r;\n')).toBeUndefined();
        const twice = { ...good, 'A/Ethics.ul': 'v : p;\n', 'B/Ethics.ul': 'v : p;\n' };
        expect(change(twice, 'me/Other.ul', 'd : q;\ne : r;\n')).toBeUndefined();
        // But a new one beside it is.
        expect(change(stray, 'me/Base.ul', 'a : z;\n')).toMatchObject({ file: '/p/me/Uses.ul' });
    });

    it('is not what mending a module brings out in one that already did not check', () => {
        const broken = { ...good, 'me/Base.ul': 'a : (p;\n', 'me/Uses.ul': 'import Base;\nb : r = a;\n' };
        expect(change(broken, 'me/Base.ul', 'a : p;\n')).toBeUndefined();
        expect(change(broken, 'me/Base.ul', 'a : ((p;\n')).toMatchObject({ breaks: '/p/me/Base.ul' });
    });

    it('names the module that is wrong when the edited one imports it', () => {
        const half = { ...good, 'me/Base.ul': 'a : (p;\n' };
        const p = change(half, 'me/Uses.ul', 'import Base;\n\nb : p = a;\n')!;
        expect(p).toMatchObject({ file: '/p/me/Base.ul', breaks: '/p/me/Uses.ul' });
        expect(problemText(p, show)).toMatch(/^Base\.ul, line 1: /);
    });

    it('names both files when a new module has the name of a package’s', () => {
        const p = change({ ...good, 'A/Ethics.ul': 'v : p;\n' }, 'me/Ethics.ul', 'v : p;\n')!;
        expect(problemText(p, show)).toBe(
            'Ethics.ul: Module Ethics is ambiguous: it exists at Ethics.ul and deps/A/Ethics.ul',
        );
    });
});
