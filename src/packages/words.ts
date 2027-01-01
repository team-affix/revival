// What is said of a package's state: whether it is pinned, who uses it, and why it isn't shown. The same words
// wherever a package is shown.
import { esc, plain } from '../ui/html';
import { cidHtml } from './picker';
import type { PackageState } from '../model/packages';
import type { Lacking, ReadState } from './data';

/** A badge: a word or two, and a sentence for its tooltip. */
export interface Badge {
    text: string;
    tip: string;
}

/** Whether a package is pinned in the node (left out while no node says), and which open drafts use it. */
export function badgesOf(pinned: boolean | undefined, drafts: string[]): Badge[] {
    const out: Badge[] = [];
    if (pinned) out.push({ text: 'Pinned', tip: 'Pinned in your IPFS node.' });
    if (drafts.length === 1)
        out.push({
            text: `Used by ${drafts[0]!}`,
            tip: `${drafts[0]!} depends on it.`,
        });
    else if (drafts.length) out.push({ text: `Used by ${drafts.length} drafts`, tip: drafts.join(', ') });
    if (pinned === false)
        out.push({ text: 'Not pinned', tip: 'Your IPFS node may delete it when it collects garbage.' });
    return out;
}

/** That a package isn't here, and why: in its circle's line, its row, and its pop-up. Empty when it is. */
export const stateText = (s: PackageState): string =>
    s.k === 'ok' ? '' : s.k === 'fetching' ? 'Fetching' : `Unavailable: ${s.reason}`;

/** Why something of a package, or a module, isn't shown. */
export type Reason =
    | Lacking
    /** Unilog's message. */
    | { k: 'broken'; message: string }
    /** No package here holds a module of this name, which is imported. */
    | { k: 'nowhere'; name: string }
    /** Only packages it doesn't depend on hold the module. Packages are given by what they are called. */
    | { k: 'elsewhere'; name: string; in: string[] }
    | { k: 'ambiguous'; name: string; in: string[] }
    /** Something is wrong with a module it imports. */
    | { k: 'imports'; name: string; why: Reason };

const someOf = (all: string[]) =>
    all.length > 2 ? `${all.slice(0, 2).join(', ')} and ${all.length - 2} more` : all.join(' and ');

/** Why, in a few words, as HTML: the one place that says it, wherever it shows. */
export function reasonHtml(r: Reason): string {
    const name = 'name' in r ? `<code>${esc(r.name)}</code>` : '';
    if (r.k === 'broken') return `Doesn't check: ${esc(r.message)}`;
    if (r.k === 'nowhere') return `Missing module ${name}`;
    if (r.k === 'elsewhere')
        return `${name} is in ${someOf(r.in.map(esc))}, ${r.in.length === 1 ? 'not a dependency' : 'not dependencies'}`;
    if (r.k === 'ambiguous') return `${name} is in ${r.in.length} packages: ${someOf(r.in.map(esc))}`;
    if (r.k === 'imports') return `Imports ${name}: ${reasonHtml(r.why)}`;
    if (r.k === 'getting') return `Fetching ${someOf(r.needs.map(cidHtml))}`;
    // Those with the same reason together.
    const by = new Map<string, string[]>();
    for (const c of r.needs) by.set(r.why[c] ?? '', [...(by.get(r.why[c] ?? '') ?? []), cidHtml(c)]);
    return [...by].map(([why, cids]) => `${someOf(cids)} unavailable${why && `: ${esc(why)}`}`).join('; ');
}
export const reasonText = (r: Reason): string => plain(reasonHtml(r));

/** Why a package, or part of it, isn't shown, with a button for what can be done. Empty when all of it is. */
export function readLine(s: ReadState, cid: string): string {
    if (s.k === 'ok') return '';
    const why = (s.partly ? 'Part of it: ' : '') + reasonHtml(s.k === 'bad' ? { ...s, k: 'broken' } : s);
    if (s.k === 'bad') return why;
    if (s.k === 'getting') return why;
    return `${why}. <button type="button" class="linkish" data-act="get" data-pkg="${esc(cid)}">Try again</button>`;
}
