// Writing: New theorem and Edit, New module, and adding a refutation. Unilog checks each as it is typed, and nothing
// is written that doesn't check.
import { refutation } from '../model/refutation';
import {
    appendDecl,
    declText,
    editAgain,
    editDistance,
    findAgain,
    importsOf,
    moduleOfPath,
    type Parts,
    type Place,
    type Written,
    withImport,
} from '../model/source';
import { type Change, localPath, pkgOf, writeFailed } from '../session/session';
import type { Files } from '../model/packages';
import type { App } from '../shell/page';
import { $, esc, field } from '../ui/html';
import { atomsOf, reading } from '../ui/words';
import * as Unilog from '../unilog';
import type { TheoremsData } from './data';
import type { TheoremsPopup } from './popup';

export function createTheoremsForms({ session, state, nav }: App, data: TheoremsData, { renderSide }: TheoremsPopup) {
    const { check, cidOf, editable, fileOfModule, isLocal, modulesOf, onDisk, save, titleOf } = session;
    const { currentLoad, knownAtoms, wantedImports, writing } = data;

    // ---------- The form that is open, and those put away ----------

    /** A theorem being changed: where it was when the form was opened, in the file as it was then. */
    interface Editing {
        file: string;
        before: string;
        place: Place;
    }
    /** A form for writing a theorem or a module. */
    interface Writing {
        el: HTMLElement;
        form: NonNullable<typeof state.form>;
        root: string; // the draft it writes to
        start: string; // what it said before anyone typed in it
        editing: Editing | null;
        seen: Files; // the draft's files when it was last checked
        imports: string[]; // what a module that isn't written yet will import
    }
    let open: Writing | null = null;
    // Forms put away with something typed in them. Only Cancel throws away what was typed: the rest wait here, as they
    // were, until they are asked for again.
    const aside: Writing[] = [];

    const typed = (el: HTMLElement) =>
        JSON.stringify([...el.querySelectorAll<HTMLInputElement>('input, textarea')].map((i) => i.value));
    const unsaved = (w: Writing) => typed(w.el) !== w.start;
    const drop = (w: Writing) => {
        if (aside.includes(w)) aside.splice(aside.indexOf(w), 1);
    };
    /** Which draft a new theorem or module goes in, when there are several to choose from. */
    const draftField = () => {
        const all = session.writable();
        return all.length < 2
            ? ''
            : `<label for="f-draft">Draft</label><select id="f-draft">${all.map((r) => `<option${r === session.mine ? ' selected' : ''}>${esc(titleOf(r))}</option>`).join('')}</select>`;
    };
    /** Has the form that is open write to the draft chosen in it. What was typed stays. */
    function moveForm(again: () => void) {
        const r = field('f-draft').value;
        const was = [...$('form').querySelectorAll<HTMLInputElement>('input, textarea')].map((i) => [i.id, i.value]);
        end(); // what it says goes in the new one: it isn't put away
        nav.activate(r);
        again();
        for (const [id, value] of was) {
            const el = document.getElementById(id!);
            if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
                if (id !== 'f-module') el.value = value!;
        }
        recheck();
        field('f-draft').focus();
    }
    /** The form just drawn is the one that is open. */
    function begin(editing: Editing | null = null) {
        const el = $('form');
        open = {
            el,
            form: state.form!,
            root: session.mine,
            start: typed(el),
            editing,
            seen: session.files,
            imports: [],
        };
        document.body.classList.add('composing');
    }
    /** No form is open any more. */
    function end() {
        open?.el.remove();
        open = null;
        draft = null;
        moduleDraft = null;
        state.form = null;
        document.body.classList.remove('composing');
        showWaiting();
    }
    /** Puts away the form that is open, whichever it is: something else is about to be shown in its place. */
    function putAway() {
        if (open && open.form === state.form && unsaved(open)) aside.push(open);
        end();
    }
    /** Shows a form that was put away. */
    function bringBack(w: Writing) {
        putAway();
        drop(w);
        showWaiting();
        state.form = w.form;
        nav.render();
        $('side').replaceChildren(w.el);
        open = w;
        document.body.classList.add('composing');
        recheck();
        w.el.querySelector<HTMLElement>('input')?.focus();
    }
    /** The last form put away, of those for the draft being worked in that `which` says. */
    const waiting = (which: (w: Writing) => boolean) => aside.findLast((w) => w.root === session.mine && which(w));
    /** What + New theorem brings back: one put away; or changes to a theorem that has gone, which can be added again. */
    const waitingNew = () => waiting((w) => w.form.mode === 'new' || (!!w.editing && !nameNow(w.editing)));
    /** + New theorem says so while it would bring back one that was put away. */
    function showWaiting() {
        const btn = $('new-btn');
        const sign = btn.querySelector('small');
        if (!waitingNew()) sign?.remove();
        else if (!sign) btn.insertAdjacentHTML('beforeend', '<small>one is unfinished</small>');
    }
    /** Checks what is written again: the file it goes in may have changed. */
    function recheck() {
        if (!open) return;
        open.seen = session.files;
        if (open.form.mode === 'module') checkModuleForm();
        else checkForm();
    }
    /** After the window was drawn again: the form stays, but is checked again if the draft changed on disk. */
    const drawn = () => {
        if (open && open.seen !== session.files) recheck();
        showWaiting();
    };
    /** Writes what the form that is open says. True once it is on disk and the form is gone; else it says why not. */
    async function write(file: string, change: Change, status: string): Promise<boolean> {
        const w = open;
        if (!w) return false;
        w.el.inert = true; // nothing typed while it is written could be kept
        try {
            await save(file, change, w.root);
        } catch (e) {
            w.el.inert = false;
            if (open !== w) return false; // put away meanwhile: checked again when it is brought back
            nav.render();
            recheck();
            $(status).className = 'status bad';
            $(status).textContent = writeFailed(e);
            return false;
        }
        drop(w);
        if (open === w) end();
        return true;
    }
    window.addEventListener('beforeunload', (e) => {
        if (aside.length || (open && unsaved(open))) e.preventDefault(); // the browser asks before leaving
    });

    // ---------- New module ----------

    /** Adding a module to this package: a new file, named by its module name, with an optional description. */
    function openModuleForm(again = false) {
        // One moved here from another draft is that one still, whatever waits here.
        const back = !again && waiting((w) => w.form.mode === 'module');
        if (back) return bringBack(back);
        if (state.form?.mode === 'module') return field('m-name').focus();
        putAway();
        state.form = { mode: 'module' };
        nav.render();
        const none = !Object.keys(session.files).length;
        $('side').innerHTML = `<form id="form" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>New module in ${esc(titleOf(session.mine))}</h2><button type="button" class="x" data-act="hide-form" aria-label="Close">×</button></div>
      ${none ? '<p class="reading">Theorems are written in modules. This package has none yet.</p>' : ''}
      ${draftField()}
      <label for="m-name">Name</label>
      <input id="m-name" placeholder="Stances">
      <p class="reading" id="m-file"></p>
      <label for="m-desc">Description <span>optional, written as a comment at the top of the file</span></label>
      <textarea id="m-desc" rows="3" placeholder="What this module is for"></textarea>
      <div class="form-foot"><p class="status" id="m-status" aria-live="polite"></p>
      <div class="actions"><button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="m-add" disabled>Add module</button></div></div>
    </form>`;
        $('form').addEventListener('input', checkModuleForm);
        document.getElementById('f-draft')?.addEventListener('change', () => moveForm(() => openModuleForm(true)));
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void addModule();
        });
        begin();
        checkModuleForm();
        const i = field('m-name');
        i.focus();
        i.selectionStart = i.selectionEnd = i.value.length;
    }

    /** Why a module can't be called that, if so. */
    function badModule(name: string): string | undefined {
        if (!name) return 'Its module needs a name.';
        const bad = name.split('.').find((p) => !/^[A-Za-z0-9_']+$/.test(p));
        if (bad === undefined) return;
        return bad
            ? `'${bad}' can't be part of a module name: use letters, digits, _ and ', with dots between parts.`
            : 'A module name has no empty parts: no dot at the start or end, and no two dots together.';
    }
    let moduleDraft: { name: string; file: string; change: Change } | null = null;
    function checkModuleForm() {
        const name = field('m-name').value.trim();
        const st = $('m-status');
        const set = (cls: string, text: string) => {
            st.className = `status ${cls}`;
            st.textContent = text;
        };
        moduleDraft = null;
        field('m-add').disabled = true;
        const parts = name.split('.');
        const file = `${parts.join('/')}.ul`;
        $('m-file').textContent = parts.every((p) => p) ? `File: ${file}` : '';
        if (!name) return set('', 'Give it a name.');
        const wrong = badModule(name);
        if (wrong) return set('bad', wrong);
        const taken = Object.keys(session.files).includes(file) || session.loaded.decls.some((d) => d.module === name);
        if (taken) return set('bad', `There is already a module ${name}.`);
        const desc = field('m-desc').value.trim();
        const text = desc
            ? `${desc
                  .split('\n')
                  .map((l) => `# ${l.trim()}`.trimEnd())
                  .join('\n')}\n`
            : '';
        const { problem } = check(file, text);
        if (problem) return set('bad', problem);
        moduleDraft = {
            name,
            file,
            change: (now) => (now === null ? { text } : { lost: `There is already a module ${name}.` }),
        };
        field('m-add').disabled = false;
        set('ok', 'Ready.');
    }
    async function addModule() {
        if (!moduleDraft) return;
        const { name, file, change } = moduleDraft;
        moduleDraft = null;
        field('m-add').disabled = true;
        if (!(await write(file, change, 'm-status'))) return;
        state.sel = null;
        state.modSel = `${session.mine}::${name}`;
        state.lastModule = name;
        nav.render();
    }

    // ---------- Adding a refutation ----------

    /** Adds a refutation of the selected contradiction to belief set t: opens New theorem there, filled in. */
    function addRefutation(t: string) {
        const S = currentLoad(),
            src = session.mine;
        const d = state.sel ? S.byKey.get(state.sel) : undefined;
        if (!d) return;
        const R = refutation(d, S.byKey);
        const hyp = (k: string) => S.byKey.get(k)!;
        nav.activate(t);
        nav.render();
        const mods = modulesOf(t);
        const tm = state.lastModule && mods.includes(state.lastModule) ? state.lastModule : mods[0];
        const pkgs = [...new Set(R.hyps.map((k) => pkgOf(hyp(k))))].map((p) =>
            isLocal(p) ? p : `${modulesOf(p).join(', ')} (${cidOf(p)})`,
        );
        const first = R.hyps[0] ?? '';
        const one = R.hyps.length === 1;
        const name = one ? `not_${hyp(first).name}` : `${d.name}_refuted`;
        const desc = one
            ? `${hyp(first).key}, from ${pkgs[0]}, is false: on its own it proves false (${d.key}, in ${titleOf(src)}).`
            : `These ${R.hyps.length} beliefs can't all be true: together they prove false (${d.key}, in ${titleOf(src)}). They come from ${pkgs.join(', ')}.`;
        openForm('new', { name, written: { prop: R.prop, proof: R.proof }, prop: R.prop, desc }, tm);
    }

    // ---------- Writing a theorem: new, or editing one ----------

    /** New theorem, in the set being worked in (or, when browsing outside every set, in the first open one). */
    function openNew() {
        if (!session.mine) return; // nothing to write in: + Open or create first
        if (open && state.form?.mode === 'new') {
            nav.render();
            return field('f-name').focus();
        }
        if (!editable()) {
            const [t] = session.writable();
            if (!t) return;
            nav.activate(t);
            nav.render();
        }
        const back = waitingNew();
        if (back) bringBack(back);
        else openForm('new');
    }
    /** What the theorem being changed is called now, if it is still in the file. */
    function nameNow({ before, place, file }: Editing): string | undefined {
        const found = findAgain(before, place, session.files[file] ?? '');
        return 'at' in found ? found.at.name : undefined;
    }

    /** What a new theorem starts from: a theorem to copy, or a refutation to add. */
    interface Start {
        name: string;
        prop: string;
        desc: string;
        written: Parts | null;
    }

    function openForm(mode: 'new' | 'edit', from?: Start, inModule?: string) {
        const d = mode === 'edit' && state.sel ? session.loaded.byKey.get(state.sel) : undefined;
        if (mode === 'edit') {
            if (!d?.written) return;
            const back = waiting((w) => w.editing?.file === localPath(d.file) && nameNow(w.editing) === d.name);
            if (back) return bringBack(back);
        }
        const mods = Object.keys(session.files).map(moduleOfPath);
        putAway();
        state.form = { mode, key: d?.key };
        nav.render();
        const selMod = state.sel ? session.loaded.byKey.get(state.sel)?.module : undefined;
        // It goes where the person is looking: the module they picked, are viewing, or last added to.
        const prefer = [
            inModule,
            state.modSel?.startsWith(`${session.mine}::`) ? state.modSel.slice(session.mine.length + 2) : undefined,
            selMod,
            state.lastModule,
        ].find((m): m is string => !!m && mods.includes(m));
        const curMod = d ? d.module : prefer || mods[0];
        $('side').innerHTML = `<form id="form" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>${mode === 'new' ? `New theorem in ${esc(titleOf(session.mine))}` : 'Edit theorem'}</h2><button type="button" class="x" data-act="hide-form" aria-label="Close">×</button></div>
      <label for="f-name">Name</label>
      <input id="f-name" placeholder="lying_harms_trust">
      <label for="f-prop">Proposition <span>what it claims. Given a proof, Unilog can work it out.</span></label>
      <input id="f-prop" placeholder="\\X. lies X => harms_trust X">
      <div class="ins-row"><button type="button" data-ins="\\X. ">for every X</button><button type="button" data-ins=" => ">if … then</button><button type="button" data-ins=" => false">not</button></div>
      <p class="reading" id="f-reading"></p>
      <div id="f-infer"></div>
      <label for="f-proof">Proof <span>leave empty for an axiom</span></label>
      <textarea id="f-proof" rows="2" placeholder="Empty: an axiom"></textarea>
      <div id="f-imports"></div>
      <label for="f-desc">Description <span>optional, written as a comment above it</span></label>
      <textarea id="f-desc" rows="2" placeholder="What it means, in your words"></textarea>
      ${mode === 'new' ? draftField() : ''}
      <label for="f-module">Module</label>
      ${!d && !mods.length ? `<input id="f-module" value="${esc(firstModule())}">` : d ? `<p class="fixed" id="f-module" data-value="${esc(d.module)}">${esc(d.module)} <span>${esc(localPath(d.file))}</span></p>` : `<select id="f-module">${mods.map((m) => `<option${m === curMod ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>`}
      <div id="f-symbols"></div>
      <details class="gen"><summary>Source Revival will write</summary><pre class="src" id="f-src"></pre></details>
      <div class="form-foot"><p class="status" id="f-status" aria-live="polite"></p>
      <div class="actions">${mode === 'edit' ? '<button type="button" class="ghost danger" data-act="delete">Delete</button><span class="grow"></span>' : ''}
        <button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="f-add" disabled>${mode === 'new' ? 'Add theorem' : 'Save'}</button></div></div>
    </form>`;
        if (d?.written) {
            field('f-name').value = d.name;
            field('f-prop').value = d.written.prop;
            field('f-proof').value = d.written.proof;
            field('f-desc').value = d.desc;
        }
        if (from) {
            // A copy of a theorem from another package, to change here. Its proof may need that module imported.
            field('f-name').value = session.loaded.byKey.has(`${formModule()}.${from.name}`)
                ? `my_${from.name}`
                : from.name;
            field('f-prop').value = from.written?.prop || from.prop;
            field('f-proof').value = from.written?.proof || '';
            field('f-desc').value = from.desc;
        }
        $('form').addEventListener('input', checkForm);
        document.getElementById('f-draft')?.addEventListener('change', () => moveForm(() => openForm('new')));
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void saveForm();
        });
        begin(
            d
                ? {
                      file: localPath(d.file),
                      before: session.loaded.files[d.file] ?? '',
                      place: { name: d.name, line: d.line },
                  }
                : null,
        );
        checkForm();
        field('f-name').focus();
    }

    /** Cancel: throws away what the form says. */
    function closeForm() {
        end();
        renderSide();
    }
    /** ×: puts the form away. What was typed in it is there again when the same button opens it. */
    function hideForm() {
        putAway();
        renderSide();
    }

    const formModule = (): string => {
        const el = $('f-module');
        if (el instanceof HTMLInputElement) return el.value.trim();
        return el instanceof HTMLSelectElement ? el.value : (el.dataset.value ?? '');
    };
    /** A draft with no modules: a theorem needs one to go in, so adding the first theorem makes one, named here. */
    const makesModule = () => $('f-module') instanceof HTMLInputElement;
    /** A name to start from for a draft's first module: the draft's own, as in first-thoughts and FirstThoughts. */
    const firstModule = () =>
        titleOf(session.mine)
            .split(/[^A-Za-z0-9]+/)
            .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
            .join('') || 'Main';

    let draft: { file: string; change: Change; key: string } | null = null; // the form's result, once it checks
    /** The change to its file that the form asks for: a theorem added, or changed wherever it is by then. */
    const changeTo =
        (
            file: string,
            mod: string,
            now: Written,
            editing = open?.editing,
            imports = makesModule() ? (open?.imports ?? []) : null,
        ): Change =>
        (was) => {
            const text = was ?? (imports && imports.reduce(withImport, ''));
            if (text === null) return { lost: `${file} isn't there any more.` };
            if (editing) return editAgain(editing.before, editing.place, now, text);
            if (onDisk(session.mine).byKey.has(`${mod}.${now.name}`))
                return { lost: `${mod} already has a theorem named ${now.name}.` };
            return { text: appendDecl(text, declText(now.name, now.prop, now.proof, now.desc)) };
        };
    function checkForm() {
        const name = field('f-name').value.trim(),
            prop = field('f-prop').value.trim(),
            proof = field('f-proof').value.trim(),
            desc = field('f-desc').value;
        const mod = formModule();
        const file = fileOfModule(mod) ?? (makesModule() ? `${mod.split('.').join('/')}.ul` : '');
        const st = $('f-status');
        draft = null;
        field('f-add').disabled = true;
        $('f-reading').innerHTML = prop ? reading(prop) : '';
        $('f-symbols').innerHTML = '';
        $('f-infer').innerHTML = '';
        $('f-imports').innerHTML = '';
        $('f-src').textContent = name && (prop || proof) ? declText(name, prop, proof, desc) : '';
        const set = (cls: string, text: string) => {
            st.className = `status ${cls}`;
            st.textContent = text;
        };
        if (!name && !prop && !proof)
            return set('', 'Give it a name, then a proposition, a proof, or both. Unilog checks it as you type.');
        if (!/^[a-z0-9][A-Za-z0-9_']*$/.test(name))
            return set('bad', "A name starts with a lowercase letter or a digit, then letters, digits, _ or '.");
        const wrong = makesModule() && badModule(mod);
        if (wrong) return set('bad', wrong);
        // Left as it was, the name is what the file has now: it may have been renamed there.
        const editing = open?.editing;
        const called = editing && nameNow(editing);
        const key = `${mod}.${editing && called && name === editing.place.name ? called : name}`;
        if (key !== `${mod}.${called}` && session.loaded.byKey.has(key))
            return set('bad', `${mod} already has a theorem named ${name}.`);
        if (!prop && !proof) return set('', 'Now the proposition, or a proof for Unilog to work it out from.');
        if (prop) {
            const perr = Unilog.propositionError(prop);
            if (perr) return set('bad', perr.replace(/^<query>:/, 'At '));
            symbols(prop);
        }
        const change = changeTo(file, mod, { name, prop, proof, desc });
        const made = change(session.files[file] ?? null);
        if ('lost' in made) {
            set('bad', made.lost);
            if (editing)
                $('f-infer').innerHTML =
                    `<div class="infer"><span>${called ? 'What you wrote is still here, and nothing was saved.' : 'What you wrote is still here.'}</span>` +
                    `<button type="button" class="ghost small" data-act="mine">${called ? 'Use mine instead' : 'Add it as a new theorem'}</button></div>`;
            return;
        }
        const { load: L, problem } = check(file, made.text);
        if (problem) {
            set('bad', problem);
            if (proof) {
                suggestImports(proof, file, mod);
                if (prop) {
                    // The proof may check on its own and prove something other than what was written.
                    const bare = changeTo(file, mod, { name, prop: '', proof, desc })(session.files[file] ?? null);
                    const alt = 'text' in bare ? check(file, bare.text) : undefined;
                    const p = !alt?.problem && alt?.load.byKey.get(key)?.prop;
                    if (p) inferred(p, 'The proof checks, but it proves something else:', 'Use that instead');
                }
            }
            return;
        }
        const d = L.byKey.get(key);
        if (!d) return set('bad', `${key} didn't load.`);
        draft = { file, change, key };
        $('f-src').textContent = (made.text ?? '')
            .split('\n')
            .slice(d.top, d.end + 1)
            .join('\n');
        field('f-add').disabled = false;
        if (!prop) {
            inferred(d.prop, 'Unilog works out that it proves:', 'Fill it in');
            symbols(d.prop);
        }
        if (d.kind === 'axiom') set('ok', 'Unilog: an axiom. It has no proof, so it is held without argument.');
        else if (!d.restsOn.length)
            set(
                'ok',
                'Unilog: an inference that rests on no axioms. It is true by logic alone, whatever anyone believes.',
            );
        else
            set(
                'ok',
                `Unilog: an inference. The proof checks, and it rests on ${d.restsOn.length} axiom${d.restsOn.length === 1 ? '' : 's'}: ${d.restsOn.join(', ')}.`,
            );
    }

    /** The theorem changed on disk too, or went: what is written here goes in its place, or is a new theorem. */
    function useMine() {
        const e = open?.editing;
        if (!open || !e) return;
        const text = session.files[e.file] ?? '';
        const found = findAgain(e.before, e.place, text);
        if ('at' in found) {
            e.before = text;
            e.place = found.at;
        } else {
            open.editing = null;
            open.form.mode = 'new';
            open.el.querySelector('h2')!.textContent = `New theorem in ${titleOf(session.mine)}`;
            open.el.querySelector('[data-act="delete"]')?.remove();
            $('f-add').textContent = 'Add theorem';
        }
        checkForm();
    }

    function inferred(prop: string, label: string, button: string) {
        $('f-infer').innerHTML =
            `<div class="infer"><span>${esc(label)}</span><b>${reading(prop)}</b><code>${esc(prop)}</code>` +
            `<button type="button" class="ghost small" data-fill="${esc(prop)}">${esc(button)}</button></div>`;
    }

    function symbols(prop: string) {
        const known = knownAtoms();
        let atoms: string[];
        try {
            atoms = [...atomsOf(Unilog.syntax(prop))];
        } catch {
            return;
        }
        $('f-symbols').innerHTML = atoms
            .map((a) => {
                if (known.has(a)) return `<span>${esc(a)} · in ${known.get(a)}</span>`;
                const near = [...known.keys()].find((k) => editDistance(k, a) <= 2 && k !== a);
                return `<span class="new">${esc(a)} · new${near ? `: did you mean ${esc(near)}?` : ', used nowhere else'}</span>`;
            })
            .join('');
    }

    /** Modules the proof names but the module being written in doesn't import, each with a button to import it. */
    function suggestImports(proof: string, file: string, mod: string) {
        const want = wantedImports(proof, file, mod);
        $('f-imports').innerHTML = [...want]
            .map(
                ([m, names]) =>
                    `<div class="imp"><span><code>${esc([...names].join(', '))}</code> is in <b>${esc(m)}</b>, which ${esc(mod)} doesn't import.</span>` +
                    `<button type="button" class="ghost small" data-import="${esc(m)}">Import ${esc(m)}</button></div>`,
            )
            .join('');
    }

    async function addImport(m: string) {
        const file = fileOfModule(formModule());
        if (!file) {
            if (makesModule()) open?.imports.push(m); // written with the theorem
            return checkForm();
        }
        const bad = (msg: string) => {
            $('f-status').className = 'status bad';
            $('f-status').textContent = msg;
        };
        const w = open;
        try {
            await save(file, (now) =>
                now === null
                    ? { lost: `${file} isn't there any more.` }
                    : { text: importsOf(now).includes(m) ? now : withImport(now, m) },
            );
        } catch (e) {
            if (open === w) bad(`${m} wasn't imported. ${writeFailed(e)}`);
            return;
        }
        if (!w || open !== w) return;
        w.seen = session.files;
        checkForm();
        $('f-status').insertAdjacentHTML(
            'afterbegin',
            `<span class="done">Added <code>import ${esc(m)};</code> to ${esc(file)}.</span>\n`,
        );
    }

    /**
     * Puts a theorem's name in the proof being written.
     */
    function intoProof(key: string) {
        if (!writing()) return;
        const d = currentLoad().byKey.get(key);
        if (!d) return;
        const f = field('f-proof');
        const s = f.selectionStart ?? f.value.length,
            e = f.selectionEnd ?? s;
        const before = f.value.slice(0, s),
            after = f.value.slice(e);
        const ins =
            (before && !/[\s(]$/.test(before) ? ' ' : '') + d.name + (after && !/^[\s)]/.test(after) ? ' ' : '');
        f.value = before + ins + after;
        f.focus();
        f.selectionStart = f.selectionEnd = s + ins.length;
        checkForm();
    }

    async function saveForm() {
        if (!draft) return;
        const { file, change, key } = draft;
        draft = null;
        field('f-add').disabled = true;
        if (!(await write(file, change, 'f-status'))) return;
        state.sel = key;
        state.lastModule = key.slice(0, key.lastIndexOf('.'));
        state.scope = { kind: 'all' };
        nav.render();
    }

    async function deleteTheorem(btn: HTMLElement) {
        const e = open?.editing;
        if (!e) return;
        const d = session.loaded.byKey.get(`${formModule()}.${nameNow(e)}`);
        if (!d) return; // gone already: the form says so
        const users = session.loaded.usedBy.get(d.key) || [];
        const say = (text: string) => {
            $('f-status').className = 'status bad';
            $('f-status').textContent = text;
        };
        if (users.length)
            return say(
                `Can't delete it: ${users.join(', ')} ${users.length === 1 ? 'uses' : 'use'} it. Change or delete ${users.length === 1 ? 'that' : 'those'} first.`,
            );
        if (btn.dataset.sure !== 'yes') {
            btn.dataset.sure = 'yes';
            btn.textContent = 'Click again to delete';
            return;
        }
        const change: Change = (now) =>
            now === null ? { lost: `${e.file} isn't there any more.` } : editAgain(e.before, e.place, null, now);
        if (!(await write(e.file, change, 'f-status'))) return;
        state.sel = null;
        nav.render();
    }

    return {
        openModuleForm,
        addModule,
        addRefutation,
        openNew,
        openForm,
        closeForm,
        hideForm,
        putAway,
        drawn,
        useMine,
        checkForm,
        addImport,
        intoProof,
        saveForm,
        deleteTheorem,
    };
}
