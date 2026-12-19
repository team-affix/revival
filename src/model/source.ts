// A module's source, as Revival reads and writes it: where each theorem is, its description, and edits to it.
import type { Decl } from '../unilog';

/** Where a theorem is in its file, and its parts as written. */
export interface Span {
    /** The first line of its description (0-based), or `start` when it has none. */
    top: number;
    /** Its declaration's first and last lines (0-based). */
    start: number;
    end: number;
    /** Its description: the comment lines right above it. */
    desc: string;
    /** Its declaration as written. */
    src: string;
    /** Its proposition and proof as written, or null when Revival can't edit it on its own. */
    parts: { prop: string; proof: string } | null;
}

/** A theorem as Revival shows it: what Unilog says of it, and where it is in its file. */
export type Theorem = Decl & Span;

/**
 * Where a theorem is in its file: its declaration's lines, the comment lines right above it (its description),
 * and its parts as written. Revival edits a theorem by replacing exactly these lines.
 */
export function spanOf(text: string, d: Pick<Decl, 'line' | 'name'>): Span {
    const lines = text.split('\n');
    const at = (i: number) => lines[i] ?? '';
    const start = d.line - 1;
    let end = start;
    while (end < lines.length - 1 && !at(end).replace(/#.*/, '').includes(';')) end++;
    // Its description: every comment line between the code above it (the previous theorem, or the imports) and
    // the theorem itself, however many there are. Blank lines between comments separate paragraphs.
    let top = start;
    while (top > 0 && (/^\s*#/.test(at(top - 1)) || !at(top - 1).trim())) top--;
    while (top < start && !at(top).trim()) top++;
    const desc = lines
        .slice(top, start)
        .map((l) => (l.trim() ? l.replace(/^\s*# ?/, '') : ''))
        .join('\n')
        .trim();
    const src = lines.slice(start, end + 1).join('\n');
    const code = src.replace(/#.*$/gm, '').trim();
    const m = /^([a-z0-9][\w']*)\s*(?::\s*([\s\S]*?))?\s*(?:=(?!>)\s*([\s\S]*?))?\s*;$/.exec(code);
    const editable = !!m && m[1] === d.name && code.indexOf(';') === code.length - 1;
    return { top, start, end, desc, src, parts: m && editable ? { prop: m[2] || '', proof: m[3] || '' } : null };
}

/** A theorem's source: its description as comment lines, then `name : prop = proof;` (or the parts it has). */
export function declText(name: string, prop: string, proof: string, desc: string): string {
    const lines = desc.trim()
        ? desc
              .trim()
              .split('\n')
              .map((l) => `# ${l.trim()}`.trimEnd())
        : [];
    lines.push(prop && proof ? `${name} : ${prop} = ${proof};` : prop ? `${name} : ${prop};` : `${name} = ${proof};`);
    return lines.join('\n');
}

/** The modules a file imports. */
export const importsOf = (text: string): string[] =>
    [...text.matchAll(/^\s*import\s+([\w.]+)\s*;/gm)].map((m) => m[1] ?? '');

/** Adds `import m;` to a module, after its other imports (Unilog wants them before declarations). */
export function withImport(text: string, m: string): string {
    const lines = text.split('\n');
    let at = -1;
    lines.forEach((l, i) => {
        if (/^\s*import\s/.test(l)) at = i;
    });
    if (at >= 0) lines.splice(at + 1, 0, `import ${m};`);
    else {
        const first = lines.findIndex((l) => l.trim() && !/^\s*#/.test(l));
        lines.splice(first < 0 ? lines.length : first, 0, `import ${m};`, '');
    }
    return lines.join('\n');
}

/**
 * A file with one theorem's lines (its description and declaration, `span`) replaced by `text`, or removed when
 * `text` is null.
 */
export function replaceSpan(file: string, span: Pick<Span, 'top' | 'end'>, text: string | null): string {
    const lines = file.split('\n');
    if (text === null) {
        lines.splice(span.top, span.end - span.top + 1);
        if (span.top > 0 && (lines[span.top - 1] ?? '').trim() === '' && (lines[span.top] ?? '').trim() === '')
            lines.splice(span.top - 1, 1);
    } else lines.splice(span.top, span.end - span.top + 1, ...text.split('\n'));
    return lines.join('\n');
}

/** A file with a theorem added at the end, a blank line before it when it starts with a description. */
export const appendDecl = (file: string, text: string): string =>
    file.replace(/\s*$/, '\n') + (text.startsWith('#') ? '\n' : '') + text + '\n';

/** A module's name, from its file's path in its package: Ethics/Kant.ul is Ethics.Kant. */
export const moduleOfPath = (f: string): string => f.replace(/\.ul$/, '').split('/').join('.');

/** How many single-letter edits turn one word into another. */
export function editDistance(a: string, b: string): number {
    const m = a.length,
        n = b.length;
    const d = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array<number>(n).fill(0)]);
    const row0 = d[0]!;
    for (let j = 1; j <= n; j++) row0[j] = j;
    for (let i = 1; i <= m; i++) {
        const row = d[i]!,
            prev = d[i - 1]!;
        for (let j = 1; j <= n; j++)
            row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return d[m]![n]!;
}
