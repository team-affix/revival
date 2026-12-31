import { describe, expect, it } from 'vitest';
import {
    appendDecl,
    declText,
    editAgain,
    editDecl,
    editDistance,
    findAgain,
    importsOf,
    moduleOfPath,
    replaceSpan,
    spanOf,
    withImport,
    type Written,
} from '../src/model/source';
import { load } from '../src/unilog';

const file = `# A module.
import Ethics.Kant;

# What it says.
# Over two lines.
a : p;

b : q => r
  = c;
`;

describe('a theorem in its file', () => {
    it('finds its lines, its description and its parts', () => {
        const s = spanOf(file, { name: 'a', line: 6 });
        expect(s).toMatchObject({ top: 3, start: 5, end: 5, desc: 'What it says.\nOver two lines.', src: 'a : p;' });
        expect(s.parts).toEqual({ prop: 'p', proof: '' });
        const t = spanOf(file, { name: 'b', line: 8 });
        expect(t).toMatchObject({ start: 7, end: 8, desc: '' });
        expect(t.parts).toEqual({ prop: 'q => r', proof: 'c' });
    });

    it('is written back with its description', () => {
        expect(declText('x', '\\X. p X', 'y', 'One.\nTwo.')).toBe('# One.\n# Two.\nx : \\X. p X = y;');
        expect(declText('x', '', 'y', '')).toBe('x = y;');
        expect(declText('x', 'p', '', '')).toBe('x : p;');
    });

    it('is replaced, removed or added', () => {
        const s = spanOf(file, { name: 'a', line: 6 });
        expect(replaceSpan(file, s, 'a : s;')).toContain('import Ethics.Kant;\n\na : s;\n\nb');
        expect(replaceSpan(file, s, null)).toBe('# A module.\nimport Ethics.Kant;\n\nb : q => r\n  = c;\n');
        expect(appendDecl('x : p;\n\n', '# D\ny : q;')).toBe('x : p;\n\n# D\ny : q;\n');
    });
});

describe('imports', () => {
    it('are read, and added after the others', () => {
        expect(importsOf(file)).toEqual(['Ethics.Kant']);
        expect(importsOf(withImport(file, 'Logic.Prelude'))).toEqual(['Ethics.Kant', 'Logic.Prelude']);
        expect(withImport('a : p;\n', 'M')).toBe('import M;\n\na : p;\n');
        expect(withImport('# About.\n\na : p;\n', 'M')).toBe('# About.\n\nimport M;\n\na : p;\n');
    });

    it('never come between a theorem and its description', () => {
        expect(withImport('# What a says.\na : p;\n', 'M')).toBe('import M;\n\n# What a says.\na : p;\n');
        expect(withImport('# Title.\n\n# What a says.\na : p;\n', 'M')).toBe(
            '# Title.\n\nimport M;\n\n# What a says.\na : p;\n',
        );
    });

    it('are added to files of every shape', () => {
        expect(withImport('', 'M')).toBe('import M;\n');
        expect(withImport('# Title.\n', 'M')).toBe('# Title.\n\nimport M;\n');
        expect(withImport('import A;', 'M')).toBe('import A;\nimport M;');
        expect(withImport('import A; # why\na : p;\n', 'M')).toBe('import A; # why\nimport M;\na : p;\n');
        expect(withImport('import A; a : p;\n', 'M')).toBe('import A; import M; a : p;\n');
        expect(withImport('import A;\r\n\r\na : p;\r\n', 'M')).toBe('import A;\r\nimport M;\r\n\r\na : p;\r\n');
        expect(withImport('a : p;\r\n', 'M')).toBe('import M;\r\n\r\na : p;\r\n');
        expect(withImport('import A;\n', 'A')).toBe('import A;\n');
    });

    it('are read wherever they are, but not from a comment', () => {
        expect(importsOf('import A; import B.C;\n# import D;\nimport\n  E;\na : p;\n')).toEqual(['A', 'B.C', 'E']);
    });
});

/** Changes the theorem `name`, as a form does: from what is written, with some of it different. */
function edit(text: string, name: string, now: Partial<Written>): string {
    const line = lineOf(text, name);
    const s = spanOf(text, { name, line });
    return editDecl(text, { name, line }, { name, ...s.written!, desc: s.desc, ...now });
}
const lineOf = (text: string, name: string) =>
    text.split('\n').findIndex((l) => new RegExp(`(^|;)\\s*${name}\\s*(#|:|=|$)`).test(l)) + 1;
const remove = (text: string, name: string) => editDecl(text, { name, line: lineOf(text, name) }, null);

describe('changing a theorem changes only what differs', () => {
    const wide = `# Title. Licence: CC0.

# ---- Part one ----

# About a:
#   - indented
#
# More.
a   :
loves
x # who
  => good   x
  # and so
  = b  c; # from Kant, p. 42


b : q;
`;

    it('keeps it to the letter when nothing is different', () => {
        expect(edit(wide, 'a', {})).toBe(wide);
        expect(edit(wide, 'b', {})).toBe(wide);
    });

    it('gives a proposition on several lines as one, its words apart', () => {
        const s = spanOf(wide, { name: 'a', line: lineOf(wide, 'a') });
        expect(s.parts).toEqual({ prop: 'loves x => good   x', proof: 'b  c' });
        expect(s.desc).toBe('About a:\n  - indented\n\nMore.');
        expect(s.src).toContain('# who');
    });

    it('a description leaves the rest', () => {
        expect(edit(wide, 'a', { desc: 'About a:\n  - indented\n\nMore, and more.' })).toBe(
            wide.replace('# More.', '# More, and more.'),
        );
        expect(edit(wide, 'a', { desc: '' })).toBe(wide.replace('# About a:\n#   - indented\n#\n# More.\n', ''));
        expect(edit(wide, 'b', { desc: 'New.\n  - in' })).toBe(wide.replace('b : q', '# New.\n#   - in\nb : q'));
    });

    it('a name, a proposition or a proof leaves the rest', () => {
        expect(edit(wide, 'a', { name: 'z' })).toBe(wide.replace('a   :', 'z   :'));
        expect(edit(wide, 'a', { prop: 'loves x => good y' })).toBe(wide.replace('good   x', 'good   y'));
        expect(edit(wide, 'a', { prop: 'loves y => good x' })).toBe(wide.replace('x # who', 'y # who'));
        expect(edit(wide, 'a', { proof: 'b (d e)' })).toBe(wide.replace('b  c;', 'b  (d e);'));
        expect(edit(wide, 'a', { proof: 'b c d' })).toBe(wide.replace('b  c;', 'b  c d;'));
        expect(edit(wide, 'a', { proof: 'b' })).toBe(wide.replace('b  c;', 'b;'));
    });

    it('a part can be put in, or taken out', () => {
        expect(edit('a : p; # c\n', 'a', { proof: 'x' })).toBe('a : p = x; # c\n');
        expect(edit('a = x; # c\n', 'a', { prop: 'p' })).toBe('a : p = x; # c\n');
        expect(edit('a : p = x; # c\n', 'a', { proof: '' })).toBe('a : p; # c\n');
        expect(edit('a : p = x; # c\n', 'a', { prop: '' })).toBe('a = x; # c\n');
        expect(edit('a = x;\n', 'a', { prop: 'p', proof: '' })).toBe('a : p;\n');
        expect(edit('a : p;\n', 'a', { prop: '', proof: 'x' })).toBe('a = x;\n');
    });

    it('keeps comments that were inside what is replaced', () => {
        expect(edit('a : p # one\n  => q # two\n  => r;\n', 'a', { prop: 's' })).toBe('a : s # one\n # two\n;\n');
        expect(edit('a : p\n  # why\n  = x;\n', 'a', { proof: '' })).toBe('a : p # why\n;\n');
    });

    it('keeps words apart', () => {
        expect(edit('a : f(x)y;\n', 'a', { prop: 'f z y' })).toBe('a : f z y;\n');
    });

    it('writes the line ends the file has', () => {
        const crlf = '# One.\r\n# Two.\r\na : p; # c\r\n\r\nb : q;\r\n';
        expect(edit(crlf, 'a', {})).toBe(crlf);
        expect(edit(crlf, 'a', { desc: 'One.\nTwo.\nThree.' })).toBe(
            crlf.replace('# Two.\r\n', '# Two.\r\n# Three.\r\n'),
        );
        expect(edit(crlf, 'a', { prop: 'r' })).toBe(crlf.replace('p;', 'r;'));
        expect(remove(crlf, 'a')).toBe('b : q;\r\n');
        expect(appendDecl(crlf, '# D\nc : r;')).toBe(`${crlf}\r\n# D\r\nc : r;\r\n`);
        expect(replaceSpan(crlf, { top: 0, end: 2 }, '# N\na : s;')).toBe('# N\r\na : s;\r\n\r\nb : q;\r\n');
    });

    it('changes one of two theorems on a line', () => {
        const two = '# About a.\na : p; b : q; # both\nc : r;\n';
        const at = { name: 'b', line: 2 };
        expect(spanOf(two, at)).toMatchObject({ parts: null, written: { prop: 'q', proof: '' }, desc: '' });
        expect(spanOf(two, { name: 'a', line: 2 })).toMatchObject({ parts: null, desc: 'About a.' });
        expect(edit(two, 'a', { prop: 's' })).toBe(two.replace('p;', 's;'));
        expect(edit(two, 'b', { prop: 's' })).toBe(two.replace('q;', 's;'));
        expect(edit(two, 'b', { desc: 'About b.' })).toBe('# About a.\na : p;\n# About b.\nb : q; # both\nc : r;\n');
        expect(remove(two, 'a')).toBe('b : q; # both\nc : r;\n');
        expect(remove(two, 'b')).toBe('# About a.\na : p; # both\nc : r;\n');
    });

    it('is refused when the theorem is not there', () => {
        expect(() => editDecl('a : p;\n', { name: 'a', line: 2 }, null)).toThrow(/isn't on line 2/);
    });
});

describe('taking a theorem out', () => {
    it('takes only the comment touching it', () => {
        expect(remove('# Title. Licence: CC0.\n\n# About a.\na : p; # c\n\nb : q;\n', 'a')).toBe(
            '# Title. Licence: CC0.\n\nb : q;\n',
        );
        expect(remove('# Title.\n\na : p;\nb : q;\n', 'a')).toBe('# Title.\n\nb : q;\n');
        expect(remove('a : p;\n\n# ---- Two ----\n\n# About b.\nb : q;\n', 'b')).toBe('a : p;\n\n# ---- Two ----\n');
        expect(remove('a : p;\n\nb : q;\n', 'a')).toBe('b : q;\n');
        expect(remove('a : p;\n', 'a')).toBe('');
    });
});

describe('adding a theorem', () => {
    it("doesn't make the file's last comment its description", () => {
        expect(appendDecl('# What this module is for.\n', 'a : p;')).toBe('# What this module is for.\n\na : p;\n');
        expect(appendDecl('', 'a : p;')).toBe('a : p;\n');
        expect(appendDecl('a : p; # c\n', 'b : q;')).toBe('a : p; # c\nb : q;\n');
    });

    it('keeps the indents of its description, and ends a comment in its proof', () => {
        expect(declText('x', 'p', '', 'One:\n  - in  ')).toBe('# One:\n#   - in\nx : p;');
        expect(declText('x', 'p', 'y # why', '')).toBe('x : p = y # why\n;');
    });
});

describe('a theorem in a file that changed on disk', () => {
    const before = '# About a.\na : p;\n\nb : p => q;\n';
    const a = { name: 'a', line: 2 };
    const b = { name: 'b', line: 4 };
    const written = (d: typeof a) => {
        const s = spanOf(before, d);
        return { name: d.name, ...s.written!, desc: s.desc };
    };

    it('is found by its name, wherever it is now', () => {
        expect(findAgain(before, b, `# New.\nn : r;\n${before}`)).toEqual({ at: { name: 'b', line: 6 } });
        expect(findAgain(before, a, 'b : p => q;\na : other;\n')).toEqual({ at: { name: 'a', line: 2 } });
    });

    it('is found by what it says when it has a new name', () => {
        expect(findAgain(before, b, 'a : p;\nc :  p\n  => q; # c\n')).toEqual({ at: { name: 'c', line: 2 } });
    });

    it('is said to be lost, not mistaken for another', () => {
        const twin = 'a : p;\nb : p;\n';
        // b said the same as a all along: it isn't a renamed.
        expect(findAgain(twin, { name: 'a', line: 1 }, 'b : p;\n')).toMatchObject({
            lost: expect.any(String) as string,
        });
        expect(findAgain(before, b, 'a : p;\n')).toMatchObject({ lost: expect.stringMatching(/no longer/) as string });
        expect(findAgain(before, b, 'c : p => q;\nd : p => q;\n')).toHaveProperty('lost');
        expect(findAgain(before, b, 'b : r;\nb : s;\n')).toMatchObject({
            lost: expect.stringMatching(/2 theorems/) as string,
        });
        expect(findAgain(before, b, 'b : r;\nb : p => q;\n')).toEqual({ at: { name: 'b', line: 2 } });
        // A half-written declaration above runs into it.
        expect(findAgain(before, a, 'half : (r =>\na : p;\n')).toHaveProperty('lost');
    });

    it('takes the edit where it is now, and keeps what else changed', () => {
        const after = '# New.\nn : r;\n\n# About a.\na : p; # beside\n\nb : p => q;\nmore : s;\n';
        expect(editAgain(before, a, { ...written(a), prop: 't' }, after)).toEqual({
            text: after.replace('a : p', 'a : t'),
        });
        expect(editAgain(before, a, null, after)).toEqual({ text: '# New.\nn : r;\n\nb : p => q;\nmore : s;\n' });
        const broken = `halfway : (r => ;\n${before}`;
        expect(editAgain(before, a, { ...written(a), name: 'z' }, broken)).toEqual({
            text: broken.replace('a : p', 'z : p'),
        });
    });

    it('keeps both edits when they are of different parts', () => {
        const after = before.replace('About a.', 'About a, at length.').replace('p;', 'p = x;');
        expect(editAgain(before, a, { ...written(a), prop: 't' }, after)).toEqual({
            text: after.replace('a : p', 'a : t'),
        });
        // Both made the same change.
        expect(editAgain(before, a, { ...written(a), proof: 'x' }, after)).toEqual({ text: after });
    });

    it('says so when both changed the same part, or it changed under a deletion', () => {
        const after = before.replace('p;', 'r;');
        expect(editAgain(before, a, { ...written(a), prop: 't' }, after)).toMatchObject({
            lost: expect.stringMatching(/proposition changed on disk too: it is now “r”/) as string,
        });
        expect(editAgain(before, a, null, after)).toHaveProperty('lost');
        expect(editAgain(before, a, null, before)).toEqual({ text: 'b : p => q;\n' });
    });
});

describe('any theorem, written any way', () => {
    // The same choices every run.
    let seed = 7;
    const upTo = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const one = <T>(xs: T[]): T => xs[upTo(xs.length)]!;
    const space = () => one([' ', '  ', '\n', '\n  ', ' # note\n', '\n# at the edge\n  ', '\t']);
    const prop = (d = 0): string[] =>
        d > 2 || upTo(3) === 0
            ? [one(['p', 'q', 'r'])]
            : one([
                  () => [...prop(d + 1).flatMap((t, _, a) => (a.length > 1 ? [t] : ['f', t])), '=>', ...prop(d + 1)],
                  () => ['g', '(', ...prop(d + 1), ')', 'p'],
              ])();
    const comments = (t: string) => (t.match(/#.*/g) ?? []).sort();
    const check = (t: string) => {
        const L = load({ '/p/a/M.ul': t }, ['/p/a']);
        expect(L.problems, t).toEqual([]);
        return new Map(L.decls.map((d) => [d.name, d]));
    };

    it('is changed to what was asked, and nothing else is', () => {
        for (let i = 0; i < 300; i++) {
            const eol = one(['\n', '\r\n']);
            const laid = (ts: string[]) => ts.map((t) => t + space()).join('');
            const above = `# Title.\n\nimp : p => p = \\P. P;${one([' ', '\n', '\n\n# About.\n'])}`;
            const below = `${one([' ', ' # beside\n', '\n'])}z : z z;\n`;
            const text = (above + `a${space()}:${space()}${laid(prop())};` + below).replace(/\n/g, eol);
            const was = check(text).get('a')!;
            const s = spanOf(text, was);
            const now = prop().join(' ');
            const out = editDecl(text, was, { ...s.written!, name: 'a', desc: s.desc, prop: now });
            const after = check(out);
            const alone = check(`a : ${now};`).get('a')!.prop;
            expect(after.get('a')!.prop, `${text}\n---\n${now}\n---\n${out}`).toBe(alone);
            expect(after.size).toBe(3);
            expect(comments(out)).toEqual(comments(text));
            expect(out.startsWith(above.replace(/\n/g, eol))).toBe(true);
            expect(out.endsWith(below.replace(/\n/g, eol))).toBe(true);
            expect(editDecl(text, was, { ...s.written!, name: 'a', desc: s.desc })).toBe(text);
            // And back, the proposition is what it was.
            const back = after.get('a')!;
            const again = editDecl(out, back, { ...s.written!, name: 'a', desc: s.desc });
            expect(check(again).get('a')!.prop).toBe(was.prop);
        }
    });
});

describe('names', () => {
    it('of modules come from their paths', () => {
        expect(moduleOfPath('Ethics/Kant.ul')).toBe('Ethics.Kant');
    });
    it('that are close are found', () => {
        expect(editDistance('lies', 'lie')).toBe(1);
        expect(editDistance('kitten', 'sitting')).toBe(3);
    });
});
