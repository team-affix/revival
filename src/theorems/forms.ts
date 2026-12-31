// Writing: New theorem and Edit, New module, and keeping a refutation. Unilog checks each as it is typed, and nothing
// is written that doesn't check.
import { refutation } from '../model/refutation';
import { declText, editDistance, moduleOfPath, withImport } from '../model/source';
import { clean, localPath, pkgOf, writeFailed } from '../session/session';
import type { App } from '../shell/page';
import { $, esc, field } from '../ui/html';
import { atomsOf, reading } from '../ui/words';
import * as Unilog from '../unilog';
import type { TheoremsData } from './data';
import type { TheoremsPopup } from './popup';
import type { TheoremsView } from './view';

/** `view`: the page, once it is made: it needs `pick` from here first. */
export function createTheoremsForms(
    { session, state, nav }: App,
    data: TheoremsData,
    { renderSide }: TheoremsPopup,
    view: () => TheoremsView,
) {
    const { check, cidOf, editable, fileOfModule, isLocal, loadOf, modulesOf, save, titleOf } = session;
    const { currentLoad, gid, inScope, knownAtoms, wantedImports, withDecl, writing } = data;

    // ---------- New module ----------

    /** Adding a module to this package: a new file, named by its module name, with an optional description. */
    function openModuleForm() {
        state.form = { mode: 'module' };
        if (state.view !== 'beliefs') nav.setView('beliefs');
        const none = !Object.keys(session.files).length;
        $('side').innerHTML = `<form id="form" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>New module in ${esc(titleOf(session.mine))}</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      ${none ? '<p class="reading">Theorems are written in modules. This package has none yet.</p>' : ''}
      <label for="m-name">Name</label>
      <input id="m-name" placeholder="Stances">
      <p class="reading" id="m-file"></p>
      <label for="m-desc">Description <span>optional, kept as a comment at the top of the file</span></label>
      <textarea id="m-desc" rows="3" placeholder="What this module is for"></textarea>
      <p class="status" id="m-status" aria-live="polite"></p>
      <div class="actions"><button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="m-add" disabled>Add module</button></div>
    </form>`;
        $('form').addEventListener('input', checkModuleForm);
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void addModule();
        });
        document.body.classList.add('composing');
        checkModuleForm();
        const i = field('m-name');
        i.focus();
        i.selectionStart = i.selectionEnd = i.value.length;
    }

    let moduleDraft: { name: string; file: string; text: string } | null = null;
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
        const bad = parts.find((p) => !/^[A-Za-z0-9_']+$/.test(p));
        if (bad !== undefined)
            return set(
                'bad',
                bad
                    ? `'${bad}' can't be part of a module name: use letters, digits, _ and ', with dots between parts.`
                    : 'A module name has no empty parts: no dot at the start or end, and no two dots together.',
            );
        const taken = Object.keys(session.files).includes(file) || session.loaded.decls.some((d) => d.module === name);
        if (taken) return set('bad', `There is already a module ${name}.`);
        const desc = field('m-desc').value.trim();
        const text = desc
            ? `${desc
                  .split('\n')
                  .map((l) => `# ${l.trim()}`.trimEnd())
                  .join('\n')}\n`
            : '';
        const L = check(file, text);
        if (L.problems.length) return set('bad', clean(L.problems[0]!.message));
        moduleDraft = { name, file, text };
        field('m-add').disabled = false;
        set('ok', 'Ready.');
    }
    async function addModule() {
        if (!moduleDraft) return;
        const { name, file, text } = moduleDraft;
        moduleDraft = null;
        field('m-add').disabled = true;
        try {
            await save(file, text);
        } catch (e) {
            $('m-status').className = 'status bad';
            $('m-status').textContent = writeFailed(e);
            return;
        }
        state.form = null;
        moduleDraft = null;
        document.body.classList.remove('composing');
        state.sel = null;
        state.modSel = name;
        state.lastModule = name;
        nav.render();
    }

    // ---------- Keeping a refutation ----------

    /** Keeps a refutation of the selected contradiction in belief set t: opens New theorem there, filled in. */
    function keepRefutation(t: string) {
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
        openForm('new', { name, parts: { prop: R.prop, proof: R.proof }, prop: R.prop, desc }, tm);
    }

    // ---------- Writing a theorem: new, or editing one ----------

    /** New theorem, in the set being worked in (or, when browsing outside every set, in the first open one). */
    function openNew() {
        if (!session.open.length) return; // nothing to write in: + Open or create first
        if (!editable()) {
            const t = session.open.find(isLocal) || session.first;
            loadOf(t);
            nav.activate(t);
            nav.render();
        }
        openForm('new');
    }

    /** What a new theorem starts from: a theorem to copy, or a refutation to keep. */
    interface Start {
        name: string;
        prop: string;
        desc: string;
        parts: { prop: string; proof: string } | null;
    }

    function openForm(mode: 'new' | 'edit', from?: Start, inModule?: string) {
        const d = mode === 'edit' && state.sel ? session.loaded.byKey.get(state.sel) : undefined;
        if (mode === 'edit' && !d?.parts) {
            alert(
                'This theorem shares its lines with another, so Revival cannot edit it on its own. Edit the file in a text editor.',
            );
            return;
        }
        const mods = Object.keys(session.files).map(moduleOfPath);
        if (!d && !mods.length) return openModuleForm(); // a theorem needs a module to go in
        state.form = { mode, key: d?.key };
        if (state.view !== 'beliefs') nav.setView('beliefs');
        const selMod = state.sel ? session.loaded.byKey.get(state.sel)?.module : undefined;
        // It goes where the person is looking: the module they picked, are viewing, or last added to.
        const prefer = [
            inModule,
            state.modSel,
            state.scope.kind === 'module' ? state.scope.name : undefined,
            selMod,
            state.lastModule,
        ].find((m): m is string => !!m && mods.includes(m));
        const curMod = d ? d.module : prefer || mods[0];
        $('side').innerHTML = `<form id="form" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>${mode === 'new' ? `New theorem in ${esc(titleOf(session.mine))}` : 'Edit theorem'}</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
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
      <label for="f-desc">Description <span>optional, kept as a comment above it</span></label>
      <textarea id="f-desc" rows="2" placeholder="What it means, in your words"></textarea>
      <label for="f-module">Module</label>
      ${d ? `<p class="fixed" id="f-module" data-value="${esc(d.module)}">${esc(d.module)} <span>${esc(localPath(d.file))}</span></p>` : `<select id="f-module">${mods.map((m) => `<option${m === curMod ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>`}
      <div id="f-symbols"></div>
      <p class="status" id="f-status" aria-live="polite"></p>
      <details class="gen"><summary>Source Revival will write</summary><pre class="src" id="f-src"></pre></details>
      <div class="actions">${mode === 'edit' ? '<button type="button" class="ghost danger" data-act="delete">Delete</button><span class="grow"></span>' : ''}
        <button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="f-add" disabled>${mode === 'new' ? 'Add theorem' : 'Save'}</button></div>
    </form>`;
        if (d?.parts) {
            field('f-name').value = d.name;
            field('f-prop').value = d.parts.prop;
            field('f-proof').value = d.parts.proof;
            field('f-desc').value = d.desc;
        }
        if (from) {
            // A copy of a theorem from another package, to change here. Its proof may need that module imported.
            field('f-name').value = session.loaded.byKey.has(`${formModule()}.${from.name}`)
                ? `my_${from.name}`
                : from.name;
            field('f-prop').value = from.parts?.prop || from.prop;
            field('f-proof').value = from.parts?.proof || '';
            field('f-desc').value = from.desc;
        }
        $('form').addEventListener('input', checkForm);
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void saveForm();
        });
        document.body.classList.add('composing');
        checkForm();
        field('f-name').focus();
    }

    function closeForm() {
        state.form = null;
        draft = null;
        document.body.classList.remove('composing');
        renderSide();
    }

    const formModule = (): string => {
        const el = $('f-module');
        return el instanceof HTMLSelectElement ? el.value : (el.dataset.value ?? '');
    };

    let draft: { file: string; text: string; key: string } | null = null; // the form's result, once it checks
    function checkForm() {
        const name = field('f-name').value.trim(),
            prop = field('f-prop').value.trim(),
            proof = field('f-proof').value.trim(),
            desc = field('f-desc').value;
        const mod = formModule();
        const file = fileOfModule(mod) ?? '';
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
        const key = `${mod}.${name}`;
        if (key !== state.form?.key && session.loaded.byKey.has(key))
            return set('bad', `${mod} already has a theorem named ${name}.`);
        if (!prop && !proof) return set('', 'Now the proposition, or a proof for Unilog to work it out from.');
        if (prop) {
            const perr = Unilog.propositionError(prop);
            if (perr) return set('bad', perr.replace(/^<query>:/, 'At '));
            symbols(prop);
        }
        const text = withDecl(file, declText(name, prop, proof, desc));
        const L = check(file, text);
        const err = L.problems[0];
        if (err) {
            set('bad', clean(err.message));
            if (proof) {
                suggestImports(proof, file, mod);
                if (prop) {
                    // The proof may check on its own and prove something other than what was written.
                    const alt = check(file, withDecl(file, declText(name, '', proof, desc)));
                    const p = !alt.problems.length && alt.byKey.get(key)?.prop;
                    if (p) inferred(p, 'The proof checks, but it proves something else:', 'Use that instead');
                }
            }
            return;
        }
        const d = L.byKey.get(key);
        if (!d) return set('bad', `${key} didn't load.`);
        draft = { file, text, key };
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
        if (!file) return;
        const text = withImport(session.files[file] ?? '', m);
        const L = check(file, text);
        const bad = (msg: string) => {
            $('f-status').className = 'status bad';
            $('f-status').textContent = msg;
        };
        if (L.problems.length) return bad(`Importing ${m} doesn't check: ${clean(L.problems[0]!.message)}`);
        try {
            await save(file, text);
        } catch (e) {
            return bad(writeFailed(e));
        }
        checkForm();
        $('f-status').insertAdjacentHTML(
            'afterbegin',
            `<span class="done">Added <code>import ${esc(m)};</code> to ${esc(file)}.</span>\n`,
        );
    }

    /**
     * A click on a theorem: while writing one, it puts the name in the proof; otherwise it selects it. From anywhere
     * but the graph itself (`reveal`), the graph brings it into view if it is out of view.
     */
    function pick(key: string, reveal = true) {
        if (!state.form) return view().select(key, reveal);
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
        view().tgraph.flash(gid(key));
        checkForm();
    }

    async function saveForm() {
        if (!draft) return;
        const { file, text, key } = draft;
        const wasNew = state.form?.mode === 'new';
        draft = null;
        field('f-add').disabled = true;
        try {
            await save(file, text);
        } catch (e) {
            $('f-status').className = 'status bad';
            $('f-status').textContent = writeFailed(e);
            return;
        }
        state.form = null;
        draft = null;
        document.body.classList.remove('composing');
        state.sel = key;
        state.lastModule = key.slice(0, key.lastIndexOf('.'));
        const saved = session.loaded.byKey.get(key);
        if (state.scope.kind === 'browse' || !saved || !inScope(saved)) state.scope = { kind: 'all' };
        nav.render();
        view().tgraph.reveal(gid(key));
        if (wasNew) view().tgraph.flash(gid(key));
        const el = document.querySelector(`.card[data-key="${CSS.escape(key)}"]`);
        if (el) {
            el.classList.add('flash');
            el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
    }

    async function deleteTheorem(btn: HTMLElement) {
        const d = state.form?.key ? session.loaded.byKey.get(state.form.key) : undefined;
        if (!d) return;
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
        const file = localPath(d.file);
        const text = withDecl(file, null);
        const L = check(file, text);
        if (L.problems.length) return say(clean(L.problems[0]!.message));
        try {
            await save(file, text);
        } catch (e) {
            return say(writeFailed(e));
        }
        state.form = null;
        state.sel = null;
        document.body.classList.remove('composing');
        nav.render();
    }

    return {
        openModuleForm,
        addModule,
        keepRefutation,
        openNew,
        openForm,
        closeForm,
        checkForm,
        addImport,
        pick,
        saveForm,
        deleteTheorem,
    };
}
