// The Modules page: every module, in its package, linked to what it imports, and the pop-up of the one clicked.
import { createModulesData } from './data';
import type { ModNode } from '../shell/nodes';
import type { Acts, App, Page } from '../shell/page';
import { more, pkgRegion } from '../shell/parts';
import type { Tip } from '../shell/tip';
import { ForceGraph, type GraphGroup, type GraphLink } from '../ui/graph';
import { $, esc } from '../ui/html';

export function createModulesView({ session, state, nav, parts, packages }: App, tip: Tip) {
    const { colorIndex, colorOf, isLocal, titleOf } = session;
    const { dot } = parts;
    const { pkgLayout } = packages;
    const { allModules, modRelated, theoremsOf } = createModulesData(session, packages);

    const mgraph = new ForceGraph<ModNode>($<SVGSVGElement>('mstage'), {
        linkDistance: 70,
        charge: 900,
        anchor: 0.25,
        linkStrength: 0.04, // imports only nudge: where a module sits is its package's place
        collide: 26,
        labelRoom: 30,
        renderNode(g, n, make) {
            make('circle', { class: 'body', r: n.r }, g);
            make('text', { class: 'count', y: 5 }, g).textContent = String(n.count);
            make('text', { class: 'label', y: n.r + 16 }, g).textContent = n.module;
        },
        onClick: (id) => {
            state.modGraphSel = id;
            renderModSide();
            const mods = allModules();
            mgraph.highlight(id, id ? modRelated(mods, id) : new Set());
        },
        onGroupClick: (id) => {
            state.pkgSel = id.slice('#pkg:'.length);
            nav.setView('packages');
        },
        onHover: tip,
    });

    function renderModGraph(fit: boolean) {
        const { place, statusOf, clsOf, tree } = pkgLayout();
        const mods = allModules();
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
            const count = theoremsOf(m.pkg, m.module).length;
            return {
                t: 'mod',
                id: m.id,
                pkg: m.pkg,
                module: m.module,
                count,
                status: statusOf(m.pkg),
                r: 13 + 2.6 * Math.sqrt(count),
                group: pkgRegion(m.pkg),
                anchor: spot.get(m.pkg),
                labelWidth: m.module.length * 7.5,
                cls: `p m ${clsOf(m.pkg)}`,
                style: `--c:${colorOf(m.pkg)}`,
                aria: `${m.module}, a module in ${titleOf(m.pkg)}: ${count} theorems, ${m.imports.length} imports`,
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
                if (mods.has(i)) links.push({ source: m.id, target: i, cls: tree.includes(m.pkg) ? '' : 'pin' });
        mgraph.setData(nodes, links, groups, { fit });
        mgraph.highlight(state.modGraphSel, state.modGraphSel ? modRelated(mods, state.modGraphSel) : new Set());
    }
    function renderModSide() {
        const mods = allModules();
        const id = state.modGraphSel;
        const m = id ? mods.get(id) : undefined;
        const chip = (x: string) => {
            const t = mods.get(x);
            return t
                ? `<button type="button" class="chip" data-act="mod" data-id="${esc(x)}" title="In ${esc(titleOf(t.pkg))}">${dot(t.pkg)}${esc(t.module)}</button>`
                : `<span class="chip missing" title="No package on this computer holds it">${esc(x)}</span>`;
        };
        if (!m) return void ($('mside').innerHTML = '');
        const ds = theoremsOf(m.pkg, m.module);
        const ax = ds.filter((d) => d.kind === 'axiom').length;
        const users = [...mods.values()].filter((x) => x.imports.includes(m.id)).map((x) => x.id);
        const where = isLocal(m.pkg) ? `${m.pkg}/${m.file}` : `deps/${m.pkg}/${m.file}`;
        $('mside').innerHTML =
            `<div class="side-head"><span class="badge mod">Module</span><span class="grow"></span>` +
            `<button type="button" class="x" data-act="mod-close" aria-label="Close">×</button></div>` +
            `<h2>${esc(m.module)}</h2>` +
            `<div class="btn-row"><button type="button" class="primary" data-act="mod-theorems" data-id="${esc(m.id)}">Show its theorems</button></div>` +
            more(
                'modgraph',
                `<dl class="facts"><dt>Package</dt><dd><button type="button" class="linkish" data-act="pkg-of" data-pkg="${esc(m.pkg)}">${dot(m.pkg)}${esc(titleOf(m.pkg))}</button></dd>` +
                    `<dt>File</dt><dd><code>${esc(where)}</code></dd>` +
                    `<dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${ds.length - ax}</dd>` +
                    `<dt>Imports</dt><dd>${m.imports.length ? `<div class="chips">${m.imports.map(chip).join('')}</div>` : 'nothing'}</dd>` +
                    `<dt>Imported by</dt><dd>${users.length ? `<div class="chips">${users.map(chip).join('')}</div>` : 'nothing'}</dd></dl>`,
            );
    }

    /** Shows a module's pop-up, or puts it away, without drawing the graph again. */
    function choose(id: string | null) {
        state.modGraphSel = id;
        renderModSide();
        mgraph.highlight(id, id ? modRelated(allModules(), id) : new Set());
    }
    /** The same, and brings the module into view if it is out of view. */
    function reveal(id: string | null) {
        choose(id);
        if (id) mgraph.reveal(id);
    }

    const acts: Acts = {
        mod: (el) => nav.go({ view: 'modules', id: el.dataset.id ?? null }),
        'mod-close': () => choose(null),
        'mod-theorems': (el) => {
            const m = allModules().get(el.dataset.id ?? '');
            if (m) nav.go({ view: 'theorems', pkg: m.pkg, module: m.module });
        },
    };
    const page: Page = {
        render(fit = false) {
            renderModGraph(fit);
            renderModSide();
        },
        close: () => choose(null),
        acts,
    };
    return { ...page, mgraph, reveal };
}
