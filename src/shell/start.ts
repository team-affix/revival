// The first screen: what shows in place of the map while there is no draft and no package to put on it. One sentence on
// what Revival is, then what there is to go on with, and how the IPFS node is. Drawn from plain
// data to an HTML string. Each button says what it does in data-act, and the page does it.
import { esc } from '../ui/html';

export interface Start {
    /** Why the drafts folder didn't load: it was moved, say. */
    draftsError?: string;
    /** How the IPFS node is: not asked yet, answering, answering without listing its pins, or not answering. */
    node: 'asking' | 'ok' | 'unlisted' | 'silent';
    /** Where the node is, when that is known. */
    api?: string;
}

const note = (text: string) => `<p class="start-note">${text}</p>`;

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
    return (
        `<div class="start"><p class="start-what">Write down what you believe, see what follows from it, and argue with what others believe.</p>` +
        `<div class="start-do"><button type="button" class="primary" data-act="new-pkg">New draft</button>` +
        `<button type="button" class="ghost" data-act="pick-open">Open a draft folder…</button>` +
        `<button type="button" class="ghost" data-act="open-samples">Open the samples</button></div>` +
        `<p class="start-note" id="start-status" role="status"></p>` +
        (s.draftsError ? note(`Drafts folder: ${esc(s.draftsError)}`) : '') +
        nodePart(s) +
        `</div>`
    );
}
