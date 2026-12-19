import { describe, expect, it } from 'vitest';
import {
    appendDecl,
    declText,
    editDistance,
    importsOf,
    moduleOfPath,
    replaceSpan,
    spanOf,
    withImport,
} from '../src/model/source';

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
        expect(withImport('# About.\na : p;\n', 'M')).toBe('# About.\nimport M;\n\na : p;\n');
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
