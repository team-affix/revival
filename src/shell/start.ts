// The first screen: what shows in place of the map while there is no draft and no package to put on it. One sentence on
// what Revival is, then what there is to go on with: the drafts taken off the map, and how the IPFS node is. Drawn from plain
// data to an HTML string. Each button says what it does in data-act, and the page does it.
import { esc } from '../ui/html';

export interface StartDraft {
    name: string;
    path: string;
    /** Its own modules' names. */
    modules: string[];
    /** Why it can't be read, or not all of it. */
    error?: string;
}
export interface Start {
    /** The drafts that were taken off the map. */
    drafts: StartDraft[];
    /** Why the drafts folder couldn't be read: it was moved, say. */
    draftsError?: string;
    /** How the IPFS node is: not asked yet, answering, answering without listing its pins, or not answering. */
    node: 'asking' | 'ok' | 'unlisted' | 'silent';
    /** Where the node is, when that is known. */
    api?: string;
}

/** How many of each are listed at first. */
const MOST = 6;

const row = (act: string, title: string, name: string, about: string, bad = false) =>
    `<li><button type="button" ${act} title="${esc(title)}">${name}<span class="start-about${bad ? ' bad' : ''}">${esc(about)}</span></button></li>`;

const draftRow = (d: StartDraft) => {
    // The whole path is in the tooltip: the row names files as they are in the draft.
    const why = d.error?.replaceAll(`${d.path}/`, '');
    return row(
        `data-act="open-draft" data-path="${esc(d.path)}"`,
        d.path,
        `<b>${esc(d.name)}</b>`,
        why ? `Can't be read: ${why}` : d.modules.join(', ') || 'no modules yet',
        !!why,
    );
};
const list = (rows: string[]) => `<ul>${rows.join('')}</ul>`;
const note = (text: string) => `<p class="start-note">${text}</p>`;

function draftsPart(s: Start): string {
    if (s.draftsError) return `<h2>Your drafts</h2>${note(`Your drafts folder can't be read: ${esc(s.draftsError)}`)}`;
    if (!s.drafts.length) return ''; // New draft is just above
    const rows = s.drafts.map(draftRow);
    // One left over would take no more room than the line that hides it.
    const most = rows.length > MOST + 1 ? MOST : rows.length;
    const rest = rows.slice(most);
    return (
        `<h2>Your drafts</h2>${list(rows.slice(0, most))}` +
        (rest.length ? `<details><summary>${rest.length} more</summary>${list(rest)}</details>` : '')
    );
}

function nodePart(s: Start): string {
    if (s.node === 'asking') return note('Looking in your IPFS node…');
    if (s.node === 'unlisted') return note("Your IPFS node answers, but doesn't let Revival list its pins.");
    if (s.node === 'silent')
        return note(
            `No IPFS node answers${s.api ? ` at <code>${esc(s.api)}</code>` : ''}. Start it, and the packages pinned in it show here.`,
        );
    return note('No packages are pinned in your IPFS node yet.');
}

export function startScreen(s: Start): string {
    // The one filled button is the way in for someone with nothing yet. With drafts, those are.
    const drafts = s.drafts.length > 0;
    return (
        `<div class="start"><p class="start-what">Write down what you believe, see what follows from it, and argue with what others believe.</p>` +
        `<div class="start-do"><button type="button" class="${drafts ? 'ghost' : 'primary'}" data-act="new-pkg">New draft</button>` +
        `<button type="button" class="ghost" data-act="pick-open">Open a draft folder…</button>` +
        `<button type="button" class="${drafts ? 'linkish' : 'ghost'}" data-act="open-samples">Open the samples</button></div>` +
        `<p class="start-note" id="start-status" role="status"></p>` +
        draftsPart(s) +
        nodePart(s) +
        `</div>`
    );
}
