// The Packages page: every package, linked to what it depends on, and the pop-up of the one clicked.
import { pkgOf } from '../session/session';
import type { PkgNode } from '../shell/nodes';
import type { Acts, App, Page } from '../shell/page';
import { more, wholeCid } from '../shell/parts';
import type { Tip } from '../shell/tip';
import { ForceGraph, type GraphLink } from '../ui/graph';
import { $, esc } from '../ui/html';

export function createPackagesView({ session, state, nav, parts, packages }: App, tip: Tip) {
    const { browseLoad, cidOf, colorOf, depsOf, holderOf, holds, isLocal, known, loadOf, local, modulesOf } = session;
    const { titleOf, wants } = session;
    const { getMissing, notFound, pkgCount, pkgLayout, pkgRelated } = packages;
    const { nodeLine, pkgChip, unread } = parts;

    const pgraph = new ForceGraph<PkgNode>($<SVGSVGElement>('pstage'), {
        linkDistance: 80,
        charge: 1800,
        anchor: 0.2,
        collide: 34,
        labelRoom: 44,
        renderNode(g, n, make) {
            make('circle', { class: 'body', r: n.r }, g);
            make('text', { class: 'count', y: 5 }, g).textContent = String(n.count);
            make('text', { class: 'label', y: n.r + 18 }, g).textContent = n.title;
            make('text', { class: 'sub', y: n.r + 34 }, g).textContent = n.sub;
        },
        onClick: (id) => {
            // A package shows its panel; the background puts it away.
            state.pkgSel = id;
            renderPkgSide();
            pgraph.highlight(id, pkgRelated(id));
        },
        onHover: tip,
    });

    /** What to say when there is no package to draw: whether the node was asked, didn't answer, or holds none. */
    function noPackages(): string {
        const n = session.node;
        if (!n) return `<p>Looking for packages in your IPFS node…</p>`;
        if (n.error)
            return (
                `<p>The packages your IPFS node keeps show here, with nothing open. ` +
                (n.api ? `No node answers at <code>${esc(n.api)}</code>.` : `It can't be asked: ${esc(n.error)}`) +
                `</p><p>Start it (<code>ipfs daemon</code>) and they appear.</p>`
            );
        return (
            `<p>Your IPFS node keeps no DPM packages yet. The ones you <b>Pack</b> show here, with nothing open.</p>` +
            `<p><code>dpm install</code> puts packages in a folder without keeping them in the node: open the folder to ` +
            `see them, or run <code>dpm tree --flat | ipfs pin add</code> in it to keep them.</p>`
        );
    }
    function renderPkgGraph(fit: boolean) {
        const { roots, tree, pins, place } = pkgLayout();
        // Dependencies flow left to right by depth; pinned packages outside the tree float in a band above.
        const nodes: PkgNode[] = [...tree, ...pins].map((n) => {
            const inTree = tree.includes(n);
            const root = roots.includes(n);
            const count = pkgCount(n);
            return {
                t: 'pkg',
                id: n,
                count,
                r: 20 + 3.2 * Math.sqrt(count),
                title: titleOf(n),
                labelWidth: titleOf(n).length * 8.5,
                anchor: place(n, 210, 170),
                sub: holds(n, 2) || 'no modules',
                status: root
                    ? n === session.mine
                        ? 'the set being worked in'
                        : 'an open belief set'
                    : inTree
                      ? 'a dependency, in a set'
                      : 'pinned, outside every open set',
                cls: `p ${root ? `root${n === session.mine ? ' cur' : ''}` : inTree ? 'tree' : 'pin'}`,
                style: `--c:${colorOf(n)}`,
                aria: `${titleOf(n)}, ${root ? 'an open belief set' : inTree ? 'a dependency' : 'pinned, not a dependency'}`,
            };
        });
        const links: GraphLink[] = [];
        for (const n of nodes)
            for (const c of depsOf(n.id))
                links.push({
                    source: n.id,
                    target: c,
                    cls: tree.includes(n.id) ? '' : 'pin',
                    bend: tree.includes(n.id) ? 0 : 24,
                });
        pgraph.setData(nodes, links, [], { fit });
        $('pempty').hidden = nodes.length > 0;
        $('pempty').innerHTML = nodes.length ? '' : noPackages();
        pgraph.highlight(state.pkgSel, pkgRelated(state.pkgSel));
    }
    function renderPkgSide() {
        const n = state.pkgSel;
        if (!n || !known(n)) return void ($('pside').innerHTML = '');
        const holder = holderOf(n);
        void getMissing(n);
        const decls = (holder || browseLoad(n)).decls.filter((d) => pkgOf(d) === n);
        const mods = [...new Set([...decls.map((d) => d.module), ...modulesOf(n)])].sort();
        const sets = session.open.filter((r) => r !== n && loadOf(r).names.includes(n));
        const users = [...session.locals.keys(), ...session.packages.map((p) => p.cid)].filter(
            (m) => depsOf(m).includes(n) && session.open.some((r) => loadOf(r).names.includes(m)),
        );
        const ax = decls.filter((d) => d.kind === 'axiom').length;
        const open = session.open.includes(n);
        const status = open
            ? ['root', isLocal(n) ? 'Draft' : 'Belief set']
            : sets.length
              ? ['tree', 'Dependency']
              : ['browse', 'Pinned'];
        $('pside').innerHTML =
            `<div class="side-head"><span class="badge ${status[0]}" style="--c:${colorOf(n)}">${esc(status[1])}</span><span class="grow"></span>` +
            `<button type="button" class="x" data-act="pkg-close" aria-label="Close">×</button></div>` +
            `<h2>${esc(titleOf(n))}</h2>` +
            (mods.length ? `<p class="note">${esc(mods.join(', '))}</p>` : '') +
            (!isLocal(n) && !holder && unread(n) ? `<p class="note bad">${unread(n)}</p>` : '') +
            `<div class="btn-row"><button type="button" class="primary" data-act="show-pkg" data-pkg="${esc(n)}">Show its theorems</button>` +
            (open || !isLocal(n)
                ? ''
                : `<button type="button" class="ghost" data-act="open-pkg" data-pkg="${esc(n)}">Open it</button>`) +
            (isLocal(n)
                ? ''
                : `<button type="button" class="ghost" data-act="unpack" data-pkg="${esc(n)}" title="dpm unpack: its files in a new folder, to change and pack as a new package">Start a draft from it</button>` +
                  `<button type="button" class="ghost" data-act="rebase" data-pkg="${esc(n)}" title="Swap a package in its tree for another, and rebuild everything between">Rebase</button>`) +
            `</div>` +
            more(
                'package',
                `<dl class="facts">${isLocal(n) ? `<dt>Folder</dt><dd><code>${esc(local(n).path)}</code></dd>` : `<dt>CID</dt><dd>${wholeCid(cidOf(n))} <button type="button" class="ghost small" data-copy="${esc(cidOf(n))}">Copy</button></dd>`}` +
                    `<dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${decls.length - ax}</dd>` +
                    `<dt>Modules</dt><dd>${mods.length ? `<div class="chips">${mods.map((m) => `<button type="button" class="chip" data-act="mod" data-id="${esc(`${n}::${m}`)}">${esc(m)}</button>`).join('')}</div>` : 'none'}</dd>` +
                    `<dt>Depends on</dt><dd>${wants(n).length ? `<div class="chips">${wants(n).map(pkgChip).join('')}</div>` : 'nothing'}</dd>` +
                    (users.length
                        ? `<dt>Used by</dt><dd><div class="chips">${users.map(pkgChip).join('')}</div></dd>`
                        : '') +
                    (sets.length ? `<dt>In</dt><dd>${sets.map((r) => esc(titleOf(r))).join(', ')}</dd>` : '') +
                    `</dl>`,
            ) +
            nodeLine();
    }

    /** Shows a package's pop-up, or puts it away, without drawing the graph again. */
    function choose(n: string | null) {
        state.pkgSel = n;
        renderPkgSide();
        pgraph.highlight(n, pkgRelated(n));
    }

    const acts: Acts = {
        node: () => void nav.askNode(),
        get: (el) => {
            notFound.delete(el.dataset.pkg ?? '');
            void getMissing(el.dataset.pkg ?? '');
            nav.render();
        },
        'pkg-of': (el) => nav.go({ view: 'packages', pkg: el.dataset.pkg ?? null }),
        'pkg-close': () => choose(null),
        'show-pkg': (el) => nav.go({ view: 'theorems', pkg: el.dataset.pkg ?? '' }),
    };
    const page: Page = {
        render(fit = false) {
            renderPkgGraph(fit);
            renderPkgSide();
        },
        close: () => choose(null),
        acts,
    };
    return { ...page, pgraph, choose, renderPkgGraph };
}
