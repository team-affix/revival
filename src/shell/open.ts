// Which drafts are on the map: those Revival knows, found as it starts; the Open or create panel, a folder, the samples;
// and taking one off.
import { $, esc } from '../ui/html';
import type { Acts, App } from './page';
import { draftsArea, type Picker } from './picker';
import { forgetDraft, rememberDraft, rememberedDrafts, lastDraft } from './remembered';
import type { StartDraft } from './start';

/** `write`: starts a theorem in the set being worked in. */
export function createOpen({ host, session, state, nav, parts }: App, picker: Picker, write: () => void) {
    const { addPackages, isLocal, local, refresh, takeIn, writable } = session;
    const { nodeLine } = parts;
    const paths = () => [...session.locals.values()].map((f) => f.path);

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

    // ---------- Finding them ----------

    /** The drafts in the drafts folder, as last listed. */
    let listed: StartDraft[] = [];
    /** Whether that is done, for the first time. */
    let ready = false;
    let asked = 0;
    /**
     * Puts every draft Revival knows on the map: those in the drafts folder, and those opened before, but for those
     * taken off it. It only reads. Called as Revival starts, and when another drafts folder is chosen.
     */
    async function find() {
        const ask = ++asked;
        const area = draftsArea();
        let noDrafts: string | undefined;
        let inArea: StartDraft[] = [];
        try {
            if (area) inArea = await host.drafts(area);
        } catch (e) {
            noDrafts = (e as Error).message;
        }
        const remembered = rememberedDrafts();
        const off = new Set([...remembered.filter((k) => k.off).map((k) => k.path), ...paths()]);
        const all = [...new Set([...inArea, ...remembered].map((d) => d.path))].filter((p) => !off.has(p));
        const read = await Promise.allSettled(all.map((path) => host.open(path)));
        if (ask !== asked) return; // another drafts folder was chosen meanwhile
        listed = inArea;
        state.noDrafts = noDrafts;
        const here = new Set(paths()); // one may have been opened by hand meanwhile
        const names = read.flatMap((r, i) => {
            const path = all[i]!;
            if (here.has(path)) return [];
            if (r.status === 'fulfilled') return [takeIn(r.value)];
            if (remembered.some((k) => k.path === path && k.sample)) {
                forgetDraft(path); // a copy of a sample, cleared away with the other temporary files
                return [];
            }
            const why = (r.reason as Error).message;
            const name = path.split(/[\\/]/).pop() || path;
            return [takeIn({ folder: { name, path, deps: [], files: {}, lost: why }, packages: [] })];
        });
        session.open.push(...names.filter((n) => !session.open.includes(n)));
        const usable = writable();
        // One alone is opened. Of several, each is a closed box: nothing in them is loaded until it is asked for.
        if (names.length === 1 && usable.length === 1 && !ready) state.opened.add(names[0]!);
        if (!session.mine && usable.length)
            session.work(usable.find((n) => local(n).path === lastDraft()) ?? usable[0]!, true);
        ready = true;
        nav.redraw(true);
    }
    /** The drafts Revival knows that aren't on the map: taken off it, or never there. */
    function away(): StartDraft[] {
        const on = new Set(session.open.filter(isLocal).map((n) => local(n).path));
        const out = new Map<string, StartDraft>();
        const add = (d: StartDraft) => !on.has(d.path) && !out.has(d.path) && out.set(d.path, d);
        for (const f of session.locals.values())
            add({ name: f.name, path: f.path, modules: session.modulesOf(f.name), error: f.lost });
        listed.forEach(add);
        for (const { path, off } of rememberedDrafts())
            if (off) add({ name: path.split(/[\\/]/).pop() || path, path, modules: [] });
        return [...out.values()];
    }

    // ---------- Opening and closing ----------

    /** Opens folders, each as a belief set beside the others, and works in the first. */
    function show(names: string[], sample = false) {
        for (const n of names) {
            state.opened.add(n);
            rememberDraft(local(n).path, { off: false, ...(sample ? { sample } : {}) });
        }
        for (const n of names) if (!session.open.includes(n)) session.open.push(n);
        refresh();
        $('results').hidden = true;
        nav.putFormAway();
        nav.activate(names[0]!);
        state.scope = { kind: 'all' };
        state.sel = null;
        nav.render(true);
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
            // The copies made before, while they are there: what was written in them is in them.
            const had = rememberedDrafts().filter((k) => k.sample);
            const again = await Promise.allSettled(had.map((k) => host.open(k.path)));
            const there = again.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
            if (there.length && there.length === had.length) return show(there.map(takeIn), true);
            again.forEach((r, i) => r.status === 'rejected' && forgetDraft(had[i]!.path));
            const { folders, pinned } = await host.samples();
            addPackages(pinned);
            show(folders.map(takeIn), true);
        } catch (e) {
            openStatus((e as Error).message, true);
        }
    }
    const awayRow = (d: StartDraft) =>
        `<li><button type="button" data-act="open-draft" data-path="${esc(d.path)}"><span>${esc(d.name)}<small>${esc(d.path)}</small></span></button></li>`;
    function openOpenPanel() {
        nav.putFormAway();
        state.form = { mode: 'open' };
        nav.render();
        const off = away();
        $('side').innerHTML = `<div id="form" class="open-panel">
      <div class="side-head"><h2>Open or create</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      <div class="btn-row"><button type="button" class="primary" data-act="pick-open">Open a draft folder…</button><button type="button" class="ghost" data-act="new-pkg">+ New draft</button><button type="button" class="ghost" data-act="open-samples">Open the samples</button></div>
      <p class="status" id="o-status" aria-live="polite"></p>
      ${off.length ? `<h3>Not on the map</h3><ul class="links">${off.map(awayRow).join('')}</ul>` : ''}
      ${nodeLine()}</div>`;
        document.querySelector<HTMLElement>('[data-act="pick-open"]')?.focus();
    }

    async function pickAndOpen() {
        const dir = await picker.pickDraft();
        if (dir) await openPath(dir);
    }
    /** Takes a draft off the map, until it is opened again. Nothing on disk changes. */
    function closeSet(r: string) {
        nav.putFormAway();
        rememberDraft(local(r).path, { off: true });
        state.opened.delete(r);
        session.open = session.open.filter((x) => x !== r);
        const [next] = writable();
        if (r === session.mine && next) nav.activate(next);
        if (!next) {
            // That was the last one to write in.
            session.clear();
            state.pkgSel = null;
            state.sel = null;
            state.modSel = null;
            state.scope = { kind: 'all' };
        }
        nav.render(true);
    }

    const acts: Acts = {
        'open-ws': openOpenPanel,
        'open-samples': () => void openSamples(),
        'open-draft': (el) => void openPath(el.dataset.path ?? ''),
        'pick-open': () => void pickAndOpen(),
        'close-ws': (el) => closeSet(el.dataset.ws ?? ''),
    };
    return { show, find, away, ready: () => ready, acts };
}
