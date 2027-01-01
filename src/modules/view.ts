// The Modules page: every module, in its package, linked to what it imports, and the pop-up of the one clicked.
import { rootsWarning } from '../model/modules';
import { createModulesData } from './data';
import { noModules } from './empty';
import { modulePopup, type ModuleView } from './popup';
import type { ModNode } from '../shell/nodes';
import type { Acts, App, Page } from '../shell/page';
import { moreOpen, pkgRegion } from '../shell/parts';
import type { Tip } from '../shell/tip';
import { ForceGraph, type GraphGroup, type GraphLink } from '../ui/graph';
import { $, esc } from '../ui/html';

export function createModulesView({ host, session, state, nav, packages }: App, tip: Tip) {
    const { colorIndex, colorOf, isLocal, titleOf } = session;
    const { pkgLayout } = packages;
    const { modules, near, view, look, remove } = createModulesData(session, packages);
    // How far deleting the module in the pop-up has gone: asked for once, or why it failed.
    let deleting: NonNullable<ModuleView['draft']>['deleting'];

    const mgraph = new ForceGraph<ModNode>($<SVGSVGElement>('mstage'), {
        linkDistance: 70,
        charge: 900,
        anchor: 0.25,
        linkStrength: 0.04, // imports only nudge: where a module sits is its package's place
        collide: 26,
        labelRoom: 30,
        renderNode(g, n, make) {
            make('circle', { class: 'body', r: n.r }, g);
            make('text', { class: 'count', y: 5 }, g).textContent = n.count === null ? '?' : String(n.count);
            make('text', { class: 'label', y: n.r + 16 }, g).textContent = n.module;
        },
        onClick: (id) => choose(id),
        onGroupClick: (id) => {
            state.pkgSel = id.slice('#pkg:'.length);
            nav.setView('packages');
        },
        onHover: tip,
    });

    function renderModGraph(fit: boolean) {
        const { place, statusOf, clsOf, tree } = pkgLayout();
        const mods = modules();
        if (state.modGraphSel && !mods.has(state.modGraphSel)) state.modGraphSel = null;
        // Each package gets a place of its own, so that its modules stay together in its circle: the packages at one
        // depth are spread down their column, and pinned packages along a band above them all.
        const pkgs = [...new Set([...mods.values()].map((m) => m.pkg))].sort((a, b) => colorIndex(a) - colorIndex(b));
        const spot = new Map<string, { x: number; y: number; sx: number; sy: number }>();
        const columns = new Map<number, string[]>();
        for (const p of pkgs.filter((p) => tree.includes(p))) {
            const x = place(p, 420, 260).x;
            (columns.get(x) ?? columns.set(x, []).get(x)!).push(p);
        }
        for (const [x, ps] of columns)
            ps.forEach((p, i) => spot.set(p, { x, y: (i - (ps.length - 1) / 2) * 215, sx: 1, sy: 1 }));
        const top = Math.min(0, ...[...spot.values()].map((a) => a.y)) - 250;
        const pinned = pkgs.filter((p) => !tree.includes(p));
        pinned.forEach((p, i) => spot.set(p, { x: (i - (pinned.length - 1) / 2) * 320, y: top, sx: 1, sy: 1 }));
        const nodes: ModNode[] = [...mods.values()].map((m) => {
            const { reading } = m;
            const count = reading.k === 'read' ? reading.axioms + reading.inferences : null;
            const says =
                count === null ? "can't be read yet" : `${count === 0 ? 'no' : count} theorem${count === 1 ? '' : 's'}`;
            return {
                t: 'mod',
                id: m.id,
                pkg: m.pkg,
                module: m.name,
                count,
                status: statusOf(m.pkg),
                r: 13 + 2.6 * Math.sqrt(count ?? 0),
                group: pkgRegion(m.pkg),
                anchor: spot.get(m.pkg),
                labelWidth: m.name.length * 7.5,
                cls: `p m ${clsOf(m.pkg)}`,
                style: `--c:${colorOf(m.pkg)}`,
                aria: `${m.name}, a module in ${titleOf(m.pkg)}: ${says}, ${m.imports.length} import${m.imports.length === 1 ? '' : 's'}`,
            };
        });
        const groups: GraphGroup[] = [...new Set(nodes.map((n) => n.pkg))].map((pkg) => ({
            id: pkgRegion(pkg),
            label: isLocal(pkg) ? `${pkg} · folder` : titleOf(pkg),
            style: `--c:${colorOf(pkg)}`,
            cls: `pkg${tree.includes(pkg) ? '' : ' pin'}`,
            what: 'show this package in the Packages view',
            under: true,
        }));
        const links: GraphLink[] = [];
        for (const m of mods.values())
            for (const i of m.imports)
                if (i.k === 'found' && mods.has(i.id))
                    links.push({ source: m.id, target: i.id, cls: tree.includes(m.pkg) ? '' : 'pin' });
        mgraph.setData(nodes, links, groups, { fit });
        mgraph.highlight(state.modGraphSel, state.modGraphSel ? near(state.modGraphSel, mods) : new Set());
        drawWarnings();
        const draft = session.mine && isLocal(session.mine) ? session.mine : undefined;
        $('mempty').hidden = nodes.length > 0;
        $('mempty').innerHTML = nodes.length
            ? ''
            : noModules({ node: session.node, packages: session.packages.length, draft });
    }
    // Over the graph: the open drafts whose modules the unilog command looks for elsewhere than Revival does.
    const warnings = document.createElement('div');
    warnings.id = 'mwarn';
    $('mcanvas').append(warnings);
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
        if (state.view === 'map') {
            // There is no modules graph to draw them with: they are over the map.
            if (warnings.parentElement !== $('mapcanvas')) $('maphead').after(warnings);
            drawWarnings();
        }
        const id = state.modGraphSel;
        if (id) look(id); // before view(), which then says that what it needs is being fetched
        const m = id ? view(id) : undefined;
        if (m?.draft) m.draft.deleting = deleting;
        if (m && state.view === 'map') {
            m.open = state.boxes.has(`m:${m.id}`);
            const all = [...session.open, ...session.packages.map((p) => p.cid)];
            m.others = all.filter((p) => p !== m.pkg.id && session.modulesOf(p).includes(m.name)).length;
        }
        $('mside').innerHTML = m ? modulePopup({ ...m, more: moreOpen.has('module') }) : '';
    }

    /** Shows a module's pop-up, or puts it away, without drawing the graph again. */
    function choose(id: string | null) {
        state.modGraphSel = id;
        deleting = undefined;
        renderModSide();
        mgraph.highlight(id, id ? near(id, modules()) : new Set());
    }
    /** The same, and brings the module into view if it is out of view. */
    function reveal(id: string | null) {
        choose(id);
        if (id) mgraph.reveal(id);
    }

    /** Deletes a draft's module, once asked for twice. */
    async function deleteModule(id: string, sure: boolean) {
        if (!sure) {
            deleting = { k: 'sure' };
            return renderModSide();
        }
        const why = await remove(id, host);
        if (state.modGraphSel === id) {
            deleting = why ? { k: 'failed', why } : undefined;
            if (!why) state.modGraphSel = null;
        }
        nav.render();
    }

    const acts: Acts = {
        mod: (el) => nav.go({ view: 'modules', id: el.dataset.id ?? null }),
        'mod-close': () => choose(null),
        'mod-theorems': (el) => {
            const m = modules().get(el.dataset.id ?? '');
            if (m) nav.go({ view: 'theorems', pkg: m.pkg, module: m.name });
        },
        'mod-delete': (el) => void deleteModule(el.dataset.id ?? '', el.dataset.sure === 'yes'),
    };
    const page: Page = {
        render(fit = false) {
            renderModGraph(fit);
            renderModSide();
        },
        close: () => choose(null),
        acts,
    };
    return { ...page, mgraph, choose, reveal, renderSide: renderModSide };
}
