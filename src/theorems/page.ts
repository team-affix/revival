// The Theorems page, put together: its data, its graph, its pop-up and its forms, and what its buttons do.
import type { TheoremsData } from './data';
import { createTheoremsForms } from './forms';
import { createTheoremsPopup } from './popup';
import { createTheoremsView, type TheoremsView } from './view';
import { pkgOf } from '../session/session';
import type { Acts, App, Page, Target } from '../shell/page';
import type { Kind, Mode, Scope } from '../shell/state';
import type { Tip } from '../shell/tip';
import { $, field } from '../ui/html';

export function createTheoremsPage(app: App, data: TheoremsData, tip: Tip) {
    const { session, state, nav } = app;
    const { setHolding } = session;
    const { currentLoad, inScope, writing } = data;
    const popup = createTheoremsPopup(app, data);
    const forms = createTheoremsForms(app, data, popup, () => view);
    const view: TheoremsView = createTheoremsView(app, data, popup, tip, forms.pick);

    /** Goes to a package's theorems: in the open set that has it, or, if none does, looked at on its own. */
    function go({ pkg, module, key }: Extract<Target, { view: 'theorems' }>) {
        if (key !== undefined) return found(pkg, key);
        if (module !== undefined) return showModuleTheorems(pkg, module);
        if (session.open.includes(pkg)) nav.activate(pkg);
        state.scope = session.open.includes(pkg)
            ? { kind: 'all' }
            : session.loaded.names.includes(pkg)
              ? { kind: 'package', name: pkg }
              : { kind: 'browse', name: pkg };
        state.sel = null;
        nav.setView('beliefs', true);
    }
    /** Goes to a theorem a search found: in the open set that has it, or in its package, looked at on its own. */
    function found(pkg: string, key: string) {
        if (writing()) return forms.pick(key);
        if (state.form) forms.hideForm();
        // An open set can hold the package and still not have the theorem: something it rests on may be missing there.
        const set = [session.mine, ...session.open].find((r) => {
            const d = r && session.loadOf(r).byKey.get(key);
            return d && pkgOf(d) === pkg;
        });
        const was = state.scope;
        if (set) {
            if (set !== session.mine) nav.activate(set);
            const d = session.loaded.byKey.get(key);
            if (was.kind === 'browse' || !d || !inScope(d)) state.scope = { kind: 'all' };
        } else state.scope = { kind: 'browse', name: pkg };
        state.sel = null;
        state.modSel = null;
        state.setSel = false;
        nav.setView('beliefs', state.scope !== was);
        view.select(key, false);
        view.frame(pkg, key);
    }

    /** The theorems of one module, in the belief set that holds it: the one being worked in if it can. */
    function showModuleTheorems(pkg: string, module: string) {
        const set = setHolding(pkg);
        state.sel = null;
        state.modSel = null;
        if (set) {
            if (set !== session.mine) nav.activate(set);
            state.scope = { kind: 'module', name: module };
        } else state.scope = { kind: 'browse', name: pkg, module };
        nav.setView('beliefs', true);
    }

    const acts: Acts = {
        new: forms.openNew,
        edit: () => forms.openForm('edit'),
        'copy-in': (el) => {
            const ws = el.dataset.ws ?? '';
            const from = state.sel ? currentLoad().byKey.get(state.sel) : undefined;
            if (ws !== session.mine) {
                nav.activate(ws);
                nav.render();
            }
            forms.openForm('new', from);
        },
        refute: (el) => forms.keepRefutation(el.dataset.ws ?? ''),
        unchoose: (el) => view.toggleChosen(el.dataset.key ?? ''),
        cancel: forms.closeForm,
        'hide-form': forms.hideForm,
        mine: forms.useMine,
        delete: (el) => void forms.deleteTheorem(el),
        close,
        'stop-looking': () => {
            state.scope = { kind: 'all' };
            state.sel = null;
            state.modSel = null;
            nav.render(true);
        },
        'scope-module': (el) => {
            state.scope = { kind: 'module', name: el.dataset.name ?? '' };
            nav.render(true);
        },
        'new-module': forms.openModuleForm,
        'add-module': () => void forms.addModule(),
        'to-theorem': (el) => found(el.dataset.pkg ?? '', el.dataset.theorem ?? ''),
        'new-in': (el) => {
            const pkg = el.dataset.pkg;
            if (pkg && pkg !== session.mine) {
                nav.activate(pkg);
                nav.render();
            }
            forms.openForm('new');
            ($('f-module') as HTMLSelectElement).value = el.dataset.name ?? '';
            forms.checkForm();
        },
    };
    function close() {
        state.modSel = null;
        view.select(null);
    }

    /** A click on a button that says what it is about (a theorem, a module, a scope…), rather than what to do. */
    function click(t: HTMLButtonElement, e: Event): void {
        const data = t.dataset;
        if (data.ws) {
            if (writing() || state.form?.mode === 'module') return;
            state.form = null;
            nav.activate(data.ws);
            state.sel = null;
            state.modSel = null;
            state.setSel = true;
            const whole = state.scope.kind !== 'all';
            state.scope = { kind: 'all' };
            nav.render(whole);
            return view.frame(data.ws);
        }
        if (data.key && t.classList.contains('card') && view.adding(e) && !state.form)
            return view.toggleChosen(data.key);
        if (data.key) return forms.pick(data.key);
        if (data.module) return view.selectModule(data.module);
        if (data.scope) {
            const kind = data.scope as Scope['kind'];
            state.scope = kind === 'all' ? { kind } : { kind, name: data.name ?? '' };
            state.modSel = null;
            state.setSel = false;
            if (!state.form) state.sel = null;
            return void nav.render(true);
        }
        if (data.kind) {
            state.kindFilter = data.kind as Kind;
            view.renderHead();
            return state.mode === 'graph' ? view.highlightGraph() : view.renderCards();
        }
        if (data.mode) {
            state.mode = data.mode as Mode;
            if (state.mode === 'graph') state.kindFilter = 'all';
            return void nav.render();
        }
        if (data.fill !== undefined) {
            field('f-prop').value = data.fill;
            return forms.checkForm();
        }
        if (data.import) return void forms.addImport(data.import);
        if (data.ins !== undefined) {
            const i = field('f-prop'),
                s = i.selectionStart ?? i.value.length;
            i.value = i.value.slice(0, s) + data.ins + i.value.slice(i.selectionEnd ?? s);
            i.focus();
            i.selectionStart = i.selectionEnd = s + data.ins.length;
            return forms.checkForm();
        }
    }

    /** Ctrl+S, in a form. */
    function saveNow() {
        if (state.form?.mode === 'module') void forms.addModule();
        else if (writing()) void forms.saveForm();
    }

    function render(fit?: boolean) {
        view.render(fit);
        forms.drawn();
    }
    const page: Page = { render, close, acts };
    return { ...page, go, click, saveNow, view, forms, alsoPops: popup.alsoPops, renderSide: popup.renderSide };
}
