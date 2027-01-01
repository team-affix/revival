// The map and what is beside it, put together: the actions that change what is expanded and selected (state.ts), and
// which pop-up shows. What its parts are, and who draws what, is in types.ts.
//
// The pop-ups and forms are in src/theorems/, src/modules/ and src/packages/, and they say what they are about in
// `app.state` (src/shell/state.ts): picking something sets it there too, and a render takes over what they changed
// there, like the theorem just added.
import type { Acts, App, Target } from '../shell/page';
import { pkgOf } from '../session/session';
import type { TheoremsData } from '../theorems/data';
import { $ } from '../ui/html';
import { createCompare } from './compare';
import { createMapData } from './data';
import { createMapGraph } from './graph';
import { createMenu } from './menu';
import { createMapState } from './state';
import { drawTabs } from './tabs';
import { createMapTree } from './tree';
import { type Key, type MapActions, modKey, parseKey, type Picked, pkgKey, type Tab, thmKey } from './types';

/** The pop-ups and forms, as the map uses them. */
interface Popups {
    /** Draws the pop-up of the theorem in state.sel, or of none. */
    theorem(): void;
    /** Shows a module's pop-up ("<package>::<module>"), or none; and draws it again. */
    module(id: string | null): void;
    redrawModule(): void;
    package(pkg: string | null): void;
    redrawPackage(): void;
    /** Puts a theorem's name in the proof being written. */
    intoProof(key: string): void;
    /** Draws the first screen, or puts it away. */
    start(): void;
    /** After anything is drawn: the form that is open says what it must. */
    formDrawn(): void;
    /** Whether creating a theorem, or a module, under this brings back a form that was put away. */
    unfinished(what: 'theorem' | 'module', pkg: string, under?: string): boolean;
}

/** A draft's modules open with it while they hold no more theorems than this, in all. */
const OPEN_MOST = 300;

export function createMapPage(app: App, theorems: TheoremsData, popups: Popups) {
    const { session, state, nav, packages } = app;
    const { currentLoad, writing } = theorems;
    const shared = createMapState((pkg) => (session.known(pkg) ? session.modulesOf(pkg) : []));
    const { at, expand } = shared;
    state.boxes = at.open;
    const data = createMapData(session, packages, at);

    const act: MapActions = {
        toggle,
        toggleRow,
        collapseAll,
        filter,
        pick,
        pickAlso,
        go,
        setTab,
        menu: (...of) => menu(...of),
    };
    const context = { app, state: at, data, act };
    const graph = createMapGraph(context);
    const tree = createMapTree(context);
    const compare = createCompare(context);
    const menu = createMenu(context, popups.unfinished);

    // ---------- What is expanded ----------

    function toggle(key: Key, expanded = !at.open.has(key)) {
        if (expanded) {
            expand(key);
            redrawPopup(); // it says whether its box is open
        } else selectNow(shared.collapse(key));
        draw();
    }
    function toggleRow(key: Key, expanded: boolean) {
        if (!at.filter.text.trim()) return toggle(key, expanded);
        shared.setRow(key, expanded);
        tree.draw();
    }
    function collapseAll() {
        selectNow(shared.collapseAll());
        draw();
        graph.refit();
    }
    /** After something was collapsed: selects what is to be selected now. */
    function selectNow(what: Picked | null) {
        if (what !== at.picked) return choose(what);
        state.also = at.also.map(nameOf);
        redrawPopup();
    }
    function filter(text: string) {
        shared.filter(text);
        tree.draw();
    }
    function setTab(tab: Tab) {
        shared.setTab(tab);
        draw();
        if (at.picked && tab === 'map') reveal(at.picked);
    }

    // ---------- What is selected ----------

    /** A theorem's or a module's name, in state.ts of src/shell/. */
    const nameOf = (key: Key) => (parseKey(key) as { name: string }).name;

    /** Whether a click picks nothing now: a form is open. While a proof is written, a theorem's name goes in it. */
    function busy(what: Picked | null): boolean {
        if (!state.form) return false;
        const to = what?.k === 'one' ? parseKey(what.key) : null;
        if (!writing() || to?.k !== 't') return true;
        const d = currentLoad().byKey.get(to.name);
        if (d && pkgOf(d) === to.pkg) popups.intoProof(to.name);
        else {
            $('f-status').className = 'status bad';
            $('f-status').textContent =
                `${to.name} isn't in ${session.titleOf(session.mine)} or what it depends on, so a proof there can't use it. Open it and use "Copy to draft" to write your own version.`;
        }
        return true;
    }
    function pick(what: Picked | null) {
        if (busy(what)) return;
        choose(what);
        draw();
    }
    /** Makes it what is picked, and has its pop-up say what it says: nothing is drawn but that. */
    function choose(what: Picked | null, also: Key[] = []) {
        shared.select(what, also);
        const to = what?.k === 'one' ? parseKey(what.key) : null;
        $('tip').hidden = true;
        state.sel = null;
        if (to?.k === 't') {
            lookIn(to.pkg, to.name);
            state.sel = to.name;
        }
        state.also = also.map(nameOf);
        state.alsoFor = state.sel;
        if (to?.k === 'p' && session.writable().includes(to.pkg) && to.pkg !== session.mine) nav.activate(to.pkg);
        data.stale();
        if (!state.form) popups.theorem();
        popups.module(to?.k === 'm' ? `${to.pkg}::${to.name}` : null);
        popups.package(to?.k === 'p' ? to.pkg : null);
        drawCompare();
    }
    const drawCompare = () =>
        ($('mapside').innerHTML = at.picked?.k === 'everywhere' ? compare.html(at.picked.module) : '');
    /** Has the pop-up say how things are now. A form in it stays as it is. */
    function redrawPopup() {
        if (!state.form) popups.theorem();
        popups.redrawModule();
        if (!document.querySelector('#pside form')) popups.redrawPackage();
        drawCompare();
    }
    /** Works in the open draft that holds a theorem; or else its package is looked at on its own. */
    function lookIn(pkg: string, key: string) {
        const set = [session.mine, ...session.open].find((r) => {
            const d = r && session.loadOf(r).byKey.get(key);
            return d && pkgOf(d) === pkg;
        });
        if (set && set !== session.mine) nav.activate(set);
        state.scope = set ? { kind: 'all' } : { kind: 'browse', name: pkg };
    }
    function pickAlso(keys: Key[], on?: boolean) {
        if (state.form) return;
        const was = at.picked?.k === 'one' && at.picked.key.startsWith('t:') ? [...at.also, at.picked.key] : [];
        /** Whether it is in the draft looked at: only its theorems are picked together. */
        const joins = (k: Key) => {
            const to = parseKey(k);
            const d = to.k === 't' && currentLoad().byKey.get(to.name);
            return !!d && thmKey(pkgOf(d), d.key) === k;
        };
        const here = keys.filter(joins);
        // With nothing picked yet, one from another set is picked alone, as with a plain click.
        if (!here.length && !was.length && keys.length === 1 && on !== false) return pick({ k: 'one', key: keys[0]! });
        if (!here.length) return;
        const now = new Set(was);
        for (const k of here)
            if (on ?? !now.has(k)) now.add(k);
            else now.delete(k);
        chooseAll([...now]);
        draw();
    }
    /** Picks these theorems together: the last is the one clicked last. */
    function chooseAll(keys: Key[]) {
        const last = keys.at(-1);
        choose(last ? { k: 'one', key: last } : null, keys.slice(0, -1));
    }
    /** Of several picked, makes this theorem the one clicked last: a button in its own pop-up is about it. */
    function pickLast(theorem: string) {
        const keys = at.picked?.k === 'one' ? [...at.also, at.picked.key] : [];
        const key = keys.find((k) => parseKey(k).k === 't' && k.endsWith(`::${theorem}`));
        if (key) chooseAll([...keys.filter((k) => k !== key), key]);
    }

    // ---------- Going to something ----------

    function go(what: Picked) {
        // A theorem gone to while a proof is written goes in the proof. Anything else puts the form away, kept.
        const theorem = what.k === 'one' && what.key.startsWith('t:');
        if (theorem && writing() && busy(what)) return;
        nav.putFormAway();
        choose(what);
        shared.setTab('map');
        draw();
        reveal(what);
    }
    function reveal(what: Picked) {
        const keys =
            what.k === 'one'
                ? [what.key]
                : (data
                      .modules()
                      .find((m) => m.name === what.module)
                      ?.holders.map((h) => h.key) ?? []);
        graph.reveal(keys);
    }
    /** Where nav.go goes, from a button on a pop-up, a search result or a list. */
    function goTarget(to: Target) {
        if (to.view === 'modules') return to.id ? go({ k: 'one', key: `m:${to.id}` }) : pick(null);
        if (to.view === 'packages') return to.pkg ? go({ k: 'one', key: pkgKey(to.pkg) }) : pick(null);
        if (to.key !== undefined) return go({ k: 'one', key: thmKey(to.pkg, to.key) });
        const key = to.module === undefined ? pkgKey(to.pkg) : modKey(to.pkg, to.module);
        expand(key);
        go({ k: 'one', key });
    }

    // ---------- Drawing ----------

    function render(fit = false) {
        const added = session.open.filter((d) => state.opened.has(d));
        state.opened.clear();
        for (const d of added) openDraft(d);
        data.stale();
        const found = catchUp();
        if (!found) redrawPopup();
        draw();
        popups.formDrawn();
        if (found) reveal(found);
        // A draft opened beside others is gone to: with many packages, the whole map can be too much to see it in.
        else if (added.length === 1 && session.open.length > 1) reveal({ k: 'one', key: pkgKey(added[0]!) });
        else if (fit || added.length) graph.refit();
    }
    function openDraft(pkg: string) {
        expand(pkgKey(pkg));
        const boxes = data.sizes(pkg);
        if (boxes.reduce((n, [, count]) => n + count, 0) <= OPEN_MOST) for (const [key] of boxes) expand(key);
    }
    /**
     * Takes over what something else picked: a form that added a theorem or a package, or a draft that was closed. What
     * is to be brought into view, if that is anything.
     */
    function catchUp(): Picked | null {
        const was = at.picked?.k === 'one' ? at.picked.key : null;
        const d = state.sel ? currentLoad().byKey.get(state.sel) : undefined;
        const theorem = d && thmKey(pkgOf(d), d.key);
        const pkg = state.pkgSel && session.known(state.pkgSel) ? pkgKey(state.pkgSel) : undefined;
        const module = state.modSel ? (`m:${state.modSel}` as Key) : undefined;
        const now = [theorem, pkg, module].find((k) => k && k !== was);
        if (now) {
            const what: Picked = { k: 'one', key: now };
            choose(what);
            shared.setTab('map'); // on a phone, its pop-up is only there
            return what;
        }
        if (was && was !== theorem && was !== pkg && was !== module) choose(null);
        return null;
    }

    /** Draws every part again, as things are now. */
    function draw() {
        data.stale();
        state.mapPkgs = data.looked();
        document.body.dataset.tab = at.tab; // on a phone, one of the two is there at a time
        drawTabs(at.tab);
        tree.draw();
        popups.start(); // first: what is hidden has no size to be drawn to
        graph.draw();
    }

    // ---------- What buttons do ----------

    const box = (el: HTMLElement) => el.dataset.box as Key;
    /** Any button of these, in any part or pop-up. `data-box` is a Key, and `data-module` a module's name. */
    const acts: Acts = {
        'box-toggle': (el) => toggle(box(el)),
        'box-pick': (el) => pick({ k: 'one', key: box(el) }),
        'box-go': (el) => go({ k: 'one', key: box(el) }),
        everywhere: (el) => go({ k: 'everywhere', module: el.dataset.module ?? '' }),
        'open-everywhere': (el) => {
            const module = el.dataset.module ?? '';
            for (const h of data.modules().find((m) => m.name === module)?.holders ?? []) expand(h.key);
            go({ k: 'everywhere', module });
        },
        'collapse-all': collapseAll,
        'map-tab': (el) => setTab(el.dataset.tab as Tab),
        close: () => pick(null),
        'mod-close': () => pick(null),
        'pkg-close': () => pick(null),
        'stop-looking': () => pick(null),
        unchoose: (el) => {
            const d = currentLoad().byKey.get(el.dataset.key ?? '');
            if (d) pickAlso([thmKey(pkgOf(d), d.key)], false);
        },
        'to-theorem': (el) => goTarget({ view: 'theorems', pkg: el.dataset.pkg ?? '', key: el.dataset.theorem ?? '' }),
    };
    /** A button that says what it is about, in a pop-up: whether the map took it. */
    function click({ dataset }: HTMLButtonElement): boolean {
        if (dataset.key) {
            const d = currentLoad().byKey.get(dataset.key);
            if (d) go({ k: 'one', key: thmKey(pkgOf(d), d.key) });
            return !!d;
        }
        if (dataset.ws) go({ k: 'one', key: pkgKey(dataset.ws) });
        else if (dataset.module) go({ k: 'everywhere', module: dataset.module });
        else return false;
        return true;
    }

    return {
        acts,
        render,
        /** Picks nothing, and puts its pop-up away. */
        close: () => pick(null),
        pickLast,
        modules: data.modules,
        go: goTarget,
        click,
        graph,
        /** Nothing is on the map: the first screen is there instead. */
        empty: () => !data.packages().length,
        /** Draws the map, and leaves the pop-ups as they are: there is a form in one. */
        drawUnder: draw,
        /** What a theorem's pop-up stands beside, or that of whatever else is picked. */
        beside(theorem?: string): Element | null {
            const d = theorem === undefined ? undefined : currentLoad().byKey.get(theorem);
            if (d) return graph.elementOf(thmKey(pkgOf(d), d.key));
            if (at.picked?.k === 'one') return graph.elementOf(at.picked.key);
            return document.querySelector(`#maplist [data-module="${CSS.escape(at.picked?.module ?? '')}"]`);
        },
    };
}
export type MapPage = ReturnType<typeof createMapPage>;
