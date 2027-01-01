// The footer: whether the IPFS node answers, checked every few seconds, and asking it for its packages.
import type { Search } from './results';
import { $, field } from '../ui/html';
import type { App } from './page';

/** How often the node is asked whether it answers, and for its packages, in milliseconds. */
const PING = 5000;

export function createFooter({ session, nav, parts, packages }: App, results: Search) {
    /** Asks the node for its packages. Then draws Revival again if that changed anything, unless `draw` is false. */
    async function askNode(draw = true) {
        const changed = await session.askNode(packages.onScreen);
        if (changed) results.warm(() => nav.redraw()); // what doesn't check is said once it is known
        if (changed && !$('results').hidden && field('q').value) results.search(field('q').value); // there may be more to find
        for (const el of document.querySelectorAll('.node-line')) el.outerHTML = parts.nodeLine();
        if (draw && changed) nav.redraw();
    }

    let asking = false;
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
        setTimeout(() => void watchNode(), PING);
        // What is in it changes too: another program pins a package, or its garbage collection takes one away.
        // One that is slow to say isn't asked again meanwhile.
        if (asking && !changed) return;
        asking = true;
        await askNode().finally(() => (asking = false));
    }
    return { askNode, watchNode };
}
