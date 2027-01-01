// What is said of a package's state: whether it is pinned, who uses it, and why it can't be read. The same words
// wherever a package is shown.
import { esc } from '../ui/html';
import { cidHtml } from './picker';
import type { ReadState } from './data';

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
            tip: `${drafts[0]!} depends on it: a copy is in the draft's folder.`,
        });
    else if (drafts.length) out.push({ text: `Used by ${drafts.length} drafts`, tip: drafts.join(', ') });
    if (pinned === false)
        out.push({ text: 'Not pinned', tip: 'Your IPFS node may delete it when it collects garbage.' });
    return out;
}

/** The packages one can't be read without: the first two of many, and how many more. */
const needsHtml = (needs: string[]) =>
    needs.length > 2
        ? `${needs.slice(0, 2).map(cidHtml).join(', ')} and ${needs.length - 2} more`
        : needs.map(cidHtml).join(' and ');

/** Why a package, or part of it, can't be read, with a button for what can be done. Empty when all of it can. */
export function readLine(s: ReadState, cid: string): string {
    if (s.k === 'ok') return '';
    if (s.k === 'bad') return `${s.partly ? "Part of it doesn't check" : "Doesn't check"}: ${esc(s.message)}`;
    const button = (act: string, text: string) =>
        ` <button type="button" class="linkish" data-act="${act}" data-pkg="${esc(cid)}">${text}</button>`;
    const needs = needsHtml(s.needs);
    if (s.k === 'getting') return `Getting what it needs: ${needs}…${button('pkg-cancel', 'Cancel')}`;
    const cant = `${s.partly ? "Part of it can't be read yet" : "Can't be read yet"}: it needs ${needs}`;
    if (s.k === 'cancelled') return `${cant}.${button('get', 'Get it')}`;
    return `${cant}, ${s.k === 'nonode' ? 'and no IPFS node answers' : "which couldn't be found"}.${button('get', 'Try again')}`;
}
