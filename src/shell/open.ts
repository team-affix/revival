// Which drafts are on the map: those Revival knows, found as it starts; a folder; and
// the samples.
import { type Draft, NoFolder } from '../model/packages';
import { $, esc } from '../ui/html';
import type { Acts, App } from './page';
import { draftsArea, type Picker } from './picker';
import { forgetDraft, rememberDraft, rememberedDrafts, lastDraft } from './remembered';

/** `write`: starts a theorem in the set being worked in. */
export function createOpen({ host, session, state, nav }: App, picker: Picker, write: () => void) {
    const { addPackages, local, refresh, takeIn, writable } = session;
    const paths = () => [...session.locals.values()].map((f) => f.path);

    /** Says how opening goes: in a pop-up, on the first screen, or under the search. */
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

    /** Whether that is done, for the first time. */
    let ready = false;
    let asked = 0;
    /**
     * Puts every draft Revival knows on the map: those in the drafts folder, and those opened before. One
     * whose folder is gone is left out, and is on the map again once the folder is back. It only reads. Called as Revival starts, and when another drafts folder is chosen.
     */
    async function find() {
        const ask = ++asked;
        const area = draftsArea();
        let noDrafts: string | undefined;
        let inArea: Draft[] = [];
        try {
            if (area) inArea = await host.drafts(area);
        } catch (e) {
            noDrafts = (e as Error).message;
        }
        const remembered = rememberedDrafts();
        const has = new Set(paths());
        const all = [...new Set([...inArea, ...remembered].map((d) => d.path))].filter((p) => !has.has(p));
        const read = await Promise.allSettled(all.map((path) => host.open(path)));
        if (ask !== asked) return; // another drafts folder was chosen meanwhile
        state.noDrafts = noDrafts;
        const here = new Set(paths()); // one may have been opened by hand meanwhile
        const names = read.flatMap((r, i) => {
            const path = all[i]!;
            if (here.has(path)) return [];
            if (r.status === 'fulfilled') return [takeIn(r.value)];
            if (r.reason instanceof NoFolder) {
                // A copy of a sample is cleared away with the other temporary files, and won't be back.
                if (remembered.some((k) => k.path === path && k.sample)) forgetDraft(path);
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

    // ---------- Opening ----------

    /** Opens folders, each beside the others, and works in the first. */
    function show(names: string[], sample = false) {
        for (const n of names) {
            state.opened.add(n);
            rememberDraft(local(n).path, sample ? { sample } : {});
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
    async function pickAndOpen() {
        const dir = await picker.pickDraft();
        if (dir) await openPath(dir);
    }

    const acts: Acts = {
        'open-samples': () => void openSamples(),
        'open-draft': (el) => void openPath(el.dataset.path ?? ''),
        'pick-open': () => void pickAndOpen(),
    };
    return { show, find, ready: () => ready, acts };
}
