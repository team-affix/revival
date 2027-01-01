// Forms about packages: a new draft, what a draft depends on, packing one, a draft made from a package, a rebase.
import type { Folder } from '../model/packages';
import type { Acts, App } from '../shell/page';
import { formStatus } from '../shell/parts';
import { areaField, draftsArea, type Picker } from '../shell/picker';
import { $, esc, field } from '../ui/html';
import type { PackageGroup } from './groups';
import { chosenIn, listActions, packageList, wirePackageList } from './picker';
import { rebaseAfter, rebaseChoice, rebaseForm, startRebase, wireRebaseForm, type RebaseRun } from './rebase-view';

/** What the forms use of the pop-ups of packages (view.ts). */
interface PackagesPage {
    groups(): PackageGroup[];
    nameOf(cid: string): string;
    /** The last rebase, and what it has come to. */
    run(): RebaseRun | null;
    setRun(to: RebaseRun, show?: boolean): void;
}

export function createPackagesForms({ session, state, nav, packages: data }: App, picker: Picker, page: PackagesPage) {
    const { checksWith, isLocal, known, local, modulesOf, titleOf, treeOf, wants } = session;

    /** The packages a draft can depend on, to tick. One it depends on that Revival doesn't have stays ticked. */
    const depList = (chosen: string[]) =>
        packageList({ id: 'deps', label: 'packages', choice: 'many', parts: [{ groups: page.groups() }], chosen });
    const checked = () => chosenIn($('deps'));

    function openPackageForm(dep?: string) {
        nav.putFormAway();
        state.form = { mode: 'package' };
        nav.render();
        const name = dep ? `critique-of-${(modulesOf(dep)[0] ?? dep).split('.').pop()!.toLowerCase()}` : '';
        $('side').innerHTML = `<form id="form" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>New draft</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      <label for="k-name">Name <span>the folder's name</span></label>
      <input id="k-name" value="${esc(name)}" placeholder="my-arguments">
      ${areaField()}
      <label>Depends on <span>with all that each depends on</span></label>
      ${depList(dep ? [dep] : [])}
      <p class="status" id="k-status" aria-live="polite"></p>
      ${listActions('<button type="button" class="ghost" data-act="cancel">Cancel</button><button type="submit" class="primary" id="k-add">Create draft</button>')}
    </form>`;
        wirePackageList($('deps'));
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
            return formStatus(
                'k-status',
                'bad',
                'wrong' in problem
                    ? `Its dependencies don't check together: ${problem.wrong}`
                    : `Its dependencies can't be checked: ${problem.lacks}.`,
            );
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
        nav.render();
        state.form = { mode: 'deps' };
        $('side').innerHTML = `<form id="form" autocomplete="off">
      <div class="side-head"><h2>What ${esc(titleOf(r))} depends on</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      ${depList(wants(r))}
      <p class="status" id="d-status" aria-live="polite"></p>
      ${listActions('<button type="button" class="ghost" data-act="cancel">Cancel</button><button type="submit" class="primary" id="d-save">Save</button>')}
    </form>`;
        wirePackageList($('deps'));
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void saveDeps(r);
        });
    }
    async function saveDeps(r: string) {
        const deps = checked();
        const f = local(r);
        const problem = checksWith({ ...f, deps });
        if (problem)
            return formStatus(
                'd-status',
                'bad',
                'wrong' in problem
                    ? `That doesn't check: ${problem.wrong}`
                    : `That can't be checked: ${problem.lacks}.`,
            );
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
        (btn as HTMLButtonElement).disabled = true;
        say('', 'Packing…');
        try {
            // What was just made is picked.
            state.pkgSel = (await data.pack(r)).cid;
            void nav.askNode();
            nav.render();
        } catch (e) {
            nav.render(); // what is on disk may be newer than what was shown
            formStatus('pack-status', 'bad', (e as Error).message);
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
        const going = page.run();
        if (going && !going.end) return page.setRun(going, true); // one at a time
        const o = { root, tree: treeOf(root).filter((n) => n !== root && !isLocal(n)), groups: page.groups() };
        $('pside').innerHTML = rebaseForm(o, page.nameOf);
        const form = document.getElementById('rform');
        if (!form) return; // nothing to swap, and it says so
        wireRebaseForm(form, o);
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const choice = rebaseChoice(form);
            if (choice) void runRebase(root, choice.from, choice.to);
        });
    }
    async function runRebase(root: string, from: string, to: string) {
        if (!session.node || session.node.error)
            return formStatus('r-status', 'bad', 'A rebase puts packages in the IPFS node, and none answers.');
        let run = startRebase(root, from, to);
        page.setRun(run, true);
        try {
            await data.rebase(root, from, to, (e) => {
                // Its end waits until the new packages are here, to be shown.
                run = rebaseAfter(run, e);
                if (!run.end) page.setRun(run);
            });
            if (!run.end) run = rebaseAfter(run, { k: 'error', message: 'It ended without saying how.' });
        } catch (e) {
            run = rebaseAfter(run, { k: 'error', message: (e as Error).message });
        }
        await nav.askNode(false);
        page.setRun(run);
        nav.redraw();
    }

    const acts: Acts = {
        'new-pkg': (el) => openPackageForm(el.dataset.dep),
        'pick-area': () =>
            void picker.pickArea().then((chosen) => {
                if (!chosen) return;
                if (state.form?.mode === 'package') checkPackageForm();
                nav.findDrafts();
            }),
        pack: (el) => void packDraft(el.dataset.ws ?? '', el),
        deps: (el) => openDepsForm(el.dataset.ws ?? ''),
        unpack: (el) => openUnpackForm(el.dataset.pkg ?? ''),
        rebase: (el) => openRebaseForm(el.dataset.pkg ?? ''),
    };
    return { acts };
}
