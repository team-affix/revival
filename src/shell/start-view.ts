// The first screen, in the window: shown on the Theorems page while nothing is open and no package is being looked at,
// and where the map is while there is nothing on it.
// What it says is in start.ts; here it is given what there is, and drawn again as more is found.
import { $ } from '../ui/html';
import type { App } from './page';
import { draftsArea } from './picker';
import { startScreen, type Start } from './start';

export function createStart({ host, session, state }: App, mapEmpty?: () => boolean) {
    // The drafts in the drafts folder, as last listed: which folder that was, what is in it, or why it can't be read.
    let listed: { area: string; drafts: Start['drafts']; error?: string } = { area: '', drafts: [] };
    let drawn = '';

    const showing = () =>
        mapEmpty ? mapEmpty() : state.view === 'beliefs' && !session.mine && state.scope.kind !== 'browse';

    /** Lists the drafts folder again. An answer about a folder that is no longer the drafts folder is dropped. */
    async function list(area: string) {
        let now: typeof listed;
        try {
            now = { area, drafts: await host.drafts(area) };
        } catch (e) {
            now = { area, drafts: [], error: (e as Error).message };
        }
        if (listed.area !== area) return;
        listed = now;
        if (showing()) write();
    }

    /** Shows it, or puts it away. The drafts are listed again each time it comes back, or their folder changes. */
    function draw() {
        const el = $('start');
        const was = !el.hidden;
        el.hidden = !showing();
        if (el.hidden) {
            el.innerHTML = drawn = '';
            return;
        }
        const area = draftsArea();
        const other = area !== listed.area;
        if (other) listed = { area, drafts: [] };
        write();
        if (area && (other || !was)) void list(area);
    }

    function write() {
        const el = $('start');
        const { node } = session;
        const html = startScreen({
            drafts: listed.drafts,
            draftsError: listed.error,
            packages: (node?.packages ?? []).map(({ cid, deps }) => ({ cid, deps, modules: session.modulesOf(cid) })),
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
                .find((b) => b.dataset.act === on.act && b.dataset.path === on.path && b.dataset.pkg === on.pkg)
                ?.focus();
    }
    /** The drafts in the drafts folder, as last listed. */
    const drafts = () => listed.drafts;
    return { draw, drafts };
}
