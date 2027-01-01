// Revival's window: it makes the session and the pages, moves between them, and sends each click and key to the page
// it belongs to. Everything about a theorem (whether it checks, axiom or inference, what it proves, what it rests on)
// comes from Unilog; the pages draw it and edit it.
import { createMapPage } from '../map/page';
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
import { createPopups, phone } from './popups';
import { createResults } from './results';
import { createStart } from './start-view';
import { createState, type View } from './state';
import { createTip } from './tip';

export function startApp(host: Host): void {
    const state = createState();
    // The one page (src/map/) is shown instead of the other three while the address ends in ?map.
    const onMap = new URLSearchParams(location.search).has('map');
    // The parts below need each other: what is made first calls what is made later only once everything is.
    const nav: Nav = {
        go(to) {
            if (map) return map.go(to);
            if (to.view === 'theorems') return theorems.go(to);
            if (to.view === 'packages') {
                if (state.view === 'packages') return packagesPage.choose(to.pkg);
                state.pkgSel = to.pkg;
                return setView('packages');
            }
            if (state.view === 'modules') return modules.reveal(to.id);
            state.modGraphSel = to.id;
            setView('modules');
        },
        setView,
        render,
        redraw,
        activate(r) {
            if (r !== session.mine) nav.putFormAway(); // it writes to the set it was opened in
            if (!session.work(r)) return;
            state.sel = null;
            state.modSel = null;
            state.setSel = false;
            if (state.scope.kind !== 'all') state.scope = { kind: 'all' };
        },
        show: (names) => opening.show(names),
        askNode: (draw) => footer.askNode(draw),
        putFormAway: () => theorems.forms.putAway(),
    };
    const session = createSession(host, (p) => parts.banner(p));
    const packages = createPackagesData(host, session, state, nav);
    const parts = createParts(session, packages);
    const app: App = { host, session, state, nav, parts, packages };
    const picker = createPicker(host);
    const data = createTheoremsData(session, state);
    const tip = createTip(app, data);

    const theorems = createTheoremsPage(app, data, tip);
    const modules = createModulesView(app, tip);
    const packagesPage = createPackagesView(app, tip);
    const packagesForms = createPackagesForms(app, picker, packagesPage);
    const map = onMap
        ? createMapPage(app, data, {
              theorem: () => theorems.renderSide(),
              module: modules.choose,
              redrawModule: modules.renderSide,
              package: packagesPage.choose,
              redrawPackage: packagesPage.renderSide,
              intoProof: (key) => theorems.forms.pick(key, false),
              start: () => start.draw(),
              formDrawn: () => theorems.forms.drawn(),
          })
        : undefined;
    if (map) moveToMap();
    const pages = { beliefs: theorems, modules, packages: packagesPage };

    const opening = createOpen(app, picker, theorems.forms.openNew);
    const start = createStart(app, map && (() => map.empty()));
    const results = createResults(app, data.writing, start.drafts, map?.modules);
    const footer = createFooter(app, results);
    const graphs = { tgraph: theorems.view.tgraph, pgraph: packagesPage.pgraph, mgraph: modules.mgraph };
    const { pops, shown } = createPopups(app, data, theorems.alsoPops, graphs, map);
    const acts: Acts = {
        ...opening.acts,
        ...results.acts,
        ...theorems.acts,
        ...modules.acts,
        ...packagesPage.acts,
        ...packagesForms.acts,
        'all-packages': () => showAsked('packages'),
        ...map?.acts,
        cancel: () => {
            theorems.forms.closeForm();
            start.draw(); // a drafts folder may have been chosen in the form
        },
    };

    /**
     * Shows one of the three views. Each keeps where it was panned and zoomed to, for when it is shown again: only a
     * change of what it shows (`fit`) frames it afresh.
     */
    function setView(v: View, fit = false) {
        if (map) {
            state.view = 'map';
            return render(fit);
        }
        state.view = v;
        $('v-beliefs').classList.toggle('on', v === 'beliefs');
        $('v-modules').classList.toggle('on', v === 'modules');
        $('v-packages').classList.toggle('on', v === 'packages');
        $('beliefs').hidden = v !== 'beliefs';
        $('modules').hidden = v !== 'modules';
        $('packages').hidden = v !== 'packages';
        $('tip').hidden = true;
        render(fit);
    }

    function render(fit = false) {
        document.body.classList.toggle('nothing-open', !session.mine);
        $('new-btn').title = session.mine ? '' : 'Theorems are written in a draft: this starts one';
        shownPage().render(fit);
        if (!map && state.view !== 'beliefs') theorems.view.renderScopes(); // the left column is the same on every page
        start.draw();
    }
    const shownPage = () => (state.view === 'map' ? map! : pages[state.view]);
    /** The one page has the other pages' pop-ups and first screen in it, and takes their place. */
    function moveToMap() {
        for (const id of ['scopes', 'beliefs', 'modules', 'packages']) $(id).hidden = true;
        document.querySelector<HTMLElement>('.views')!.hidden = true;
        for (const id of ['mapview', 'maplist', 'tabs']) $(id).hidden = false;
        $('mapcanvas').prepend($('start'), $('unread'));
        $('mapview').append($('side'), $('pside'), $('mside'));
    }
    /** Modules or Packages, and what the node keeps, asked again: `dpm pack` in a terminal, say, may have changed it. */
    function showAsked(v: 'modules' | 'packages') {
        setView(v);
        void nav.askNode();
    }
    /** Theorems. Clicked again while a package is looked at with nothing open, it goes back to the first screen. */
    function showTheorems() {
        const back = state.view === 'beliefs' && !session.mine && state.scope.kind === 'browse' && !state.form;
        if (back) {
            state.scope = { kind: 'all' };
            state.sel = null;
        }
        setView('beliefs', back);
    }
    /** + New theorem. With nothing open it starts a draft to write in: on the package looked at, if there is one. */
    function newTheorem() {
        if (session.open.length) return theorems.forms.openNew();
        if (state.form?.mode === 'package') {
            if (state.view !== 'beliefs') setView('beliefs');
            return field('k-name').focus(); // what was typed stays
        }
        const btn = $('new-btn');
        if (state.scope.kind === 'browse') btn.dataset.dep = state.scope.name;
        else delete btn.dataset.dep;
        acts['new-pkg']!(btn);
    }
    function redraw(fit = false) {
        if (state.form) return start.draw(); // it is under the form
        // In the packages panel too (a rebase, a draft from a package): then only the graph is drawn.
        if (!document.querySelector('#pside form')) render(fit);
        else if (map) map.drawUnder();
        else packagesPage.renderPkgGraph(false);
    }

    /** Whether the form that is open is as it was when it opened. */
    const untouched = () =>
        !!state.form &&
        Array.from(
            document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('#form :is(input, textarea)'),
        ).every((i) => i.value === i.defaultValue && (!('checked' in i) || i.checked === i.defaultChecked));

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
        if (of && dataset.act && dataset.act !== 'unchoose')
            theorems.view.setChosen([...data.chosen().filter((k) => k !== of), of]);
        if (dataset.act) {
            acts[dataset.act]?.(t);
            if (dataset.act === 'box-pick' && e.detail === 0) enterPop(t);
            return;
        }
        if (map?.click(t)) return;
        // The left column, from another page: a module is found in the modules' own graph; the rest is on Theorems.
        if (state.view !== 'beliefs' && t.closest('#scopes') && (dataset.ws || dataset.scope)) {
            if (state.view === 'modules' && dataset.scope === 'module')
                return nav.go({ view: 'modules', id: `${session.mine}::${dataset.name}` });
            setView('beliefs');
        }
        // A set's name does nothing while something is being written, but a form nothing was typed in is just put away.
        if (dataset.ws && untouched()) theorems.forms.closeForm();
        const byKeyboard = e.detail === 0 && t.closest('#cards'); // asked now: the cards are drawn again
        theorems.click(t, e);
        if (byKeyboard) enterPop(t);
    });
    // What was chosen with the keyboard, in a graph, the cards or the search: the pop-up takes the keyboard, and Escape
    // gives it back.
    let cameFrom: { el: Element; id?: string } | null = null;
    function enterPop(from: Element) {
        const id = from.closest<SVGElement>('.node')?.dataset.id ?? (from as HTMLElement).dataset.box;
        // The pop-up shows itself once it has something in it, just after this, and takes the keyboard before anything
        // else is pressed: any later, it would take it from what was gone to since.
        queueMicrotask(() => {
            const pop = pops.find(shown);
            if (!pop || state.form) return;
            cameFrom = { el: from, id };
            pop.focus();
        });
    }
    function leavePop() {
        if (!cameFrom) return;
        const { el, id } = cameFrom;
        cameFrom = null;
        // The graph may have been drawn again since.
        const back = el.isConnected
            ? el
            : id &&
              document.querySelector(
                  `.view:not([hidden]) :is(.node[data-id="${CSS.escape(id)}"], [data-act="box-pick"][data-box="${CSS.escape(id)}"])`,
              );
        if (back instanceof HTMLElement || back instanceof SVGElement) back.focus();
    }
    for (const pop of pops) pop.tabIndex = -1;
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            field('q').focus();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.form) {
            e.preventDefault();
            theorems.saveNow();
        }
        if (e.target === $('q') && results.key(e)) return;
        if (e.key === 'Enter' && e.target instanceof Element && e.target.closest('.stage')) enterPop(e.target);
        // On the map, Enter is a click (box-pick), but not with a key held: then the map adds the theorem itself.
        const adds = (e.key === 'Enter' || e.key === ' ') && (e.shiftKey || e.ctrlKey || e.metaKey);
        if (adds && e.target instanceof Element && e.target.matches('.map-th')) enterPop(e.target);
        if (e.key === 'Escape') {
            $('results').hidden = true;
            $('tip').hidden = true;
            // Puts away what a pop-up shows, but never a form in it.
            const pop = pops.find(shown);
            if (!pop || state.form || pop.querySelector('form')) return;
            shownPage().close();
            leavePop();
        }
    });

    $('v-beliefs').addEventListener('click', showTheorems);
    $('v-modules').addEventListener('click', () => showAsked('modules'));
    $('v-packages').addEventListener('click', () => showAsked('packages'));
    $('new-btn').addEventListener('click', newTheorem);
    field('q').addEventListener('input', (e) => results.search((e.target as HTMLInputElement).value));
    field('q').addEventListener('focus', (e) => results.search((e.target as HTMLInputElement).value));
    $('stage').addEventListener('dblclick', () => theorems.view.tgraph.refit());
    $('pstage').addEventListener('dblclick', () => packagesPage.pgraph.refit());
    $('mstage').addEventListener('dblclick', () => modules.mgraph.refit());

    // A file changed on disk, in an opened folder: it is read again, and shown. Revival's own writes come back
    // this way too, once they have been read already: then nothing has changed, and nothing is drawn again.
    host.watch((path) => {
        if (![...session.locals.values()].some((f) => f.path === path)) return;
        session.reread(path).then(
            (changed) => changed && render(),
            () => undefined, // Gone, or not a package folder any more: what is open stays as it was.
        );
    });
    setView(state.view);
    void footer.watchNode();
    // Ready to search. Not on a phone, where it would bring the keyboard up.
    if (!phone.matches) field('q').focus();
}
