// A package's pop-up, or a draft's, or a rebase's, and what their buttons do. What is said of all of them: how they are
// grouped, and what they are called.
import { shortCid } from '../model/packages';
import { pkgOf } from '../session/session';
import type { Acts, App } from '../shell/page';
import { more, wholeCid } from '../shell/parts';
import { $, esc } from '../ui/html';
import { groupPackages, titleOfModules, type PackageGroup } from './groups';
import { differsHtml } from './picker';
import { rebaseLine, rebaseView, type RebaseRun } from './rebase-view';
import { badgesOf, readLine, reasonHtml, stateText } from './words';

export function createPackagesView({ session, state, nav, parts, packages: data }: App) {
    const { browseLoad, cidOf, colorOf, depsOf, holderOf, isLocal, known, loadOf, local, modulesOf } = session;
    const { titleOf, wants } = session;
    const { nodeLine, pkgChip, unread } = parts;

    // A line about a rebase, in the left column: it goes on while other things are looked at.
    const line = document.createElement('div');
    line.id = 'rebase-line';
    line.setAttribute('role', 'status');
    document.querySelector('.rail-head')!.after(line);

    /** Every package Revival has, grouped: what the list, the forms and the pop-ups say of them. */
    const groups = (of = session.packages): PackageGroup[] => {
        return groupPackages(
            of.map((p) => {
                const read = data.readState(p.cid);
                return {
                    cid: p.cid,
                    modules: modulesOf(p.cid),
                    ...(read.k === 'ok'
                        ? {
                              theorems: (holderOf(p.cid) || browseLoad(p.cid)).decls
                                  .filter((d) => pkgOf(d) === p.cid)
                                  .map(({ module, name, prop }) => ({ module, name, prop })),
                          }
                        : { unread: reasonHtml(read.k === 'bad' ? { ...read, k: 'broken' } : read) }),
                    deps: p.deps,
                    pinned: data.pinnedOf(p.cid),
                };
            }),
            [...session.locals.values()].filter((f) => session.open.includes(f.name)),
        );
    };
    /** A package's name for people, as text: the modules it holds. */
    const nameOf = (cid: string) => (known(cid) ? titleOfModules(modulesOf(cid)) : 'A package');
    const draftsUsing = (n: string) =>
        session.open.filter((r) => r !== n && isLocal(r) && session.treeOf(r).includes(n));

    // ---------- The pop-up ----------

    const badgesHtml = (pinned: boolean | undefined, drafts: string[]) =>
        badgesOf(pinned, drafts)
            .map(
                (b) =>
                    `<span class="badge ${b.text === 'Not pinned' ? 'unpinned' : 'mod'}" title="${esc(b.tip)}">${esc(b.text)}</span>`,
            )
            .join('');

    // A rebase goes on while other things are looked at, so it is held here, not in its pop-up.
    let run: RebaseRun | null = null;
    let showsRun = false; // whether the pop-up shows it, rather than a package
    let unpinning: string | null = null; // the package whose Unpin was clicked once
    let failed: { cid: string; text: string } | null = null; // what couldn't be pinned or unpinned, and why

    function renderPkgSide() {
        line.innerHTML = run && !showsRun ? rebaseLine(run, nameOf) : '';
        if (showsRun && run) return void ($('pside').innerHTML = rebaseView(run, nameOf));
        const n = state.pkgSel;
        $('pside').innerHTML = !n ? '' : known(n) ? sideHtml(n) : absentHtml(n);
    }

    function sideHtml(n: string): string {
        const draft = isLocal(n);
        if (draft && local(n).lost) return lostHtml(n);
        const state = draft || !holderOf(n) ? data.readState(n) : ({ k: 'ok' } as const);
        const read = draft && state.k === 'bad' ? ({ k: 'ok' } as const) : state; // the banner says it of a draft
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
        const ax = decls.filter((d) => d.kind === 'axiom').length;
        const pinned = draft ? undefined : data.pinnedOf(n);
        const badges = draft
            ? `<span class="badge root" style="--c:${colorOf(n)}">Draft</span>`
            : badgesHtml(pinned, draftsUsing(n));
        const differs = self?.differs ? differsHtml(self.differs) : '';
        const alike = group && group.packages.length > 1;
        const count = read.k === 'ok' || decls.length ? `${read.k === 'ok' ? '' : 'at least '}` : null;
        const button = (act: string, text: string, cls = 'ghost', title = '') =>
            `<button type="button" class="${cls}" data-act="${act}" data-pkg="${esc(n)}"${title ? ` title="${esc(title)}"` : ''}>${text}</button>`;
        return (
            `<div class="side-head">${badges}<span class="grow"></span>` +
            `<button type="button" class="x" data-act="pkg-close" aria-label="Close">×</button></div>` +
            `<h2${draft ? '' : ' class="pkg-cid"'}>${esc(titleOf(n))}</h2>` +
            (mods.length ? `<p class="note">${esc(mods.join(', '))}</p>` : '') +
            (alike
                ? `<p class="note pkg-alike">${group.packages.length - 1 === 1 ? 'Another package holds' : `${group.packages.length - 1} other packages hold`} the same modules${differs ? `. This one ${differs}` : ''}.</p>`
                : '') +
            sharedLine(n, mods) +
            (draft ? contraLine(n) : '') +
            (draft && read.k === 'ok' && data.lacking(n).length
                ? `<p class="note bad">${readLine({ ...data.lackingState(n), partly: false }, n)}</p>`
                : '') +
            (read.k === 'ok' ? '' : `<p class="note bad">${unread(n)}</p>`) +
            `<div class="btn-row">${button('show-pkg', 'Show its theorems', 'primary')}` +
            (draft
                ? draftButtons(n)
                : button(
                      'unpack',
                      'Unpack',
                      'ghost',
                      'Its files in a new folder, to change and pack as a new package',
                  ) +
                  button(
                      'rebase',
                      'Rebase',
                      'ghost',
                      'Make a new package from it, with something it depends on swapped',
                  ) +
                  pinButton(n, pinned, button)) +
            `</div>` +
            packedLine(n) +
            (unpinning === n ? `<p class="note" role="status">${stopWarning(n, users)}</p>` : '') +
            (failed?.cid === n ? `<p class="note bad" role="status">${esc(failed.text)}</p>` : '') +
            more(
                'package',
                `<dl class="facts">${draft ? `<dt>Folder</dt><dd><code>${esc(local(n).path)}</code></dd>` : `<dt>CID</dt><dd>${wholeCid(cidOf(n))} <button type="button" class="ghost small" data-copy="${esc(cidOf(n))}">Copy</button></dd>`}` +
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
    /** A package that isn't here, though something depends on it: that, and why. Empty for one that nothing does. */
    function absentHtml(cid: string): string {
        const p = data.absent().find((a) => a.cid === cid);
        if (!p) return '';
        const fetching = p.state.k === 'fetching';
        return (
            `<div class="side-head"><span class="badge ${fetching ? 'browse' : 'bad'}">${fetching ? 'Fetching' : 'Unavailable'}</span>${badgesHtml(p.pinned, [])}<span class="grow"></span>` +
            `<button type="button" class="x" data-act="pkg-close" aria-label="Close">×</button></div>` +
            `<h2 class="pkg-cid">${esc(shortCid(cid))}</h2>` +
            `<p class="note${fetching ? '' : ' bad'}" role="status">${fetching ? 'Your IPFS node is looking for it.' : esc(stateText(p.state))}</p>` +
            (fetching
                ? ''
                : `<div class="btn-row"><button type="button" class="primary" data-act="get" data-pkg="${esc(cid)}">Try again</button></div>`) +
            `<dl class="facts"><dt>CID</dt><dd>${wholeCid(cid)} <button type="button" class="ghost small" data-copy="${esc(cid)}">Copy</button></dd>` +
            `<dt>Used by</dt><dd><div class="chips">${p.neededBy.map(pkgChip).join('')}</div></dd></dl>`
        );
    }
    /** A draft that didn't load: why, and what there is to do. */
    function lostHtml(n: string): string {
        const { path, lost } = local(n);
        return (
            `<div class="side-head"><span class="badge root" style="--c:${colorOf(n)}">Draft</span><span class="grow"></span>` +
            `<button type="button" class="x" data-act="pkg-close" aria-label="Close">×</button></div><h2>${esc(titleOf(n))}</h2>` +
            `<p class="note bad">${esc(lost!)}</p>` +
            `<p class="note">Folder: <code>${esc(path)}</code></p>` +
            `<div class="btn-row"><button type="button" class="primary" data-act="open-draft" data-path="${esc(path)}">Try again</button></div>` +
            `<p class="status" id="o-status" role="status"></p>`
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
            `<button type="button" class="ghost" data-act="create-module" data-pkg="${esc(n)}">Create module under this</button>`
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
    /** Pin, or Unpin, or what is under way. None while no node says whether it is pinned. */
    function pinButton(
        n: string,
        pinned: boolean | undefined,
        button: (act: string, text: string, cls?: string, title?: string) => string,
    ): string {
        if (data.pinning.has(n))
            return `<span class="note" role="status">Pinning it and what it depends on… ${button('pkg-cancel', 'Cancel', 'linkish')}</span>`;
        if (pinned === undefined) return '';
        if (!pinned) return button('pin', 'Pin', 'ghost', 'Pins it in your IPFS node, with everything it depends on');
        return button('unpin', unpinning === n ? 'Click again to unpin it' : 'Unpin');
    }
    function stopWarning(n: string, users: string[]): string {
        const pinnedUsers = users.filter((u) => data.pinnedOf(u)).length;
        return (
            'Your IPFS node may delete it when it collects garbage.' +
            (pinnedUsers
                ? ` ${pinnedUsers} package${pinnedUsers === 1 ? '' : 's'} pinned in your node depend${pinnedUsers === 1 ? 's' : ''} on it.`
                : '')
        );
    }
    /** Pins or unpins a package: then draws what changed. */
    async function changePin(n: string, change: Promise<void>) {
        failed = null;
        renderPkgSide(); // it says it is under way
        try {
            await change;
        } catch (e) {
            failed = { cid: n, text: (e as Error).message };
        }
        nav.redraw();
    }

    /** Shows a package's pop-up, or puts it away. */
    function choose(n: string | null) {
        state.pkgSel = n;
        if (showsRun && run?.end) run = null; // over, and seen
        showsRun = false;
        unpinning = null;
        failed = null;
        renderPkgSide();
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
            const n = el.dataset.pkg ?? '';
            for (const cid of known(n) ? data.lacking(n) : [n]) data.retry(cid);
        },
        'pkg-of': (el) => nav.go({ view: 'packages', pkg: el.dataset.pkg ?? null }),
        'pkg-cancel': (el) => {
            data.cancel(el.dataset.pkg ?? '');
            nav.render();
        },
        pin: (el) => {
            const n = el.dataset.pkg ?? '';
            void changePin(n, data.pin(n));
        },
        unpin: (el) => {
            const n = el.dataset.pkg ?? '';
            if (unpinning !== n) {
                unpinning = n;
                renderPkgSide();
                return document.querySelector<HTMLElement>('#pside [data-act="unpin"]')?.focus();
            }
            unpinning = null;
            void changePin(n, data.unpin(n));
        },
        'rebase-show': () => {
            // Its package is picked, and the pop-up says how the rebase goes.
            if (run) nav.go({ view: 'packages', pkg: run.root });
            showsRun = true;
            renderPkgSide();
        },
        'rebase-close': () => choose(state.pkgSel),
        'show-pkg': (el) => nav.go({ view: 'theorems', pkg: el.dataset.pkg ?? '' }),
    };
    return { acts, choose, renderSide: renderPkgSide, groups, nameOf, setRun, run: () => run };
}
