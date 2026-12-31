// What a change does to a tree: whether it breaks something that checked before. A tree can have problems already (a
// stray file, two packages with a module of the same name), and those are no reason to refuse a change to something
// else.
import type { Loaded, Problem } from '../unilog';

/** What a load says of what didn't check. */
type Checked = Pick<Loaded, 'failed'>;

/** Why a change can't be written. */
export interface Caused extends Problem {
    /** The file with the problem. */
    file: string;
    /** The file that doesn't check because of it: `file` itself, or one that imports it. */
    breaks: string;
}

/**
 * The problem a change to one file causes, if any: `before` and `after` are the tree loaded without the change and
 * with it, and `edited` is the file (its path in the tree), which is gone from `after` when it was deleted.
 *
 * The edited file has to check, whatever it did before: Revival doesn't write one that doesn't. So does every file
 * that checked before, so what imports the edited one is never broken by it. A file that already didn't check is let
 * be, even if its problem is a different one now: mending a module can bring out what was wrong further on.
 */
export function causedBy(before: Checked, after: Checked, edited: string): Caused | undefined {
    const broken = [...after.failed].filter(([file]) => file === edited || !before.failed.has(file));
    // The edited file's own problem says the most.
    const [breaks, problem] = broken.find(([file]) => file === edited) ?? broken[0] ?? [];
    return breaks === undefined || !problem ? undefined : { ...problem, file: problem.file ?? breaks, breaks };
}

/**
 * A problem in words, starting with the file it is in. `show` gives a file's path as the person knows it, from its
 * path in the tree.
 */
export function problemText(p: Problem, show: (file: string) => string): string {
    const text = p.message
        .replace(/^\/p\/[^:]+:\d+:\d+: /, '')
        .replace(/\/p\/[^\s:']+\.ul/g, show)
        .replace(/\n {2}/g, '\n');
    return p.file ? `${show(p.file)}${p.line ? `, line ${p.line}` : ''}: ${text}` : text;
}
