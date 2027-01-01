// The Packages page: every package, linked to what it depends on, or as a list when they are many or the window is
// a phone's; and the pop-up of the one clicked, or of a rebase.
import { nicknames } from '../model/nicknames';
import { pkgOf } from '../session/session';
import type { PkgNode } from '../shell/nodes';
import type { Acts, App, Page } from '../shell/page';
import { more, wholeCid } from '../shell/parts';
import { phone } from '../shell/popups';
import type { Tip } from '../shell/tip';
import { ForceGraph, type GraphLink } from '../ui/graph';
import { $, esc, field } from '../ui/html';
import { groupPackages, titleOfModules, type PackageGroup } from './groups';
import { differsHtml, packageList, showsAsList, wirePackageList } from './picker';
import { rebaseLine, rebaseView, type RebaseRun } from './rebase-view';
import { badgesOf } from './words';

export function createPackagesView({ session, state, nav, parts, packages: data }: App, tip: Tip) {
    const { browseLoad, cidOf, colorOf, depsOf, holderOf, holds, isLocal, known, loadOf, local, modulesOf } = session;
    const { titleOf, wants } = session;
    const { getMissing, notFound, pkgCount, pkgLayout, pkgRelated } = data;
    const nicks = nicknames();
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
            choose(id);
        },
        onHover: tip,
    });
    // The list stands where the graph does, and a line about a rebase in the left column, seen from every page.
    const list = document.createElement('div');
    list.id = 'plist';
    list.hidden = true;
    // The packages the node has that can't be shown are said, not left out in silence.
    const unreadLine = document.createElement('p');
    unreadLine.id = 'punread';
    $('pcanvas').append(unreadLine, list);
    const line = document.createElement('div');
    line.id = 'rebase-line';
    line.setAttribute('role', 'status');
    $('new-btn').after(line);

    /** Every package Revival has, grouped: what the list, the forms and the pop-ups say of them. */
    const groups = (of = session.packages): PackageGroup[] => {
        const names = nicks.all();
        return groupPackages(
            of.map((p) => ({
                cid: p.cid,
                modules: modulesOf(p.cid),
                theorems:
                    data.readState(p.cid).k === 'ok'
                        ? (holderOf(p.cid) || browseLoad(p.cid)).decls
                              .filter((d) => pkgOf(d) === p.cid)
                              .map(({ module, name, prop }) => ({ module, name, prop }))
                        : undefined,
                deps: p.deps,
                kept: data.keptOf(p.cid),
                nickname: names.get(p.cid),
            })),
            [...session.locals.values()].filter((f) => session.open.includes(f.name)),
        );
    };
    /** A package's name for people, as text: its nickname, or the modules it holds. */
    const nameOf = (cid: string) => nicks.get(cid) ?? (known(cid) ? titleOfModules(modulesOf(cid)) : 'A package');
    const draftsUsing = (n: string) => session.open.filter((r) => r !== n && isLocal(r) && loadOf(r).names.includes(n));

    /** What to say when there is no package to draw: whether the node was asked, didn't answer, or holds none. */
    function noPackages(): string {
        const n = session.node;
        if (!n) return `<p>Looking in your IPFS node…</p>`;
        if (n.error)
            return n.api
                ? `<p title="ipfs daemon">No IPFS node answers at <code>${esc(n.api)}</code>. Start it, and the packages it keeps show here.</p>`
                : `<p>Your IPFS node can't be asked: ${esc(n.error)}</p>`;
        if (n.unlisted)
            return `<p>Your IPFS node answers, but doesn't let dpm list what it keeps.</p>${more('unlisted', `<p>${esc(n.unlisted)}</p>`)}`;
        return `<p>Your IPFS node keeps no packages yet. The ones you <b>Pack</b> show here.</p>`;
    }

    let drawn = ''; // the list as it was last drawn: the same again is left alone
    /** The list, where it was scrolled to and with what was typed in its filter. */
    function renderPkgList() {
        const html = packageList({
            id: 'pkgs',
            label: 'packages',
            choice: 'open',
            drafts: session.open.filter(isLocal).map((name) => ({ name, modules: holds(name) })),
            parts: [{ groups: groups() }],
            chosen: state.pkgSel ? [state.pkgSel] : [],
        });
        if (html === drawn) return;
        drawn = html;
        const was = list.querySelector<HTMLInputElement>('.pkg-filter');
        const at = list.querySelector('.pkg-rows')?.scrollTop ?? 0;
        const focus = list.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
        list.innerHTML = html;
        const filter = list.querySelector<HTMLInputElement>('.pkg-filter');
        if (filter && was) filter.value = was.value;
        wirePackageList(list.firstElementChild as HTMLElement);
        list.querySelector('.pkg-rows')!.scrollTop = at;
        if (focus === was) filter?.focus();
        else if (focus?.dataset.pkg)
            list.querySelector<HTMLElement>(`[data-pkg="${CSS.escape(focus.dataset.pkg)}"]`)?.focus({
                preventScroll: true,
            });
    }
    /** Draws the graph, or the list in its place. */
    function renderPkgs(fit: boolean) {
        const bad = data.unread;
        unreadLine.innerHTML = bad.length
            ? `<span title="${esc(bad.map((u) => `${u.cid}: ${u.error}`).join('\n'))}">${bad.length} package${bad.length === 1 ? '' : 's'} in your node couldn't be read.</span> <button type="button" class="linkish" data-act="node">Try again</button>`
            : '';
        const shown = new Set([...session.open, ...session.packages.map((p) => p.cid)]).size;
        const asList = shown > 0 && showsAsList(shown, phone.matches);
        list.hidden = !asList;
        $('packages').classList.toggle('as-list', asList);
        if (asList) {
            $('pempty').hidden = true;
            renderPkgList();
        } else renderPkgGraph(fit);
    }
    function renderPkgGraph(fit: boolean) {
        const { roots, tree, pins, place } = pkgLayout();
        // Dependencies flow left to right by depth; pinned packages outside the tree float in a band above.
        const nodes: PkgNode[] = [...tree, ...pins].map((n) => {
            const inTree = tree.includes(n);
            const root = roots.includes(n);
            const count = pkgCount(n);
            const nick = isLocal(n) ? undefined : nicks.get(n);
            const status = root
                ? 'a draft'
                : badgesOf(data.keptOf(n), draftsUsing(n))
                      .map((b) => b.text)
                      .join(', ')
                      .toLowerCase();
            return {
                t: 'pkg',
                id: n,
                count,
                r: 20 + 3.2 * Math.sqrt(count),
                title: nick ?? titleOf(n),
                labelWidth: (nick ?? titleOf(n)).length * 8.5,
                anchor: place(n, 210, 170),
                sub: `${nick ? `${titleOf(n)} ` : ''}${holds(n, 2) || 'no modules'}`,
                status,
                cls: `p ${root ? `root${n === session.mine ? ' cur' : ''}` : inTree ? 'tree' : 'pin'}${isLocal(n) || nick ? '' : ' by-cid'}`,
                style: `--c:${colorOf(n)}`,
                aria: [nick, titleOf(n), status].filter(Boolean).join(', '),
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

    // ---------- The pop-up ----------

    // A rebase goes on while other things are looked at, so it is kept here, not in its pop-up.
    let run: RebaseRun | null = null;
    let showsRun = false; // whether the pop-up shows it, rather than a package
    let stopping: string | null = null; // the package whose Stop keeping was clicked once
    let failed: { cid: string; text: string } | null = null; // what couldn't be kept, or let go, and why

    function renderPkgSide() {
        line.innerHTML = run && !(showsRun && ['packages', 'map'].includes(state.view)) ? rebaseLine(run, nameOf) : '';
        if (showsRun && run) return void ($('pside').innerHTML = rebaseView(run, nameOf));
        const n = state.pkgSel;
        if (!n || !known(n)) return void ($('pside').innerHTML = '');
        void getMissing(n);
        $('pside').innerHTML = sideHtml(n);
    }

    function sideHtml(n: string): string {
        const draft = isLocal(n);
        // On the map, this is all there is about a draft: elsewhere the Theorems page says the rest.
        const onMap = state.view === 'map';
        const read = !draft && !holderOf(n) ? data.readState(n) : ({ k: 'ok' } as const);
        const decls = (holderOf(n) || browseLoad(n)).decls.filter((d) => pkgOf(d) === n);
        const mods = modulesOf(n);
        const users = session.packages.map((p) => p.cid).filter((m) => depsOf(m).includes(n));
        const drafts = [...session.locals.keys()].filter((r) => r !== n && depsOf(r).includes(n));
        // Only those that hold the same modules are compared: nothing else has to be loaded for it.
        const same = [...mods].sort().join('\n');
        const [group] = draft
            ? []
            : groups(session.packages.filter((p) => [...modulesOf(p.cid)].sort().join('\n') === same));
        const self = group?.packages.find((p) => p.cid === n);
        const nick = draft ? undefined : nicks.get(n);
        const ax = decls.filter((d) => d.kind === 'axiom').length;
        const kept = draft ? undefined : data.keptOf(n);
        const badges = draft
            ? `<span class="badge root" style="--c:${colorOf(n)}">Draft</span>`
            : badgesOf(kept, draftsUsing(n))
                  .map(
                      (b) =>
                          `<span class="badge ${b.text === 'Not kept' ? 'browse' : 'mod'}" title="${esc(b.tip)}">${esc(b.text)}</span>`,
                  )
                  .join('');
        const differs = self?.differs ? differsHtml(self.differs) : '';
        const alike = group && group.packages.length > 1;
        const count = read.k === 'ok' || decls.length ? `${read.k === 'ok' ? '' : 'at least '}` : null;
        const button = (act: string, text: string, cls = 'ghost', title = '') =>
            `<button type="button" class="${cls}" data-act="${act}" data-pkg="${esc(n)}"${title ? ` title="${esc(title)}"` : ''}>${text}</button>`;
        return (
            `<div class="side-head">${badges}<span class="grow"></span>` +
            `<button type="button" class="x" data-act="pkg-close" aria-label="Close">×</button></div>` +
            `<h2${draft ? '' : ' class="pkg-cid"'}>${esc(titleOf(n))}</h2>` +
            (nick ? `<p class="pkg-nick">${esc(nick)}</p>` : '') +
            (mods.length ? `<p class="note">${esc(mods.join(', '))}</p>` : '') +
            (alike
                ? `<p class="note pkg-alike">${group.packages.length - 1 === 1 ? 'Another package holds' : `${group.packages.length - 1} other packages hold`} the same modules${differs ? `. This one ${differs}` : ''}.</p>`
                : '') +
            (onMap ? sharedLine(n, mods) + (draft ? contraLine(n) : '') : '') +
            (read.k === 'ok' ? '' : `<p class="note bad">${unread(n)}</p>`) +
            `<div class="btn-row">${button('show-pkg', 'Show its theorems', 'primary')}` +
            (draft && !session.open.includes(n) ? button('open-pkg', 'Open it') : '') +
            (draft
                ? onMap
                    ? draftButtons(n)
                    : ''
                : button(
                      'unpack',
                      'Start a draft from it',
                      'ghost',
                      'Its files in a new folder, to change and pack as a new package',
                  ) +
                  button(
                      'rebase',
                      'Rebase',
                      'ghost',
                      'Make a new package from it, with something it depends on swapped',
                  ) +
                  keepButton(n, kept, button)) +
            `</div>` +
            (onMap ? packedLine(n) : '') +
            (stopping === n ? `<p class="note" role="status">${stopWarning(n, users)}</p>` : '') +
            (failed?.cid === n ? `<p class="note bad" role="status">${esc(failed.text)}</p>` : '') +
            more(
                'package',
                `<dl class="facts">${draft ? `<dt>Folder</dt><dd><code>${esc(local(n).path)}</code></dd>` : `<dt>CID</dt><dd>${wholeCid(cidOf(n))} <button type="button" class="ghost small" data-copy="${esc(cidOf(n))}">Copy</button></dd><dt>Nickname</dt><dd>${nick ? `${esc(nick)} ` : ''}${button('nickname', nick ? 'Change' : 'Give it one', 'linkish')}</dd>`}` +
                    (count === null
                        ? ''
                        : `<dt>Axioms</dt><dd>${count}${ax}</dd><dt>Inferences</dt><dd>${count}${decls.length - ax}</dd>`) +
                    `<dt>Modules</dt><dd>${mods.length ? `<div class="chips">${mods.map((m) => `<button type="button" class="chip" data-act="mod" data-id="${esc(`${n}::${m}`)}">${esc(m)}</button>`).join('')}</div>` : 'none'}</dd>` +
                    `<dt>Depends on</dt><dd>${wants(n).length ? `<div class="chips">${wants(n).map(pkgChip).join('')}</div>` : 'nothing'}</dd>` +
                    (draft
                        ? ''
                        : `<dt>Used by ${drafts.length + users.length || ''}</dt><dd>${drafts.length + users.length ? `<div class="chips">${[...drafts, ...users].map(pkgChip).join('')}</div>` : 'Nothing here uses it.'}</dd>`) +
                    `</dl>`,
            ) +
            nodeLine()
        );
    }
    /** What can be done with an open draft. */
    function draftButtons(n: string): string {
        const button = (act: string, text: string, title = '') =>
            `<button type="button" class="ghost" data-act="${act}" data-ws="${esc(n)}"${title ? ` title="${esc(title)}"` : ''}>${text}</button>`;
        return (
            button(
                'pack',
                'Pack',
                'dpm pack: its package goes into the IPFS node, where other drafts can depend on it',
            ) +
            button('deps', 'Dependencies') +
            button('new-module', 'New module') +
            button('close-ws', 'Close the draft')
        );
    }
    /** What a draft was packed as, or, for the package, from which draft: packing one goes to the other. */
    function packedLine(n: string): string {
        if (isLocal(n)) {
            const cid = session.packed.get(n);
            return cid
                ? `<p class="status ok" id="pack-status">Packed as ${wholeCid(cid)} <button type="button" class="ghost small" data-act="pkg-of" data-pkg="${esc(cid)}">Show it</button><button type="button" class="ghost small" data-copy="${esc(cid)}">Copy CID</button></p>`
                : `<p class="status" id="pack-status" aria-live="polite"></p>`;
        }
        const from = [...session.packed].filter(([, cid]) => cid === n).map(([r]) => r);
        return from.length
            ? `<p class="status ok" id="pack-status" role="status">Packed from ${esc(from.join(', '))}.</p>`
            : '';
    }
    /** The modules of it that others hold too, by name: each leads to all of them, compared. */
    function sharedLine(n: string, mods: string[]): string {
        const others = [...session.open, ...session.packages.map((p) => p.cid)].filter((m) => m !== n);
        const shared = mods.flatMap((m) => {
            const count = others.filter((o) => modulesOf(o).includes(m)).length;
            return count
                ? `<button type="button" class="linkish" data-act="everywhere" data-module="${esc(m)}">${esc(m)}, in ${count} other${count === 1 ? '' : 's'}</button>`
                : [];
        });
        return shared.length ? `<p class="note">Compare: ${shared.join('; ')}</p>` : '';
    }
    /** That a draft, with what it depends on, proves false, and where. */
    function contraLine(n: string): string {
        const contras = loadOf(n).decls.filter((d) => d.prop === 'false');
        const link = (d: (typeof contras)[number]) =>
            `<li><button type="button" data-key="${esc(d.key)}"><span>${esc(d.name)}<small>${esc(d.key)}</small></span></button></li>`;
        return contras.length
            ? `<p class="note contra-note">It proves <b>false</b>: what ${contras.length === 1 ? 'this rests' : 'these rest'} on can't all be true together.</p><ul class="links">${contras.map(link).join('')}</ul>`
            : '';
    }
    /** Keep, or Stop keeping, or what is under way. None while no node says whether it keeps it. */
    function keepButton(
        n: string,
        kept: boolean | undefined,
        button: (act: string, text: string, cls?: string, title?: string) => string,
    ): string {
        if (data.keeping.has(n))
            return `<span class="note" role="status">Keeping it and what it depends on… ${button('pkg-cancel', 'Cancel', 'linkish')}</span>`;
        if (kept === undefined) return '';
        if (!kept) return button('keep', 'Keep', 'ghost', 'Your IPFS node keeps it, and everything it depends on');
        return button('stop-keeping', stopping === n ? 'Click again to stop keeping it' : 'Stop keeping');
    }
    function stopWarning(n: string, users: string[]): string {
        const keepers = users.filter((u) => data.keptOf(u)).length;
        return (
            "Your node may delete its copy. Copies in your drafts' folders stay." +
            (keepers
                ? ` ${keepers} package${keepers === 1 ? '' : 's'} you keep depend${keepers === 1 ? 's' : ''} on it.`
                : '')
        );
    }
    /** Keeps a package, or lets it go: then draws what changed. */
    async function changeKept(n: string, change: Promise<void>) {
        failed = null;
        renderPkgSide(); // it says it is under way
        try {
            await change;
        } catch (e) {
            failed = { cid: n, text: (e as Error).message };
        }
        nav.redraw();
    }

    /** What the user calls a package: kept in this browser alone. */
    function openNickname(n: string) {
        $('pside').innerHTML = `<form id="nform" class="pform" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>Nickname</h2><button type="button" class="x" data-act="pkg-of" data-pkg="${esc(n)}" aria-label="Close">×</button></div>
      <label for="n-name">For ${esc(titleOf(n))} <span>${esc(holds(n))}</span></label>
      <input id="n-name" maxlength="40" value="${esc(nicks.get(n) ?? '')}">
      <p class="note">Only you see it: it stays in this browser. Leave it empty to have none.</p>
      <p class="status" id="n-status" aria-live="polite"></p>
      <div class="actions"><button type="submit" class="primary">Save</button></div>
    </form>`;
        $('nform').addEventListener('submit', (e) => {
            e.preventDefault();
            if (!nicks.set(n, field('n-name').value)) {
                $('n-status').className = 'status bad';
                $('n-status').textContent = "This browser can't keep it.";
                return;
            }
            $('pside').innerHTML = ''; // the form is done with
            nav.render();
        });
        field('n-name').focus();
    }

    /** Shows a package's pop-up, or puts it away, without drawing the graph again. */
    function choose(n: string | null) {
        state.pkgSel = n;
        if (showsRun && run?.end) run = null; // over, and seen
        showsRun = false;
        stopping = null;
        failed = null;
        renderPkgSide();
        if (list.hidden) {
            pgraph.highlight(n, pkgRelated(n));
            if (n) pgraph.reveal(n);
        } else renderPkgList();
    }
    /** A rebase, as it is now: its pop-up if that shows it, and its line otherwise. */
    function setRun(to: RebaseRun, show = showsRun) {
        run = to;
        showsRun = show;
        renderPkgSide();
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
        'pkg-cancel': (el) => {
            data.cancel(el.dataset.pkg ?? '');
            nav.render();
        },
        keep: (el) => {
            const n = el.dataset.pkg ?? '';
            void changeKept(n, data.keep(n));
        },
        'stop-keeping': (el) => {
            const n = el.dataset.pkg ?? '';
            if (stopping !== n) {
                stopping = n;
                renderPkgSide();
                return document.querySelector<HTMLElement>('#pside [data-act="stop-keeping"]')?.focus();
            }
            stopping = null;
            void changeKept(n, data.stopKeeping(n));
        },
        nickname: (el) => openNickname(el.dataset.pkg ?? ''),
        'rebase-show': () => {
            // On the map its package is picked, and the pop-up says how the rebase goes.
            if (state.view === 'map' && run) nav.go({ view: 'packages', pkg: run.root });
            showsRun = true;
            if (state.view !== 'beliefs' && state.view !== 'modules') renderPkgSide();
            else nav.setView('packages');
        },
        'rebase-close': () => choose(state.pkgSel),
        'show-pkg': (el) => nav.go({ view: 'theorems', pkg: el.dataset.pkg ?? '' }),
    };
    const page: Page = {
        render(fit = false) {
            renderPkgs(fit);
            renderPkgSide();
        },
        close: () => choose(showsRun ? state.pkgSel : null),
        acts,
    };
    phone.addEventListener('change', () => state.view === 'packages' && nav.redraw());
    return {
        ...page,
        pgraph,
        choose,
        renderSide: renderPkgSide,
        renderPkgGraph: renderPkgs,
        groups,
        nameOf,
        setRun,
        run: () => run,
    };
}
