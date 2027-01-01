// A module's pop-up, what its buttons do, and what is said over the map of drafts the unilog command reads otherwise.
import { rootsWarning } from '../model/modules';
import { createModulesData } from './data';
import { modulePopup, type ModuleView } from './popup';
import type { Acts, App } from '../shell/page';
import { moreOpen } from '../shell/parts';
import { $, esc } from '../ui/html';

export function createModulesView({ host, session, state, nav, packages }: App) {
    const { isLocal } = session;
    const { view, look, remove } = createModulesData(session, packages);
    // How far deleting the module in the pop-up has gone: asked for once, or why it failed.
    let deleting: NonNullable<ModuleView['draft']>['deleting'];

    // Over the map: the open drafts whose modules the unilog command looks for elsewhere than Revival does.
    const warnings = document.createElement('div');
    warnings.id = 'mwarn';
    $('maphead').after(warnings);
    function drawWarnings() {
        const says = session.open.filter(isLocal).flatMap((r) => {
            const { files, roots } = session.local(r);
            const why = rootsWarning(files, roots);
            return why ? [`<p class="note" role="status"><b>${esc(r)}</b>: ${esc(why)}</p>`] : [];
        });
        warnings.innerHTML = says.join('');
        warnings.hidden = !says.length;
    }

    function renderModSide() {
        drawWarnings();
        const id = state.modSel;
        if (id) look(id); // before view(), which then says that what it needs is being fetched
        const m = id ? view(id) : undefined;
        if (m?.draft) m.draft.deleting = deleting;
        if (m) {
            m.open = state.boxes.has(`m:${m.id}`);
            const all = [...session.open, ...session.packages.map((p) => p.cid)];
            m.others = all.filter((p) => p !== m.pkg.id && session.modulesOf(p).includes(m.name)).length;
        }
        $('mside').innerHTML = m ? modulePopup({ ...m, more: moreOpen.has('module') }) : '';
    }

    /** Shows a module's pop-up, or puts it away. */
    function choose(id: string | null) {
        state.modSel = id;
        deleting = undefined;
        renderModSide();
    }

    /** Deletes a draft's module, once asked for twice. */
    async function deleteModule(id: string, sure: boolean) {
        if (!sure) {
            deleting = { k: 'sure' };
            return renderModSide();
        }
        const why = await remove(id, host);
        if (state.modSel === id) {
            deleting = why ? { k: 'failed', why } : undefined;
            if (!why) state.modSel = null;
        }
        nav.render();
    }

    const acts: Acts = {
        mod: (el) => nav.go({ view: 'modules', id: el.dataset.id ?? null }),
        'mod-delete': (el) => void deleteModule(el.dataset.id ?? '', el.dataset.sure === 'yes'),
    };
    return { acts, choose, renderSide: renderModSide };
}
