// Revival's window: it makes the session and its parts, and sends each click and key to the part it belongs to.
// Everything about a theorem (whether it checks, axiom or inference, what it proves, what it rests on) comes from
// Unilog; the map (src/map/) shows it, and the pop-ups and forms say more of it and edit it.
import { createMapPage, type MapPage } from '../map/page';
import type { Host } from '../model/packages';
import { createModulesView } from '../modules/view';
import { createPackagesData } from '../packages/data';
import { createPackagesForms } from '../packages/forms';
import { createPackagesView } from '../packages/view';
import { createSession } from '../session/session';
import { createTheoremsData } from '../theorems/data';
import { createTheoremsPage } from '../theorems/page';
import { $, field } from '../ui/html';
import { createFooter } from './footer';
import { createOpen } from './open';
import type { Acts, App, Nav } from './page';
import { createParts } from './parts';
import { createPicker } from './picker';
import { createPopups } from './popups';
import { setLastDraft } from './remembered';
import { createResults } from './results';
import { createStart } from './start-view';
import { createState } from './state';

export function startApp(host: Host): void {
    const state = createState();
    // The parts below need each other: what is made first calls what is made later only once everything is.
    const nav: Nav = {
        go: (to) => map.go(to),
        render,
        redraw,
        activate(r) {
            if (r !== session.mine) nav.putFormAway(); // it writes to the set it was opened in
            if (session.isLocal(r)) setLastDraft(session.local(r).path);
            if (!session.work(r)) return;
            state.sel = null;
            state.scope = { kind: 'all' };
        },
        show: (names) => opening.show(names),
        askNode: (draw) => footer.askNode(draw),
        putFormAway: () => theorems.forms.putAway(),
        findDrafts: () => void opening.find(),
    };
    const session = createSession(host, (p) => parts.banner(p));
    const packages = createPackagesData(host, session, state, nav);
    const parts = createParts(session, packages);
    const app: App = { host, session, state, nav, parts, packages };
    const picker = createPicker(host);
    const data = createTheoremsData(session, state);

    const theorems = createTheoremsPage(app, data);
    const modules = createModulesView(app);
    const packagePop = createPackagesView(app);
    const packagesForms = createPackagesForms(app, picker, packagePop);
    const map: MapPage = createMapPage(app, data, {
        theorem: theorems.renderSide,
        module: modules.choose,
        redrawModule: modules.renderSide,
        package: packagePop.choose,
        redrawPackage: packagePop.renderSide,
        intoProof: theorems.forms.intoProof,
        start: () => start.draw(),
        formDrawn: theorems.forms.drawn,
    });

    const opening = createOpen(app, picker, theorems.forms.openNew);
    // Until it is known what there is, nothing says that there is nothing.
    let settled = false;
    const nothing = () => map.empty() && settled && opening.ready();
    const start = createStart(app, nothing, opening.away);
    const results = createResults(app, data.writing, opening.away, map.modules);
    const footer = createFooter(app, results);
    const { pops, shown } = createPopups(app, theorems.alsoPops, map);
    const acts: Acts = {
        ...opening.acts,
        ...results.acts,
        ...theorems.acts,
        ...modules.acts,
        ...packagePop.acts,
        ...packagesForms.acts,
        ...map.acts,
        cancel: () => {
            theorems.forms.closeForm();
            nav.redraw(); // a drafts folder may have been chosen in the form
        },
    };

    function render(fit = false) {
        document.body.classList.toggle('nothing-open', !session.mine);
        $('new-btn').title = session.mine ? '' : 'Theorems are written in a draft: this starts one';
        map.render(fit);
    }
    /** + New theorem. With nothing open it starts a draft to write in: on the package looked at, if there is one. */
    function newTheorem() {
        if (session.mine) return theorems.forms.openNew();
        if (state.form?.mode === 'package') return field('k-name').focus(); // what was typed stays
        const btn = $('new-btn');
        if (state.scope.kind === 'browse') btn.dataset.dep = state.scope.name;
        else delete btn.dataset.dep;
        acts['new-pkg']!(btn);
    }
    function redraw(fit = false) {
        // A form stays as it is, in a package's pop-up too (a rebase, a draft from a package): only the map is drawn.
        if (state.form || document.querySelector('#pside form')) map.drawUnder();
        else render(fit);
    }

    document.addEventListener('click', (e) => {
        const target = e.target instanceof Element ? e.target : null;
        if (e.detail > 0) cameFrom = null; // the mouse took over
        const t = target?.closest<HTMLButtonElement>('button');
        if (!t) {
            if (!target?.closest('.search')) $('results').hidden = true;
            return;
        }
        const { dataset } = t;
        if (dataset.copy !== undefined) {
            const copy = dataset.copy;
            navigator.clipboard?.writeText(copy).then(
                () => {
                    const was = t.textContent;
                    t.textContent = 'Copied';
                    setTimeout(() => {
                        t.textContent = was;
                    }, 1200);
                },
                () => undefined, // No clipboard: nothing to say.
            );
            return;
        }
        if (t.closest('#results')) {
            $('results').hidden = true;
            field('q').value = '';
            if (dataset.key) nav.go({ view: 'theorems', pkg: dataset.pkg ?? '', key: dataset.key });
            else if (dataset.act) acts[dataset.act]?.(t);
            if (e.detail === 0) enterPop($('q')); // chosen with Enter
            return;
        }
        // A button in the pop-up of one of several theorems acts on that theorem: it becomes the one clicked last.
        const of = t.closest<HTMLElement>('.also-pop')?.dataset.key;
        if (of && dataset.act && dataset.act !== 'unchoose') map.pickLast(of);
        if (dataset.act) {
            acts[dataset.act]?.(t);
            if (dataset.act === 'box-pick' && e.detail === 0) enterPop(t);
            return;
        }
        if (!map.click(t)) theorems.click(t);
    });
    // What was chosen with the keyboard, on the map or in the search: the pop-up takes the keyboard, and Escape gives it
    // back, to what was chosen on the map.
    let cameFrom: { el: Element; id?: string } | null = null;
    function enterPop(from: Element) {
        // The pop-up shows itself once it has something in it, just after this, and takes the keyboard before anything
        // else is pressed: any later, it would take it from what was gone to since.
        queueMicrotask(() => {
            const pop = pops.find(shown);
            // What a search found is on the map now, and the search is put away.
            const el = from === $('q') ? map.beside(state.sel ?? undefined) : from;
            if (from === $('q')) $('q').blur();
            if (!pop || state.form) return;
            if (el) cameFrom = { el, id: el.closest<HTMLElement>('[data-box]')?.dataset.box };
            pop.focus();
        });
    }
    function leavePop() {
        if (!cameFrom) return;
        const { el, id } = cameFrom;
        cameFrom = null;
        // The map may have been drawn again since.
        const back = el.isConnected
            ? el
            : id && document.querySelector(`#mapview [data-act="box-pick"][data-box="${CSS.escape(id)}"]`);
        if (back instanceof HTMLElement) back.focus();
    }
    for (const pop of pops) pop.tabIndex = -1;
    /** Whether a key starts a search: a letter or a sign, pressed where nothing else takes it. */
    function typing(e: KeyboardEvent): boolean {
        if (e.defaultPrevented || e.isComposing || e.metaKey) return false;
        // AltGr writes letters too, and counts as Ctrl and Alt on Windows.
        if ((e.ctrlKey || e.altKey) && !e.getModifierState('AltGraph')) return false;
        if (e.key === ' ' || ([...e.key].length !== 1 && e.key !== 'Dead')) return false;
        if (document.getElementById('picker') || document.getElementById('menu')?.checkVisibility()) return false;
        const at = e.target instanceof HTMLElement ? e.target : null;
        const field = 'textarea, select, input:not([type="checkbox"], [type="radio"], [type="button"])';
        return !at?.isContentEditable && !at?.matches(field);
    }
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            field('q').select();
        }
        // The letter goes in the search, as it has the keyboard by then.
        if (typing(e)) field('q').select();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.form) {
            e.preventDefault();
            theorems.saveNow();
        }
        if (e.target === $('q') && results.key(e)) return;
        // On the map, Enter is a click (box-pick), but not with a key held: then the map adds the theorem itself.
        const adds = (e.key === 'Enter' || e.key === ' ') && (e.shiftKey || e.ctrlKey || e.metaKey);
        if (adds && e.target instanceof Element && e.target.matches('.map-th')) enterPop(e.target);
        if (e.key === 'Escape') {
            $('results').hidden = true;
            if (e.target === $('q')) {
                field('q').value = '';
                $('q').blur();
                return;
            }
            $('tip').hidden = true;
            // Puts away what a pop-up shows, but never a form in it.
            const pop = pops.find(shown);
            if (!pop || state.form || pop.querySelector('form')) return;
            map.close();
            leavePop();
        }
    });

    $('new-btn').addEventListener('click', newTheorem);
    field('q').addEventListener('input', (e) => results.search((e.target as HTMLInputElement).value));
    field('q').addEventListener('focus', (e) => results.search((e.target as HTMLInputElement).value));

    // A file changed on disk, in an opened folder: it is read again, and shown. Revival's own writes come back
    // this way too, once they have been read already: then nothing has changed, and nothing is drawn again.
    host.watch((path) => {
        if (![...session.locals.values()].some((f) => f.path === path)) return;
        session.reread(path).then(
            (changed) => changed && render(),
            () => undefined, // Gone, or not a package folder any more: what is open stays as it was.
        );
    });
    render();
    const settle = () => {
        settled = true;
        start.draw();
    };
    // The drafts are on the map as soon as they are read, and the node's packages join them once it answers.
    void opening.find().then(() => {
        if (session.open.length) results.warm(nav.redraw);
    });
    void footer.watchNode().then(settle);
    setTimeout(settle, 1000);
}
