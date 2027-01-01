// The first screen, in the window: shown where the map is while there is nothing on it.
// What it says is in start.ts; here it is given what there is, and drawn again as more is found.
import { $ } from '../ui/html';
import type { App } from './page';
import { startScreen } from './start';

export function createStart({ session, state }: App, showing: () => boolean) {
    let drawn = '';

    /** Shows it, or puts it away. */
    function draw() {
        const el = $('start');
        el.hidden = !showing();
        if (el.hidden) el.innerHTML = drawn = '';
        else write();
    }

    function write() {
        const el = $('start');
        const { node } = session;
        const html = startScreen({
            draftsError: state.noDrafts,
            node: !node ? 'asking' : 'unlisted' in node && node.unlisted ? 'unlisted' : node.error ? 'silent' : 'ok',
            api: node?.api,
        });
        if (html === drawn) return;
        // More was found: what was said, what was opened and where the keyboard is stay as they were.
        const said = document.getElementById('start-status');
        const open = !!el.querySelector('details[open]');
        const at = document.activeElement;
        const on = at instanceof HTMLButtonElement && el.contains(at) ? at.dataset : undefined;
        el.innerHTML = drawn = html;
        if (said) $('start-status').replaceWith(said);
        if (open) el.querySelector('details')?.setAttribute('open', '');
        if (on)
            Array.from(el.querySelectorAll('button'))
                .find((b) => b.dataset.act === on.act && b.dataset.path === on.path)
                ?.focus();
    }
    return { draw };
}
