// A module's source, as Revival reads and writes it: where each theorem is, its description, and edits to it.
import type { Decl } from '../unilog';

/** Where a theorem is in its file, and its parts as written. */
export interface Span {
    /** The first line of its description (0-based), or `start` when it has none. */
    top: number;
    /** Its declaration's first and last lines (0-based). */
    start: number;
    end: number;
    /** Its description: the comment lines touching it, right above it. A comment further up is about something else. */
    desc: string;
    /** Its declaration as written. */
    src: string;
    /** Its proposition and proof as written, or null when it shares its lines with something else. */
    parts: Parts | null;
    /** Its proposition and proof, whether or not it shares its lines: `editDecl` can change those too. */
    written: Parts | null;
}
/** A proposition and proof as written, without the comments in them. Either can be empty. */
export interface Parts {
    /** On one line, however many it is written on: a form's field for it holds one. */
    prop: string;
    proof: string;
}

/** Everything about a theorem that a person can write. */
export interface Written extends Parts {
    name: string;
    desc: string;
}

/** A theorem as Revival shows it: what Unilog says of it, and where it is in its file. */
export type Theorem = Decl & Span;

/** What says which theorem of a file is meant: its name, and the line Unilog has it on (from 1). */
export type Place = Pick<Decl, 'line' | 'name'>;

// ---------- Reading a file's layout ----------

interface Token {
    s: string;
    at: number;
    end: number;
    comment: boolean;
}
/** A declaration in a file: `import M;`, or a theorem. */
interface Statement {
    name: string;
    imports: boolean;
    /** From its first character to just after its `;`. */
    at: number;
    end: number;
    /** The lines (0-based) those are on. */
    first: number;
    last: number;
    /** Whether something other than a comment is before it on its first line, or after it on its last. */
    before: boolean;
    after: boolean;
    /** Its proposition and proof, comments and all, without the `:` and `=` before them; null when it has none. */
    prop: Token[] | null;
    proof: Token[] | null;
}
interface Layout {
    lines: string[];
    /** Where each line starts. */
    starts: number[];
    statements: Statement[];
}

// As Unilog's grammar has them: a comment runs to the end of its line, and `\X Y.` is one token.
const TOKEN = /(#[^\r\n]*)|\s+|=>|\\[\s\w']*\.|[\w'.]+|[^]/g;
function tokens(text: string): Token[] {
    const out: Token[] = [];
    for (const m of text.matchAll(TOKEN))
        if (m[0].trim()) out.push({ s: m[0], at: m.index, end: m.index + m[0].length, comment: !!m[1] });
    return out;
}

function read(text: string): Layout {
    const lines = text.split('\n');
    const starts: number[] = [];
    let at = 0;
    for (const l of lines) {
        starts.push(at);
        at += l.length + 1;
    }
    const statements: Statement[] = [];
    let line = 0;
    const lineAt = (i: number) => {
        while (line + 1 < starts.length && starts[line + 1]! <= i) line++;
        return line;
    };
    let own: Token[] = [];
    let codeEnds = -1; // the last line with code on it so far
    for (const t of tokens(text)) {
        if (t.comment && !own.length) continue; // between declarations
        const on = lineAt(t.at);
        const prev = statements.at(-1);
        if (!own.length && prev && prev.last === on) prev.after = true;
        own.push(t);
        if (t.s !== ';') continue;
        const [head, ...rest] = own;
        const code = (s: string) => rest.findIndex((x) => x.s === s);
        const colon = code(':'),
            equals = code('=');
        const end = rest.length - 1;
        const first = lineOf(starts, head!.at);
        const imports = head!.s === 'import';
        const part = (from: number, to: number) => {
            const ts = rest.slice(from, to);
            return ts.some((x) => !x.comment) ? ts : null;
        };
        statements.push({
            name: imports
                ? rest
                      .filter((x) => !x.comment && x.s !== ';')
                      .map((x) => x.s)
                      .join('')
                : head!.s,
            imports,
            at: head!.at,
            end: t.end,
            first,
            last: on,
            before: codeEnds === first,
            after: false,
            prop: colon < 0 ? null : part(colon + 1, equals < 0 ? end : equals),
            proof: equals < 0 ? null : part(equals + 1, end),
        });
        codeEnds = on;
        own = [];
    }
    return { lines, starts, statements };
}
/** The line a place in a file is on. */
function lineOf(starts: number[], at: number): number {
    let lo = 0,
        hi = starts.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid]! <= at) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}
// A file is asked about once for each theorem in it, and again in every tree it is in: they are kept as they were read.
const recent = new Map<string, Layout>();
function layout(text: string): Layout {
    let l = recent.get(text);
    if (!l) {
        l = read(text);
        if (recent.size >= 500) recent.delete(recent.keys().next().value!);
        recent.set(text, l);
    }
    return l;
}
const find = (l: Layout, d: Place) =>
    l.statements.find((s) => !s.imports && s.name === d.name && s.first === d.line - 1);

const isComment = (line: string | undefined) => line !== undefined && /^\s*#/.test(line);
/** The first line of what describes a declaration: the comment lines touching it. Not below other code on its line. */
function topOf(l: Layout, s: Statement): number {
    let top = s.first;
    if (!s.before) while (top > 0 && isComment(l.lines[top - 1])) top--;
    return top;
}
const uncomment = (line: string) => line.replace(/^\s*# ?/, '').trimEnd();
/** How a file ends its lines. */
const eolOf = (text: string) => (/\r\n/.test(text) ? '\r\n' : '\n');
const withEol = (text: string, eol: string) => text.replace(/\r?\n/g, eol);

/** Tokens as written, without the comments among them. */
function writtenAs(text: string, ts: Token[] | null): string {
    let out = '';
    let prev: Token | undefined;
    for (const t of ts ?? []) {
        if (prev) out += text.slice(prev.end, t.at);
        if (!t.comment) out += t.s;
        prev = t;
    }
    return out.trim();
}
const partsOf = (text: string, s: Statement): Parts => ({
    prop: writtenAs(text, s.prop).replace(/\s*[\r\n]\s*/g, ' '),
    proof: writtenAs(text, s.proof),
});

/** Where a theorem is in its file: its declaration's lines, its description, and its parts as written. */
export function spanOf(text: string, d: Place): Span {
    const l = layout(text);
    const s = find(l, d);
    if (!s) {
        const at = d.line - 1;
        return { top: at, start: at, end: at, desc: '', src: l.lines[at] ?? '', parts: null, written: null };
    }
    const top = topOf(l, s);
    const written = partsOf(text, s);
    return {
        top,
        start: s.first,
        end: s.last,
        desc: l.lines.slice(top, s.first).map(uncomment).join('\n').trim(),
        src: l.lines.slice(s.first, s.last + 1).join('\n'),
        parts: s.before || s.after ? null : written,
        written,
    };
}

const theorems = new WeakMap<Decl, Theorem>();
/**
 * A declaration, with where it is in its file, whose text this is. Unilog gives the same declaration again for a file
 * that hasn't changed, and this gives the same theorem again for it.
 */
export function theoremOf(text: string, d: Decl): Theorem {
    let t = theorems.get(d);
    if (!t) theorems.set(d, (t = { ...d, ...spanOf(text, d) }));
    return t;
}

// ---------- Writing ----------

/** What a person wrote, so that what comes after it isn't taken for part of a comment at its end. */
const closed = (part: string) => (/#[^\n]*$/.test(part) ? `${part}\n` : part);

/** A theorem's source: its description as comment lines, then `name : prop = proof;` (or the parts it has). */
export function declText(name: string, prop: string, proof: string, desc: string): string {
    const lines = desc.trim()
        ? desc
              .trim()
              .split('\n')
              .map((l) => `# ${l}`.trimEnd())
        : [];
    lines.push(`${name}${prop && ` : ${closed(prop)}`}${proof && ` = ${closed(proof)}`};`);
    return lines.join('\n');
}

/** A token as it is compared: the spaces in `\X  Y.` say nothing. */
const said = (t: Token) => t.s.replace(/\s+/g, ' ').replace(/^\\ | (?=\.$)/g, (m) => m.trim());
const codeOf = (ts: Token[] | null) => (ts ?? []).filter((t) => !t.comment);

const sameCode = (a: Token[] | null, b: Token[] | null) => {
    const x = codeOf(a).map(said),
        y = codeOf(b).map(said);
    return x.length === y.length && x.every((s, i) => s === y[i]);
};

/** Where one list starts and stops differing from another: how much they share at the start, and at the end. */
function differ<T>(a: T[], b: T[]): { head: number; tail: number } {
    const most = Math.min(a.length, b.length);
    let head = 0,
        tail = 0;
    while (head < most && a[head] === b[head]) head++;
    while (tail < most - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
    return { head, tail };
}

/**
 * Puts `now` in place of what is between `from` and `to`. The comments that were there stay, after it: someone wrote
 * them, and Revival never drops a comment.
 */
function swap(text: string, from: number, to: number, now: string): string {
    const eol = eolOf(text);
    const comments = tokens(text.slice(from, to)).filter((t) => t.comment);
    let put = withEol(now, eol);
    const word = /[\w'.]/;
    if (put && word.test(text[from - 1] ?? '') && word.test(put[0]!)) put = ` ${put}`;
    if (comments.length) put += comments.map((c) => ` ${c.s}${eol}`).join('');
    else {
        const last = put.at(-1) ?? text[from - 1] ?? '';
        if (word.test(last) && word.test(text[to] ?? '')) put += ' ';
    }
    return text.slice(0, from) + put + text.slice(to);
}

/** Changes a proposition or a proof to `now`: only the part of it that differs. */
function changePart(text: string, was: Token[], now: string): string {
    const a = codeOf(was),
        all = tokens(now),
        b = codeOf(all);
    const { head, tail } = differ(a.map(said), b.map(said));
    if (head === a.length && head === b.length) return text;
    const aEnd = a.length - tail,
        bEnd = b.length - tail;
    // From the end of what is the same, when nothing is taken out or nothing is put in, so that its spaces go with it.
    const gap = aEnd === head || bEnd === head;
    const cut = (ts: Token[], end: number): [number, number] =>
        gap && head > 0
            ? [ts[head - 1]!.end, ts[end - 1]!.end]
            : gap
              ? [ts[0]!.at, ts[end]!.at]
              : [ts[head]!.at, ts[end - 1]!.end];
    const [from, to] = cut(a, aEnd);
    const [x, y] = cut(b, bEnd);
    return swap(text, from, to, closed(now.slice(x, y)));
}

const describe = (desc: string) => {
    const t = desc.replace(/\r/g, '').trim();
    return t ? t.split('\n').map((l) => l.trimEnd()) : [];
};

/** Changes the comment lines that describe a declaration: only those that differ. */
function changeDesc(text: string, s: Statement, desc: string): string {
    const l = layout(text);
    const eol = eolOf(text);
    const top = topOf(l, s);
    const was = l.lines.slice(top, s.first).map(uncomment);
    // Empty comment lines above or below what it says are not part of it: they stay, unless it all goes.
    let lo = 0,
        hi = was.length;
    while (lo < hi && !was[lo]) lo++;
    while (hi > lo && !was[hi - 1]) hi--;
    const old = was.slice(lo, hi);
    if (old[0]) old[0] = old[0].trimStart();
    const now = describe(desc);
    const { head, tail } = differ(old, now);
    if (head === old.length && head === now.length) return text;
    const indent = /^\s*/.exec(l.lines[top]!)![0];
    const lines = now.slice(head, now.length - tail).map((x) => `${indent}${`# ${x}`.trimEnd()}${eol}`);
    if (s.before) {
        // It has other code before it on its line: a description needs lines of its own.
        const from = text.slice(0, s.at).trimEnd().length;
        return text.slice(0, from) + eol + lines.map((x) => x.trimStart()).join('') + text.slice(s.at);
    }
    const from = now.length ? top + lo + head : top;
    const to = now.length ? top + hi - tail : s.first;
    return text.slice(0, l.starts[from]) + lines.join('') + text.slice(l.starts[to]);
}

/**
 * A file with one theorem changed to say `now`, or taken out when `now` is null. Only what differs is written: the
 * rest of the theorem, and of the file, stays as it is to the letter, comments, spaces and line ends included. A
 * theorem taken out takes with it only the comment touching it. Throws if the theorem isn't there.
 */
export function editDecl(file: string, d: Place, now: Written | null): string {
    const s = find(layout(file), d);
    if (!s) throw new Error(`${d.name} isn't on line ${d.line} of the file`);
    if (!now) return without(file, s);
    let text = file;
    // Each change is after the declaration's start, so it is found again by where it starts.
    const again = () => layout(text).statements.find((x) => x.at === s.at)!;
    const headEnd = s.at + s.name.length;
    const endOf = (ts: Token[] | null) => codeOf(ts).at(-1)?.end;
    const prop = now.prop.trim(),
        proof = now.proof.trim();
    if (proof && s.proof) text = changePart(text, s.proof, proof);
    else if (proof) text = swap(text, endOf(s.prop) ?? headEnd, endOf(s.prop) ?? headEnd, ` = ${closed(proof)}`);
    else if (s.proof) text = swap(text, endOf(s.prop) ?? headEnd, endOf(s.proof)!, '');
    if (prop && s.prop) text = changePart(text, again().prop!, prop);
    else if (prop) text = swap(text, headEnd, headEnd, ` : ${closed(prop)}`);
    else if (s.prop) text = swap(text, headEnd, endOf(again().prop)!, '');
    text = text.slice(0, s.at) + now.name + text.slice(headEnd);
    return changeDesc(text, again(), now.desc);
}

/** A file without one of its declarations, and the comment touching it. */
function without(file: string, s: Statement): string {
    const l = layout(file);
    const top = topOf(l, s);
    if (!s.before && !s.after) return replaceSpan(file, { top, end: s.last }, null);
    const space = (from: number) => from + /^[^\S\r\n]*/.exec(file.slice(from))![0].length;
    if (s.before) return file.slice(0, file.slice(0, s.at).replace(/[^\S\r\n]+$/, '').length) + file.slice(s.end);
    return file.slice(0, l.starts[top]) + file.slice(space(s.end));
}

// ---------- A file that changed on disk ----------

/** A theorem in a file that changed, or why it can't be told which it is now. */
export type Found = { at: Place } | { lost: string };

/**
 * Finds a theorem of `before` again in `after`, the same file as it is now: by its name, or, if that is gone, by what
 * it says. Never by its line: the theorem there now can be another one.
 */
export function findAgain(before: string, d: Place, after: string): Found {
    const was = find(layout(before), d);
    if (!was) return { lost: `${d.name} isn't in the file Revival read.` };
    const theorems = (l: Layout) => l.statements.filter((s) => !s.imports);
    const same = (s: Statement) => sameCode(s.prop, was.prop) && sameCode(s.proof, was.proof);
    const at = (s: Statement): Found => ({ at: { name: s.name, line: s.first + 1 } });
    const now = theorems(layout(after));
    const named = now.filter((s) => s.name === d.name);
    if (named.length === 1) return at(named[0]!);
    if (named.length) {
        const alike = named.filter(same);
        return alike.length === 1
            ? at(alike[0]!)
            : { lost: `The file now has ${named.length} theorems named ${d.name}.` };
    }
    // Renamed: a name the file didn't have, saying just what it said.
    const old = new Set(theorems(layout(before)).map((s) => s.name));
    const renamed = now.filter((s) => !old.has(s.name) && same(s));
    if (renamed.length === 1) return at(renamed[0]!);
    return { lost: `${d.name} is no longer in the file, or can't be made out in it.` };
}

/**
 * Makes an edit of a theorem in `before` to the same file as it is now, `after`: what the person changed is changed
 * there, and what they left as it was stays as the file has it. `now` is null to take the theorem out. When it can't
 * be done without undoing what someone else did, says why instead.
 */
export function editAgain(
    before: string,
    d: Place,
    now: Written | null,
    after: string,
): { text: string } | { lost: string } {
    const found = findAgain(before, d, after);
    if ('lost' in found) return found;
    const was = spanOf(before, d),
        is = spanOf(after, found.at);
    const code = (a: string, b: string) => sameCode(tokens(a), tokens(b));
    const words = (a: string, b: string) => describe(a).join('\n') === describe(b).join('\n');
    const fields: { key: keyof Written; what: string; was: string; is: string; same: typeof code }[] = [
        { key: 'name', what: 'name', was: d.name, is: found.at.name, same: (a, b) => a === b },
        { key: 'prop', what: 'proposition', was: was.written!.prop, is: is.written!.prop, same: code },
        { key: 'proof', what: 'proof', was: was.written!.proof, is: is.written!.proof, same: code },
        { key: 'desc', what: 'description', was: was.desc, is: is.desc, same: words },
    ];
    const put: Written = { name: found.at.name, ...is.written!, desc: is.desc };
    for (const f of fields) {
        const theirs = !f.same(f.was, f.is);
        if (!now) {
            if (theirs) return { lost: `Its ${f.what} changed on disk since you chose to delete it.` };
        } else if (!f.same(f.was, now[f.key])) {
            if (theirs && !f.same(f.is, now[f.key]))
                return { lost: `Its ${f.what} changed on disk too: it is now “${f.is}”.` };
            put[f.key] = now[f.key];
        }
    }
    return { text: editDecl(after, found.at, now && put) };
}

/** The modules a file imports. */
export const importsOf = (text: string): string[] =>
    layout(text)
        .statements.filter((s) => s.imports)
        .map((s) => s.name);

/**
 * Adds `import m;` to a module, after its other imports (Unilog wants them before declarations). Without any, it goes
 * above the first theorem and its description. A module that imports it already stays as it is.
 */
export function withImport(text: string, m: string): string {
    const l = layout(text);
    const eol = eolOf(text);
    const imports = l.statements.filter((s) => s.imports);
    if (imports.some((s) => s.name === m)) return text;
    const last = imports.at(-1);
    if (last?.after) return `${text.slice(0, last.end)} import ${m};${text.slice(last.end)}`;
    const lines = text.split('\n');
    // A line keeps the \r before its \n: one put in needs it too, and so does one that was the file's last.
    const cr = eol === '\r\n' ? '\r' : '';
    if (last) {
        const end = last.last === lines.length - 1;
        if (end) lines[last.last] += cr;
        lines.splice(last.last + 1, 0, `import ${m};${end ? '' : cr}`);
        return lines.join('\n');
    }
    const first = l.statements[0];
    if (first) lines.splice(topOf(l, first), 0, `import ${m};${cr}`, cr);
    else return appendDecl(text, `import ${m};`);
    return lines.join('\n');
}

/**
 * A file with one theorem's lines (its description and declaration, `span`) replaced by `text`, or removed when
 * `text` is null. To change a theorem, `editDecl` keeps what this would drop: the comments beside it and inside it.
 */
export function replaceSpan(file: string, span: Pick<Span, 'top' | 'end'>, text: string | null): string {
    const lines = file.split('\n');
    const blank = (i: number) => lines[i] !== undefined && !lines[i].trim();
    if (text === null) {
        lines.splice(span.top, span.end - span.top + 1);
        // It leaves one blank line where it had one on each side, and none at the top of the file.
        if (lines.length > 1 && blank(span.top) && (span.top === 0 || blank(span.top - 1))) lines.splice(span.top, 1);
    } else {
        const cr = lines[span.end]?.endsWith('\r') ? '\r' : '';
        lines.splice(span.top, span.end - span.top + 1, ...(withEol(text, eolOf(file)) + cr).split('\n'));
    }
    return lines.join('\n');
}

/**
 * A file with a theorem added at the end. A blank line goes before it when it starts with a description, or when the
 * file ends with a comment, which would otherwise become its description.
 */
export function appendDecl(file: string, text: string): string {
    const eol = eolOf(file);
    const put = withEol(text, eol) + eol;
    const kept = file.trimEnd();
    if (!kept) return put;
    const apart = text.startsWith('#') || isComment(kept.slice(kept.lastIndexOf('\n') + 1));
    return kept + eol + (apart ? eol : '') + put;
}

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
