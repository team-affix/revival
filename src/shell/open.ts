// Opening and closing belief sets: the Open or create panel, a folder, the samples.
import { $, esc } from '../ui/html';
import type { Acts, App } from './page';
import type { Picker } from './picker';

/** `write`: starts a theorem in the set being worked in. */
export function createOpen({ host, session, state, nav, parts }: App, picker: Picker, write: () => void) {
    const { addPackages, refresh, takeIn, titleOf } = session;
    const { dot, nodeLine } = parts;

    /** Says how opening goes: in the Open or create panel, on the first screen, or under the search. */
    const openStatus = (text: string, bad = false) => {
        const panel = document.getElementById('o-status');
        const el = panel ?? document.getElementById('start-status');
        if (!el) {
            // Opened from a search, with something else open: said where the search was.
            $('results').innerHTML = `<p${bad ? ' class="bad"' : ''}>${esc(text)}</p>`;
            $('results').hidden = false;
            return;
        }
        el.className = `${panel ? 'status' : 'start-note'}${bad ? ' bad' : ''}`;
        el.textContent = text;
    };
    /** Opens folders, each as a belief set beside the others, and works in the first. */
    function show(names: string[]) {
        for (const n of names) if (!session.open.includes(n)) session.open.push(n);
        refresh();
        $('results').hidden = true;
        state.form = null;
        document.body.classList.remove('composing');
        nav.activate(names[0]!);
        state.scope = { kind: 'all' };
        state.sel = null;
        state.modSel = null;
        if (state.view !== 'beliefs') nav.setView('beliefs', true);
        else nav.render(true);
        // A draft with nothing in it, as a new one is: there is one thing to do there.
        if (names.length === 1 && session.editable() && !Object.keys(session.files).length) write();
    }
    async function openPath(path: string) {
        openStatus('Opening…');
        try {
            show([takeIn(await host.open(path))]);
        } catch (e) {
            openStatus((e as Error).message, true);
        }
    }
    async function openSamples() {
        openStatus('Opening the samples…');
        try {
            const { folders, pinned } = await host.samples();
            addPackages(pinned);
            show(folders.map(takeIn));
        } catch (e) {
            openStatus((e as Error).message, true);
        }
    }
    const closedRow = (n: string) =>
        `<li><button type="button" data-act="open-pkg" data-pkg="${esc(n)}">${dot(n)}<span>${esc(titleOf(n))}<small>${esc(session.locals.get(n)?.path ?? '')}</small></span></button></li>`;
    const closedSets = () => [...session.locals.keys()].filter((n) => !session.open.includes(n));
    function openOpenPanel() {
        state.form = { mode: 'open' };
        if (state.view !== 'beliefs') nav.setView('beliefs');
        const closed = closedSets();
        $('side').innerHTML = `<div id="form" class="open-panel">
      <div class="side-head"><h2>Open or create</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      <div class="btn-row"><button type="button" class="primary" data-act="pick-open">Open a draft folder…</button><button type="button" class="ghost" data-act="new-pkg">+ New draft</button><button type="button" class="ghost" data-act="open-samples">Open the samples</button></div>
      <p class="status" id="o-status" aria-live="polite"></p>
      ${closed.length ? `<h3>Opened before, now closed</h3><ul class="links">${closed.map(closedRow).join('')}</ul>` : ''}
      ${nodeLine()}</div>`;
        document.querySelector<HTMLElement>('[data-act="pick-open"]')?.focus();
    }

    async function pickAndOpen() {
        const dir = await picker.pickDraft();
        if (dir) await openPath(dir);
    }
    function closeSet(r: string) {
        session.open = session.open.filter((x) => x !== r);
        if (r === session.mine && session.open[0]) nav.activate(session.open[0]);
        if (!session.open.length) {
            // The last one: back to where Revival starts.
            session.clear();
            state.pkgSel = null;
            state.setSel = false;
            state.form = null;
            state.sel = null;
            state.modSel = null;
            state.scope = { kind: 'all' };
            document.body.classList.remove('composing');
        }
        nav.render(true);
    }

    const acts: Acts = {
        'open-ws': openOpenPanel,
        'open-samples': () => void openSamples(),
        'open-draft': (el) => void openPath(el.dataset.path ?? ''),
        'pick-open': () => void pickAndOpen(),
        'close-ws': (el) => closeSet(el.dataset.ws ?? ''),
        'open-pkg': (el) => {
            state.form = null;
            document.body.classList.remove('composing');
            nav.activate(el.dataset.pkg ?? '');
            state.scope = { kind: 'all' };
            nav.setView('beliefs');
            nav.render(true);
        },
    };
    return { show, acts };
}
