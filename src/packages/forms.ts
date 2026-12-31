// Forms about packages: a new draft, what a draft depends on, packing one, a draft made from a package, a rebase.
import type { Folder, RebaseEvent } from '../model/packages';
import { shortCid } from '../model/packages';
import { clean } from '../session/session';
import type { Acts, App } from '../shell/page';
import { formStatus } from '../shell/parts';
import { areaField, draftsArea, type Picker } from '../shell/picker';
import { $, esc, field } from '../ui/html';

export function createPackagesForms(
    { session, state, nav, parts, packages: data }: App,
    picker: Picker,
    renderPkgGraph: (fit: boolean) => void,
) {
    const { checksWith, depsOf, holds, isLocal, onDisk, known, local, modulesOf, titleOf, treeOf } = session;
    const { dot } = parts;

    const depChecks = (deps: string[], on: string[] = []) =>
        `<div class="checks">${session.packages.map((p) => `<label title="${esc(p.cid)}"><input type="checkbox" value="${esc(p.cid)}"${on.includes(p.cid) || deps.includes(p.cid) ? ' checked' : ''}>${dot(p.cid)}<code>${esc(titleOf(p.cid))}</code> <small>${esc(holds(p.cid))}</small></label>`).join('')}</div>`;
    const checked = () => [...document.querySelectorAll<HTMLInputElement>('.checks input:checked')].map((i) => i.value);

    function openPackageForm(dep?: string) {
        nav.putFormAway();
        state.form = { mode: 'package' };
        if (state.view !== 'beliefs') nav.setView('beliefs');
        const name = dep ? `critique-of-${(modulesOf(dep)[0] ?? dep).split('.').pop()!.toLowerCase()}` : '';
        $('side').innerHTML = `<form id="form" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>New draft</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      <label for="k-name">Name <span>the folder's name</span></label>
      <input id="k-name" value="${esc(name)}" placeholder="my-arguments">
      ${areaField()}
      <label>Depends on <span>all of each is in the new draft's set</span></label>
      ${depChecks([], dep ? [dep] : [])}
      <p class="status" id="k-status" aria-live="polite"></p>
      <div class="actions"><button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="k-add">Create draft</button></div>
    </form>`;
        $('form').addEventListener('input', checkPackageForm);
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void createPackage();
        });
        checkPackageForm();
        field('k-name').focus();
    }
    function packageDraft(): Folder | { error: string } {
        const name = field('k-name').value.trim();
        const deps = checked();
        if (!/^[a-z0-9][a-z0-9-]*$/.test(name))
            return { error: name ? 'A name is lowercase letters, digits and -.' : 'Give it a name.' };
        if (known(name)) return { error: `There is already a draft named ${name}.` };
        if (!draftsArea()) return { error: 'Choose a drafts folder: Revival makes the draft there.' };
        return { name, deps, path: '', files: {} };
    }
    function checkPackageForm() {
        const k = packageDraft();
        formStatus(
            'k-status',
            'error' in k ? 'bad' : 'ok',
            'error' in k
                ? k.error
                : `Ready: ${draftsArea()}/${k.name}${k.deps.length ? `, with ${k.deps.length} dependenc${k.deps.length === 1 ? 'y' : 'ies'}` : ''}.`,
        );
        field('k-add').disabled = 'error' in k;
    }
    async function createPackage() {
        const k = packageDraft();
        if ('error' in k) return;
        const problem = checksWith(k);
        if (problem)
            return formStatus('k-status', 'bad', `Its dependencies don't check together: ${clean(problem.message)}`);
        const area = draftsArea();
        field('k-add').disabled = true;
        formStatus('k-status', '', k.deps.length ? 'Creating it, and installing what it depends on…' : 'Creating it…');
        try {
            const name = await data.create(area, k.name, k.deps);
            nav.show([name]);
        } catch (e) {
            formStatus('k-status', 'bad', (e as Error).message);
            field('k-add').disabled = false;
        }
    }

    /** What an open draft depends on: a list of every package Revival knows, to tick. */
    function openDepsForm(r: string) {
        nav.putFormAway();
        state.form = { mode: 'deps' };
        $('side').innerHTML = `<form id="form" autocomplete="off">
      <div class="side-head"><h2>What ${esc(titleOf(r))} depends on</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      ${depChecks(depsOf(r))}
      <p class="status" id="d-status" aria-live="polite"></p>
      <div class="actions"><button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="d-save">Save</button></div>
    </form>`;
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void saveDeps(r);
        });
    }
    async function saveDeps(r: string) {
        const deps = checked();
        const f = local(r);
        const problem = checksWith({ ...f, deps });
        if (problem) return formStatus('d-status', 'bad', `That doesn't check: ${clean(problem.message)}`);
        field('d-save').disabled = true;
        formStatus('d-status', '', 'Installing…');
        try {
            await data.setDeps(r, deps);
            state.form = null;
            nav.render(true);
        } catch (e) {
            formStatus('d-status', 'bad', (e as Error).message);
            field('d-save').disabled = false;
        }
    }

    /** Packs a draft (dpm pack): its package goes into the IPFS node, and the draft stays open as it was. */
    async function packDraft(r: string, btn: HTMLElement) {
        const out = document.getElementById('pack-status');
        const say = (cls: string, html: string) => {
            if (out) {
                out.className = `status ${cls}`;
                out.innerHTML = html;
            }
        };
        if (onDisk(r).problems.length) return say('bad', "It doesn't check, so it can't be packed: fix it first.");
        (btn as HTMLButtonElement).disabled = true;
        say('', 'Packing…');
        try {
            await data.pack(r);
            void nav.askNode();
            nav.render();
        } catch (e) {
            say('bad', esc((e as Error).message));
            (btn as HTMLButtonElement).disabled = false;
        }
    }

    /** A new draft made from a package (dpm unpack, then dpm install): to change, then pack as a new package. */
    function openUnpackForm(cid: string) {
        const name = `${(modulesOf(cid)[0] ?? 'package').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-draft`;
        $('pside').innerHTML = `<form id="uform" class="pform" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>A draft from ${esc(titleOf(cid))}</h2><button type="button" class="x" data-act="pkg-of" data-pkg="${esc(cid)}" aria-label="Close">×</button></div>
      <label for="u-name">Name <span>the new folder's name</span></label>
      <input id="u-name" value="${esc(name)}">
      ${areaField()}
      <p class="status" id="u-status" aria-live="polite"></p>
      <div class="actions"><button type="submit" class="primary" id="u-add">Make the draft</button></div>
    </form>`;
        $('uform').addEventListener('submit', (e) => {
            e.preventDefault();
            void unpackDraft(cid);
        });
        field('u-name').focus();
    }
    async function unpackDraft(cid: string) {
        const name = field('u-name').value.trim(),
            area = draftsArea();
        if (!area) return formStatus('u-status', 'bad', 'Choose a drafts folder: Revival makes the draft there.');
        field('u-add').disabled = true;
        formStatus('u-status', '', 'Unpacking it, and installing what it depends on…');
        try {
            nav.show([await data.unpack(cid, area, name)]);
        } catch (e) {
            formStatus('u-status', 'bad', (e as Error).message);
            field('u-add').disabled = false;
        }
    }

    // ---------- Rebasing a package ----------

    /**
     * Rebase a package: swap one package in its tree for another, and rebuild every package between them, up to
     * this one. A rebase works on packages, never on drafts: pack a draft first, then rebase what it made.
     */
    function openRebaseForm(root: string) {
        const tree = treeOf(root).filter((n) => n !== root && !isLocal(n));
        const option = (n: string) => `<option value="${esc(n)}">${esc(titleOf(n))} · ${esc(holds(n, 2))}</option>`;
        $('pside').innerHTML = `<form id="rform" class="pform" autocomplete="off">
      <div class="side-head"><h2>Rebase ${esc(titleOf(root))}</h2><button type="button" class="x" data-act="pkg-of" data-pkg="${esc(root)}" aria-label="Close">×</button></div>
      <p class="tipline">Everything between the two is rebuilt, checked and packed, from the bottom up. The first that doesn't check stops it.</p>
      <label for="r-from">Swap out <span>a package in its tree</span></label>
      <select id="r-from">${tree.map(option).join('')}</select>
      <label for="r-to">For <span>any package Revival knows</span></label>
      <select id="r-to"></select>
      <p class="status" id="r-status" aria-live="polite"></p>
      <ol class="rebase-steps" id="r-steps"></ol>
      <div class="actions"><button type="submit" class="primary" id="r-go"${tree.length ? '' : ' disabled'}>Rebase</button></div>
    </form>`;
        const fill = () => {
            const from = field('r-from').value;
            // Those holding a module that the swapped-out package holds come first: usually, what to swap it for.
            const mods = new Set(modulesOf(from));
            const others = session.packages.map((p) => p.cid).filter((n) => n !== from && n !== root);
            const alike = others.filter((n) => modulesOf(n).some((m) => mods.has(m)));
            $('r-to').innerHTML =
                (alike.length
                    ? `<optgroup label="Holding the same modules">${alike.map(option).join('')}</optgroup>`
                    : '') +
                `<optgroup label="Every other package">${others
                    .filter((n) => !alike.includes(n))
                    .map(option)
                    .join('')}</optgroup>`;
        };
        fill();
        if (!tree.length) formStatus('r-status', '', 'It depends on nothing, so there is nothing to swap.');
        $('r-from').addEventListener('change', fill);
        $('rform').addEventListener('submit', (e) => {
            e.preventDefault();
            void runRebase(root, field('r-from').value, field('r-to').value);
        });
    }
    async function runRebase(root: string, from: string, to: string) {
        if (!from || !to) return;
        if (!session.node || session.node.error)
            return formStatus('r-status', 'bad', 'A rebase packs packages into the IPFS node, and none answers.');
        field('r-go').disabled = true;
        const steps = $('r-steps');
        steps.innerHTML = '';
        const row = (cid: string) => steps.querySelector<HTMLElement>(`[data-cid="${CSS.escape(cid)}"]`);
        let total = 0,
            done = 0;
        const progress = () => formStatus('r-status', '', `Rebasing: ${done} of ${total} rebuilt…`);
        formStatus('r-status', '', 'Fetching the trees…');
        const on = (e: RebaseEvent) => {
            if (e.k === 'plan') {
                total = e.order.length;
                steps.innerHTML = e.order
                    .map((c) => `<li data-cid="${esc(c)}"><code>${esc(titleOf(c))}</code> <span>waiting</span></li>`)
                    .join('');
                progress();
            }
            const li = 'cid' in e ? row(e.cid) : null;
            if (e.k === 'check' && li) {
                li.className = 'doing';
                li.querySelector('span')!.textContent = 'checking with Unilog…';
            }
            if (e.k === 'made' && li) {
                done++;
                li.className = 'ok';
                li.querySelector('span')!.innerHTML = `checks: now <code class="cid">${esc(shortCid(e.made))}</code>`;
                progress();
            }
            if (e.k === 'failed' && li) {
                li.className = 'bad';
                li.querySelector('span')!.textContent = `doesn't check: ${e.message}`;
                formStatus(
                    'r-status',
                    'bad',
                    `The rebase stopped at ${titleOf(e.cid)}. ${done ? `The ${done} package${done === 1 ? '' : 's'} rebuilt before it checked, and stay in the node.` : 'Nothing was packed.'}`,
                );
            }
            if (e.k === 'error') formStatus('r-status', 'bad', e.message);
            if (e.k === 'done') {
                formStatus(
                    'r-status',
                    'ok',
                    `Done: ${total} package${total === 1 ? '' : 's'} rebuilt. The new ${titleOf(root)} is ${shortCid(e.root)}.`,
                );
                steps.insertAdjacentHTML(
                    'afterend',
                    `<div class="btn-row rebase-done"><button type="button" class="primary" data-act="pkg-of" data-pkg="${esc(e.root)}">Show the new package</button><button type="button" class="ghost" data-copy="${esc(e.root)}">Copy its CID</button></div>`,
                );
            }
        };
        try {
            await data.rebase(root, from, to, on);
        } catch (e) {
            formStatus('r-status', 'bad', (e as Error).message);
        }
        // The new packages join the graph; the panel keeps what the rebase said.
        await nav.askNode(false);
        if (state.view === 'packages') renderPkgGraph(false);
        field('r-go').disabled = false;
    }

    const acts: Acts = {
        'new-pkg': (el) => openPackageForm(el.dataset.dep),
        'pick-area': () =>
            void picker.pickArea().then((chosen) => {
                if (chosen && state.form?.mode === 'package') checkPackageForm();
            }),
        pack: (el) => void packDraft(el.dataset.ws ?? '', el),
        deps: (el) => openDepsForm(el.dataset.ws ?? ''),
        unpack: (el) => openUnpackForm(el.dataset.pkg ?? ''),
        rebase: (el) => openRebaseForm(el.dataset.pkg ?? ''),
    };
    return { acts };
}
