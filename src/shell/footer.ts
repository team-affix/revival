// The footer: whether the IPFS node answers, checked every few seconds, and asking it for its packages.
import type { Search } from './results';
import { $, field } from '../ui/html';
import type { App } from './page';

export function createFooter({ session, nav, parts, packages }: App, results: Search) {
    /** Asks the node for its packages. Then draws Revival again if that changed anything, unless `draw` is false. */
    async function askNode(draw = true) {
        const changed = await session.askNode(packages.onScreen);
        if (changed) results.warm(() => nav.redraw()); // what doesn't check is said once it is known
        if (!$('results').hidden && field('q').value) results.search(field('q').value); // there may be more to find
        for (const el of document.querySelectorAll('.node-line')) el.outerHTML = parts.nodeLine();
        if (changed && !session.node?.error) packages.mayFindNow();
        if (draw && changed) nav.redraw();
    }

    /** The footer: whether the IPFS node answers, and where it is. Why it doesn't is in its tooltip. */
    function drawLink() {
        const { api, version, error } = session.link!;
        const el = $('link');
        const text = !error
            ? `Connected to Kubo ${version} at ${api}`
            : api
              ? `Not connected to Kubo at ${api}`
              : "Can't check the IPFS node";
        el.dataset.state = error ? 'bad' : 'ok';
        el.title = error ?? '';
        if (el.textContent !== text) el.textContent = text; // it is read aloud when it changes, and only then
    }

    /**
     * Checks that the node answers, now and every few seconds. When that changes (it was started or stopped, or dpm
     * was pointed at another), asks it for its packages again.
     */
    async function watchNode() {
        const changed = await session.ping();
        drawLink();
        setTimeout(() => void watchNode(), 5000);
        if (changed) await askNode();
    }
    return { askNode, watchNode };
}
