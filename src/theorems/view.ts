// The Theorems page: the left column's list, the graph (or cards), and what a click on it does.
import { moduleOfPath, type Theorem } from '../model/source';
import { pkgOf, type Load } from '../session/session';
import type { TNode } from '../shell/nodes';
import type { App } from '../shell/page';
import { moreOpen, pkgRegion } from '../shell/parts';
import type { Kind, Scope } from '../shell/state';
import type { Tip } from '../shell/tip';
import { ForceGraph, type GraphGroup, type GraphLink, type GroupLink } from '../ui/graph';
import { $, esc } from '../ui/html';
import { reading } from '../ui/words';
import type { TheoremsData } from './data';
import { createLayout } from './layout';
import type { TheoremsPopup } from './popup';

/** `pick`: what a click on a theorem does, whether or not one is being written (src/theorems/forms.ts). */
export function createTheoremsView(
    { session, state, nav, parts, packages }: App,
    data: TheoremsData,
    { renderSide }: TheoremsPopup,
    tip: Tip,
    pick: (key: string, reveal?: boolean) => void,
) {
    const { cidOf, colorOf, depsOf, editable, isLocal, known, loadOf, modulesOf, setHolding, tagOf, titleOf } = session;
    const { chosen, currentLoad, gid, inScope, regionOf, related, splitId, underModule, writing } = data;
    const { dot, pkgName, unread } = parts;
    const { getMissing } = packages;
    const { packageRegions, packagePlaces } = createLayout(session);

    function renderScopes() {
        const L = session.loaded;
        const count = (f: (d: Theorem) => boolean) => L.decls.filter(f).length;
        const s = state.scope;
        const on = (k: Scope['kind'], n?: string) =>
            s.kind === k && (n === undefined || ('name' in s && s.name === n)) ? ' on' : '';
        const mineMods = Object.keys(session.files).map(moduleOfPath).sort();
        const deps = L.names.filter((n) => n !== session.mine);
        // Opening and creating start here, and only here. A set's name shows all of it, and its panel.
        const sets =
            `<h3>Belief sets</h3>` +
            session.open
                .map(
                    (r) =>
                        `<button type="button" data-ws="${esc(r)}" class="ws${r === session.mine ? ' cur' : ''}${r === session.mine && s.kind === 'all' ? ' on' : ''}"${r === session.mine ? ' aria-current="true"' : ''}>${dot(r)}${esc(titleOf(r))} <span>${loadOf(r).decls.length}</span></button>`,
                )
                .join('') +
            `<button type="button" class="add" data-act="open-ws">+ Open or create</button>`;
        // A package looked at on its own, from a search or the Packages view: no open set has it.
        const looking =
            s.kind === 'browse'
                ? `<h3>Looking at</h3><div class="looking"><button type="button" class="on" data-act="pkg-of" data-pkg="${esc(s.name)}" title="${esc(cidOf(s.name))}">${dot(s.name)}${s.module ? `<em class="pk"><code>${esc(s.module)}</code><small>in ${esc(titleOf(s.name))}</small></em>` : pkgName(s.name)}</button>` +
                  `<button type="button" class="x small" data-act="stop-looking" aria-label="Stop looking at it">×</button></div>`
                : '';
        if (!session.mine) return void ($('scopes').innerHTML = sets + looking);
        $('scopes').innerHTML =
            sets +
            looking +
            `<h3>Modules</h3>` +
            mineMods
                .map(
                    (m) =>
                        `<button type="button" data-scope="module" data-name="${esc(m)}" class="${on('module', m)}">${dot(session.mine)}${esc(m)} <span>${count((d) => d.module === m)}</span></button>`,
                )
                .join('') +
            (editable() ? `<button type="button" class="add" data-act="new-module">+ New module</button>` : '') +
            (deps.length
                ? `<details class="deps" data-more="deps"${moreOpen.has('deps') || s.kind === 'package' ? ' open' : ''}><summary>Dependencies <span>${deps.length}</span></summary>` +
                  deps
                      .map(
                          (n) =>
                              `<button type="button" data-scope="package" data-name="${esc(n)}" class="${on('package', n)}" title="${esc(cidOf(n))}">${dot(n)}${pkgName(n)} <span>${count((d) => pkgOf(d) === n)}</span></button>`,
                      )
                      .join('') +
                  `</details>`
                : '');
    }

    function renderHead() {
        const kinds: [Kind, string][] = [
            ['all', 'All'],
            ['axiom', 'Axioms'],
            ['inference', 'Inferences'],
        ];
        // Which kinds to show is a list's question: the graph shows them all, each drawn as what it is.
        $('kinds').hidden = state.mode !== 'cards';
        $('kinds').innerHTML = kinds
            .map(
                ([k, l]) =>
                    `<button type="button" data-kind="${k}" class="${state.kindFilter === k ? 'on' : ''}">${l}</button>`,
            )
            .join('');
        for (const b of $('modes').children) b.classList.toggle('on', (b as HTMLElement).dataset.mode === state.mode);
        $('stage').classList.toggle('off', state.mode !== 'graph');
        $('cards').hidden = state.mode !== 'cards';
        if (state.scope.kind === 'browse') void getMissing(state.scope.name);
        const why = state.scope.kind === 'browse' ? unread(state.scope.name) : '';
        $('unread').hidden = !why;
        $('unread').innerHTML = why;
    }

    // ---------- The graph ----------

    const tgraph = new ForceGraph<TNode>($<SVGSVGElement>('stage'), {
        linkDistance: 34,
        charge: 320,
        anchor: 0.2,
        collide: 16,
        labelRoom: 30,
        renderNode(g, n, make) {
            if (n.t === 'empty') {
                make('circle', { class: 'body', r: n.r }, g);
                make('text', { class: 'plus', y: 4.5 }, g).textContent = '+';
                make('text', { class: 'label', y: n.r + 14 }, g).textContent = 'no theorems yet';
                return;
            }
            const d = n.d;
            if (d.prop === 'false') {
                make('circle', { class: 'body', r: n.r }, g);
                make('text', { class: 'falsum', y: 5 }, g).textContent = '⊥';
            } else if (d.kind === 'axiom') make('circle', { class: 'body', r: n.r }, g);
            else {
                make('circle', { class: 'body', r: n.r - 1.5 }, g);
                make('text', { class: 'therefore', y: 4.5 }, g).textContent = '∴';
            }
            make('text', { class: 'label', y: n.r + 14 }, g).textContent = d.name;
        },
        onClick: graphClick,
        onGroupClick: groupClick,
        onBoxSelect: boxChosen,
        onHover: tip,
    });

    const radius = (d: Theorem, L: Load) => 9 + 2.4 * Math.sqrt((L.usedBy.get(d.key) || []).length);

    /**
     * The graph. Every package is drawn once, as a box round its modules: an open folder, whose theorems can be
     * edited, as a dashed box; each package it depends on as a smaller box of its own, with an arrow from what depends
     * to what it depends on. Two open folders that depend on one package point to the same box, so a theorem is drawn
     * once however many sets hold it. The complete view draws every open belief set; narrower views draw what is in
     * scope in the set being worked in (or in the package being browsed), and what links to it.
     */
    function renderGraph(fit = false) {
        const s = state.scope;
        const browse = s.kind === 'browse';
        const views =
            s.kind === 'all'
                ? session.open.map((r) => ({ r, L: r === session.mine ? session.loaded : loadOf(r) }))
                : [{ r: browse ? s.name : session.mine, L: currentLoad() }];
        const shown = new Map<string, { d: Theorem; L: Load; ghost: boolean }>();
        // The set being worked in goes first: a theorem two sets hold is sized by how much it is used there.
        for (const { L } of [...views].sort((a, b) => Number(b.r === session.mine) - Number(a.r === session.mine))) {
            const core = L.decls.filter(inScope);
            const keys = new Set(core.map((d) => d.key));
            for (const d of core) {
                const id = gid(d.key, L);
                if (shown.get(id)?.ghost !== false) shown.set(id, { d, L, ghost: false });
            }
            // Theorems outside the scope that link to it come along, small, so the links have somewhere to go.
            for (const d of core)
                for (const k of [...d.uses, ...(L.usedBy.get(d.key) || [])]) {
                    const g = L.byKey.get(k);
                    if (g && !keys.has(k) && !shown.has(gid(k, L))) shown.set(gid(k, L), { d: g, L, ghost: true });
                }
        }
        // Modules of an open folder with no theorems yet still get a circle, with a placeholder in it.
        const empties = new Map<string, string[]>();
        if (!browse)
            for (const { r, L } of views) {
                const ms = modulesOf(r).filter(
                    (m) =>
                        !L.decls.some((d) => d.module === m && pkgOf(d) === r) &&
                        (s.kind === 'all' || (s.kind === 'module' && (m === s.name || m.startsWith(`${s.name}.`)))),
                );
                if (ms.length) empties.set(r, ms);
            }

        const modules = new Map<string, Set<string>>();
        const count = new Map<string, number>();
        const add = (p: string, m: string) => (modules.get(p) ?? modules.set(p, new Set()).get(p)!).add(m);
        for (const { d } of shown.values()) {
            add(pkgOf(d), d.module);
            count.set(`${pkgOf(d)}::${d.module}`, (count.get(`${pkgOf(d)}::${d.module}`) ?? 0) + 1);
        }
        for (const [r, ms] of empties) for (const m of ms) add(r, m);
        const pkgs = [...modules.keys()];
        const inner = new Map(
            pkgs.map((p) => [p, packageRegions(p, [...modules.get(p)!].sort(), (m) => count.get(`${p}::${m}`) ?? 0)]),
        );
        // A box is a little bigger than its modules: room for its name, and for theorems to move.
        const { at, rows } = packagePlaces(
            pkgs,
            views.map((v) => v.r),
            (p) => ({
                w: 2 * inner.get(p)!.halfW + (isLocal(p) ? 90 : 60),
                h: 2 * inner.get(p)!.halfH + (isLocal(p) ? 130 : 90),
            }),
        );
        // A theorem gathers in its module, from the middle of its package's box, wherever the box moves to.
        const anchor = (p: string, m: string) => {
            const a = inner.get(p)!.anchors.get(m) ?? { x: 0, y: 0 };
            return { x: a.x, y: a.y, s: 1, in: pkgRegion(p) };
        };

        const groups: GraphGroup[] = [];
        const groupLinks: GroupLink[] = [];
        for (const p of rows.flat()) {
            const row = rows.findIndex((r) => r.includes(p));
            groups.push(
                isLocal(p)
                    ? {
                          id: pkgRegion(p),
                          row,
                          at: at.get(p),
                          box: true,
                          label: titleOf(p),
                          style: `--c:${colorOf(p)}`,
                          cls: `ws${p === session.mine ? ' cur' : ''}`,
                          what: p === session.mine ? 'the draft being worked in' : 'work in this draft',
                      }
                    : {
                          id: pkgRegion(p),
                          row,
                          at: at.get(p),
                          rect: true,
                          label: titleOf(p),
                          style: `--c:${colorOf(p)}`,
                          cls: 'pkg',
                          what: 'show this package in the Packages view',
                      },
                ...inner.get(p)!.groups,
            );
            if (known(p))
                for (const c of depsOf(p))
                    if (modules.has(c)) groupLinks.push({ source: pkgRegion(p), target: pkgRegion(c) });
        }

        const nodes: TNode[] = [],
            links: GraphLink[] = [];
        for (const [id, { d, L, ghost }] of shown) {
            const p = pkgOf(d);
            nodes.push({
                t: 'theorem',
                id,
                d,
                pkg: p,
                key: d.key,
                group: `${p}::${d.module}`,
                r: ghost ? 7 : radius(d, L),
                anchor: anchor(p, d.module),
                labelWidth: d.name.length * 7,
                cls: `t ${d.kind === 'axiom' ? 'ax' : 'inf'}${d.prop === 'false' ? ' contra' : ''}${isLocal(p) ? ' mine' : ''}${ghost ? ' ghost' : ''}${browse ? ' outside' : ''}`,
                style: `--c:${colorOf(p)}`,
                aria: `${d.prop === 'false' ? 'Contradiction' : d.kind === 'axiom' ? 'Axiom' : 'Inference'} ${d.name}: ${d.prop}, in ${titleOf(p)}`,
            });
            // Links across modules pull gently, so each module's theorems stay together in their region.
            for (const u of d.uses) {
                const target = gid(u, L);
                if (shown.has(target))
                    links.push({
                        source: id,
                        target,
                        strength: target === `${p}::${u}` && L.byKey.get(u)?.module === d.module ? undefined : 0.03,
                    });
            }
        }
        for (const [r, ms] of empties)
            for (const m of ms)
                nodes.push({
                    t: 'empty',
                    id: `${r}::+${m}`,
                    ws: r,
                    module: m,
                    group: `${r}::${m}`,
                    r: 10,
                    anchor: anchor(r, m),
                    labelWidth: 100,
                    cls: 'empty',
                    style: `--c:${colorOf(r)}`,
                    aria: `${m}: a module with no theorems yet`,
                });
        state.shown = new Map([...shown].map(([id, v]) => [id, v.d]));
        tgraph.setData(nodes, links, groups, { fit, groupLinks });
        // With several sets open, the one being worked in is what is read: the rest are a zoom or a pan away.
        if (fit && s.kind === 'all') frame(session.mine);
        highlightGraph();
    }

    /** Whether a click adds to what is selected, or takes away from it: with shift, ctrl or cmd held. */
    const adding = (e?: Event) =>
        !!e && ((e as MouseEvent).shiftKey || (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey);
    /** A click in the graph. A theorem only another open set holds moves the work there, unless a form is open. */
    function graphClick(id: string | null, e?: Event): void {
        if (!id) {
            if (!state.form && !adding(e)) select(null);
            return;
        }
        const [pkg, key] = splitId(id);
        if (adding(e) && !state.form) {
            // Several at once: only theorems of the set being worked in.
            if (currentLoad().byKey.has(key) && gid(key) === id) toggleChosen(key);
            return;
        }
        if (key.startsWith('+')) {
            if (state.form) return;
            nav.activate(pkg);
            nav.render();
            return selectModule(key.slice(1));
        }
        // A click on a node only opens its pop-up: the view stays where it is.
        if (currentLoad().byKey.has(key) && gid(key) === id) return pick(key, false);
        if (writing()) {
            $('f-status').className = 'status bad';
            $('f-status').textContent =
                `${key} isn't in ${titleOf(session.mine)}'s belief set, so a proof there can't use it. Open it and use "Edit a copy" to write your own version.`;
            return;
        }
        if (state.form) return;
        const r = setHolding(pkg);
        if (!r) return;
        nav.activate(r);
        nav.render();
        select(key, false);
    }
    function groupClick(id: string): void {
        if (state.form) return;
        if (id.startsWith('#pkg:')) {
            const p = id.slice('#pkg:'.length);
            if (isLocal(p) && session.open.includes(p)) {
                nav.activate(p);
                state.sel = null;
                state.modSel = null;
                state.setSel = true;
                return nav.render();
            }
            state.pkgSel = p;
            return nav.setView('packages');
        }
        const [pkg, path] = splitId(id);
        if (state.scope.kind !== 'browse') {
            const r = isLocal(pkg) ? pkg : setHolding(pkg);
            if (r && r !== session.mine) {
                nav.activate(r);
                nav.render();
            }
        }
        selectModule(path);
    }

    function highlightGraph() {
        const L = currentLoad();
        const off = new Set<string>();
        if (state.kindFilter !== 'all') for (const [id, d] of state.shown) if (d.kind !== state.kindFilter) off.add(id);
        tgraph.markGroup(state.sel || !state.modSel ? null : regionOf(state.modSel));
        if (!state.sel && state.modSel) {
            // A module is selected: its theorems stay lit, and so does what they link to.
            const m = state.modSel;
            const lit = new Set(L.decls.filter((d) => underModule(d, m)).map((d) => gid(d.key)));
            return tgraph.highlight('', lit, off);
        }
        const rel = new Set([...related(L).keys()].map((k) => gid(k)));
        const also = new Set(chosen().map((k) => gid(k)));
        tgraph.highlight(state.sel ? gid(state.sel) : null, rel, off, also);
    }

    // ---------- Cards ----------

    function renderCards() {
        const L = currentLoad();
        const browse = state.scope.kind === 'browse';
        let list = L.decls.filter(inScope);
        if (state.kindFilter !== 'all') list = list.filter((d) => d.kind === state.kindFilter);
        const groups = new Map<string, Theorem[]>();
        for (const d of list) (groups.get(d.module) || groups.set(d.module, []).get(d.module)!).push(d);
        const mineFirst = (m: string) => (pkgOf(groups.get(m)![0]!) === session.mine ? 0 : 1);
        const order = [...groups.keys()].sort((a, b) => mineFirst(a) - mineFirst(b) || a.localeCompare(b));
        const rel = related(L);
        $('cards').className = state.sel && !browse ? 'dim' : '';
        $('cards').innerHTML =
            (order.length === 0 ? `<p class="empty">Nothing here yet.</p>` : '') +
            order
                .map((m) => {
                    const ds = groups.get(m)!;
                    const pkg = pkgOf(ds[0]!);
                    const where = pkg === session.mine ? session.mine : `${browse ? 'pinned' : 'deps'}/${tagOf(pkg)}`;
                    return (
                        `<section class="mod"><div class="mod-head">${dot(pkg)}<b>${esc(m)}</b><span>${esc(where)}</span></div><div class="grid">` +
                        ds.map((d) => card(d, browse, rel)).join('') +
                        `</div></section>`
                    );
                })
                .join('');
    }
    function card(d: Theorem, browse: boolean, rel: Map<string, string>) {
        const cls = browse ? 'browse' : d.kind === 'axiom' ? 'ax' : 'inf';
        const kind = browse
            ? d.kind === 'axiom'
                ? 'Axiom'
                : '∴ Inference'
            : d.kind === 'axiom'
              ? 'Axiom'
              : `∴ Inference · rests on ${d.restsOn.length}`;
        const r = rel.get(d.key);
        return (
            `<button type="button" class="card ${cls}${chosen().includes(d.key) ? ' sel' : ''}${r ? ' rel' : ''}" style="--c:${colorOf(pkgOf(d))}" data-key="${esc(d.key)}"${r ? ` data-rel="${r}"` : ''}>` +
            `<span class="kind">${esc(kind)}</span><span class="say">${reading(d.view || d.prop)}</span>` +
            (d.desc ? `<span class="desc">${esc(d.desc)}</span>` : '') +
            `<span class="nm">${esc(d.name)}</span></button>`
        );
    }

    // ---------- Selecting ----------

    function select(key: string | null, reveal = true) {
        if (state.view !== 'beliefs') nav.setView('beliefs');
        // A plain click selects one theorem: the one clicked, or nothing if it was the only one selected.
        const several = chosen().length > 1;
        state.also = [];
        if (key && !currentLoad().byKey.has(key)) {
            state.scope = { kind: 'all' };
            state.sel = key;
            nav.render(true);
        } else {
            state.sel = state.sel === key && !several ? null : key;
            state.modSel = null;
            state.setSel = false;
            if (state.mode === 'graph') highlightGraph();
            else renderCards();
            renderSide();
        }
        if (reveal && state.sel && state.mode === 'graph') tgraph.reveal(gid(state.sel));
    }

    /** Frames a draft or a package in the graph, about one of its theorems if it is too big to read whole. */
    function frame(pkg: string, key?: string) {
        if (state.mode === 'graph') tgraph.frameGroup(pkgRegion(pkg), { on: key && gid(key) });
    }

    function selectModule(m: string) {
        state.setSel = false;
        state.modSel = state.modSel === m && !state.sel ? null : m;
        state.sel = null;
        highlightGraph();
        renderSide();
    }
    /** Selects these theorems together, the last as the one the pop-up stands beside. */
    function setChosen(keys: string[]) {
        state.sel = keys.at(-1) ?? null;
        state.also = keys.slice(0, -1);
        state.alsoFor = state.sel;
        state.modSel = null;
        state.setSel = false;
        $('tip').hidden = true;
        if (state.mode === 'graph') highlightGraph();
        else renderCards();
        renderSide();
    }
    /** Adds a theorem to what is selected, or takes it away if it is selected. */
    function toggleChosen(key: string) {
        const keys = chosen();
        setChosen(keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);
    }
    /** The theorems in a box drawn on the graph: added to what is selected. */
    function boxChosen(ids: string[]) {
        if (state.form) return;
        const L = currentLoad();
        const keys = ids.map((id) => splitId(id)[1]).filter((k, i) => L.byKey.has(k) && gid(k) === ids[i]);
        const was = chosen();
        if (keys.length) setChosen([...was, ...keys.filter((k) => !was.includes(k))]);
    }

    /** Draws the page: the list, the graph or the cards, and the pop-up. */
    function render(fit = false) {
        renderScopes();
        renderHead();
        if (state.mode === 'graph') renderGraph(fit);
        else renderCards();
        renderSide();
    }
    return {
        frame,
        tgraph,
        render,
        renderScopes,
        renderHead,
        renderCards,
        highlightGraph,
        select,
        selectModule,
        setChosen,
        toggleChosen,
        adding,
    };
}
export type TheoremsView = ReturnType<typeof createTheoremsView>;
