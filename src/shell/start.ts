// The first screen: what shows in place of the map while nothing is open. One sentence on what Revival is, then what
// there is to go on with: the drafts in the drafts folder, and the packages the IPFS node keeps. Drawn from plain
// data to an HTML string. Each button says what it does in data-act, and the page does it.
import { shortCid } from '../model/packages';
import { esc } from '../ui/html';

export interface StartDraft {
    name: string;
    path: string;
    /** Its own modules' names. */
    modules: string[];
    /** Why it can't be read, or not all of it. */
    error?: string;
}
export interface StartPackage {
    cid: string;
    /** What it depends on. */
    deps: string[];
    /** Its own modules' names. */
    modules: string[];
}
export interface Start {
    /** The drafts in the drafts folder: none when no drafts folder is chosen yet. */
    drafts: StartDraft[];
    /** Why the drafts folder couldn't be read: it was moved, say. */
    draftsError?: string;
    packages: StartPackage[];
    /** How the IPFS node is: not asked yet, answering, answering without listing what it keeps, or not answering. */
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
const packageRow = (p: StartPackage) =>
    row(
        `data-act="show-pkg" data-pkg="${esc(p.cid)}"`,
        p.cid,
        `<code>${esc(shortCid(p.cid))}</code>`,
        p.modules.join(', ') || 'no modules',
    );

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

function packagesPart(s: Start): string {
    if (s.packages.length) {
        // Those nothing else depends on come first: they are what was packed, or chosen, for its own sake.
        const needed = new Set(s.packages.flatMap((p) => p.deps));
        const first = [...s.packages].sort((a, b) => Number(needed.has(a.cid)) - Number(needed.has(b.cid)));
        const most = first.length > MOST + 1 ? MOST : first.length;
        return (
            `<h2>Packages in your node</h2>${list(first.slice(0, most).map(packageRow))}` +
            (first.length > most
                ? `<button type="button" class="linkish" data-act="all-packages">All ${first.length} packages</button>`
                : '')
        );
    }
    if (s.node === 'asking') return note('Looking in your IPFS node…');
    if (s.node === 'unlisted') return note("Your IPFS node answers, but doesn't let Revival list what it keeps.");
    if (s.node === 'silent')
        return note(
            `No IPFS node answers${s.api ? ` at <code>${esc(s.api)}</code>` : ''}. Start it, and the packages it keeps show here.`,
        );
    return note('Your IPFS node keeps no packages yet.');
}

export function startScreen(s: Start): string {
    // The one filled button is the way in for someone with nothing yet. With drafts, those are.
    const drafts = s.drafts.length > 0;
    const anything = drafts || s.packages.length > 0;
    return (
        `<div class="start"><p class="start-what">Write down what you believe, see what follows from it, and argue with what others believe.</p>` +
        `<div class="start-do"><button type="button" class="${drafts ? 'ghost' : 'primary'}" data-act="new-pkg">New draft</button>` +
        `<button type="button" class="${anything ? 'linkish' : 'ghost'}" data-act="open-samples">Open the samples</button></div>` +
        `<p class="start-note" id="start-status" role="status"></p>` +
        draftsPart(s) +
        packagesPart(s) +
        `</div>`
    );
}
