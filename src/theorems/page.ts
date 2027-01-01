// Theorems, put together: the pop-up, the forms, and what their buttons do.
import type { TheoremsData } from './data';
import { createTheoremsForms } from './forms';
import { createTheoremsPopup } from './popup';
import type { Acts, App } from '../shell/page';
import { $, field } from '../ui/html';

export function createTheoremsPage(app: App, data: TheoremsData) {
    const { session, state, nav } = app;
    const { currentLoad, writing } = data;
    const popup = createTheoremsPopup(app, data);
    const forms = createTheoremsForms(app, data, popup);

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
        cancel: forms.closeForm,
        'hide-form': forms.hideForm,
        mine: forms.useMine,
        delete: (el) => void forms.deleteTheorem(el),
        'new-module': () => forms.openModuleForm(),
        'add-module': () => void forms.addModule(),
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

    /** A click on a button in a form that says what it puts there. */
    function click({ dataset: data }: HTMLButtonElement): void {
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

    return { acts, click, saveNow, forms, alsoPops: popup.alsoPops, renderSide: popup.renderSide };
}
