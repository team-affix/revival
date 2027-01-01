// The Theorems page's pop-up: a theorem, a module, or the belief set being worked in.
import { refutation } from '../model/refutation';
import { importsOf, type Theorem } from '../model/source';
import { base, pkgOf, type Load } from '../session/session';
import type { App } from '../shell/page';
import { more, wholeCid } from '../shell/parts';
import { $, esc } from '../ui/html';
import { reading, statement, steps } from '../ui/words';
import type { TheoremsData } from './data';

export function createTheoremsPopup({ session, state, parts }: App, data: TheoremsData) {
    const { colorOf, depsOf, editable, fileOfModule, isLocal, relFile, tagOf, titleOf } = session;
    const { chosen, currentLoad, underModule, usedByAll } = data;
    const { dot } = parts;

    /** A module, or a name part like Ethics with modules under it: where it comes from, what it imports, its theorems. */
    function renderModuleSide(m: string) {
        const L = currentLoad();
        const decls = L.decls.filter((d) => underModule(d, m));
        const mods = [...new Set(decls.map((d) => d.module))].sort();
        const own = decls.filter((d) => d.module === m);
        const mineFile = state.scope.kind !== 'browse' ? fileOfModule(m) : undefined;
        const isModule = own.length > 0 || (mods.length === 1 && mods[0] === m) || !!mineFile;
        const pkgs = decls.length ? [...new Set(decls.map(pkgOf))] : [session.mine];
        const ax = decls.filter((d) => d.kind === 'axiom').length;
        const pkgLine = (p: string) =>
            `${dot(p)}${p === session.mine ? `${esc(titleOf(session.mine))} (this draft)` : isLocal(p) ? esc(p) : `<code>${esc(tagOf(p))}</code>`}`;
        const link = (d: Theorem) =>
            `<li><button type="button" data-key="${esc(d.key)}">${dot(pkgOf(d))}<span>${reading(d.view || d.prop)}<small>${esc(d.name)}${d.kind === 'axiom' ? '' : ' · ∴'}</small></span></button></li>`;
        const mineModule =
            isModule && pkgs.length === 1 && pkgs[0] === session.mine && state.scope.kind !== 'browse' && editable();
        const scoped = state.scope.kind === 'module' && state.scope.name === m;
        const actions = () =>
            `<div class="btn-row">${scoped ? '' : `<button type="button" class="primary" data-act="scope-module" data-name="${esc(m)}">Show only ${isModule ? 'this module' : 'these modules'}</button>`}` +
            (mineModule
                ? `<button type="button" class="ghost" data-act="new-in" data-name="${esc(m)}">+ New theorem here</button>`
                : '') +
            `</div>`;
        const theorems = `<h3>${decls.length} theorem${decls.length === 1 ? '' : 's'}</h3><ul class="links">${decls.map(link).join('')}</ul>`;
        let body = '';
        if (isModule) {
            const d0 = own[0] || decls[0];
            const file = d0 ? d0.file : `${base(session.mine)}/${mineFile}`;
            const text = L.files[file] ?? '';
            const lines = text.split('\n');
            const head: string[] = [];
            for (const l of lines) {
                if (/^\s*#/.test(l)) head.push(l.replace(/^\s*# ?/, ''));
                else if (l.trim()) break;
                else if (head.length) head.push('');
            }
            // The comment at the top of the file describes the module, unless it is the first theorem's description.
            const firstDesc = own.length ? own.reduce((a, b) => (a.line < b.line ? a : b)).desc : '';
            const about = head.join('\n').trim();
            const imports = importsOf(text);
            const importedBy = [
                ...new Set(L.decls.filter((d) => importsOf(L.files[d.file] ?? '').includes(m)).map((d) => d.module)),
            ];
            const modBtn = (x: string) =>
                `<button type="button" class="chip" data-module="${esc(x)}">${esc(x)}</button>`;
            body =
                (about && about !== firstDesc ? `<p class="desc">${esc(about)}</p>` : '') +
                actions() +
                more(
                    'module',
                    `<dl class="facts"><dt>Package</dt><dd>${pkgs.map(pkgLine).join('<br>')}</dd><dt>File</dt><dd><code>${esc(relFile(file))}</code></dd>` +
                        `<dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${decls.length - ax}</dd></dl>` +
                        `<h3>Imports</h3>${imports.length ? `<div class="chips">${imports.map(modBtn).join('')}</div>` : '<p class="note">Nothing.</p>'}` +
                        `<h3>Imported by</h3>${importedBy.length ? `<div class="chips">${importedBy.map(modBtn).join('')}</div>` : '<p class="note">No module in what is loaded.</p>'}` +
                        theorems,
                );
        } else {
            body =
                `<div class="chips">${mods.map((x) => `<button type="button" class="chip" data-module="${esc(x)}">${esc(x.slice(m.length + 1))}</button>`).join('')}</div>` +
                actions() +
                more(
                    'module',
                    `<dl class="facts"><dt>Packages</dt><dd>${pkgs.map(pkgLine).join('<br>')}</dd><dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${decls.length - ax}</dd></dl>` +
                        theorems,
                );
        }
        $('side').innerHTML =
            `<div class="side-head"><span class="badge mod">${isModule ? 'Module' : 'Modules'}</span><span class="grow"></span>` +
            `<button type="button" class="x" data-act="close" aria-label="Close">×</button></div>` +
            `<h2><code class="modname">${esc(m)}</code></h2>` +
            body;
    }

    // ---------- A theorem ----------

    // Each theorem selected besides the one clicked last has a pop-up of its own, beside it: they are made here, and
    // put away when it is no longer selected.
    const alsoPops = new Map<string, HTMLElement>();
    function renderAlso(keys: string[], L: Load) {
        for (const [k, el] of alsoPops)
            if (!keys.includes(k)) {
                el.remove();
                alsoPops.delete(k);
            }
        let after: Element = $('side');
        for (const k of keys) {
            let el = alsoPops.get(k);
            if (!el) {
                el = document.createElement('aside');
                el.className = 'also-pop';
                el.dataset.key = k;
                alsoPops.set(k, el);
            }
            after.after(el);
            after = el;
            el.innerHTML = theoremPop(L.byKey.get(k)!, L, true);
        }
    }

    function renderSide(): void {
        if (state.form) return renderAlso([], currentLoad()); // the form stays as it is while it is open
        $('side').scrollTop = 0;
        const L = currentLoad();
        const keys = chosen();
        renderAlso(keys.length > 1 ? keys.slice(0, -1) : [], L);
        if (!state.sel && state.modSel) return renderModuleSide(state.modSel);
        const d = state.sel ? L.byKey.get(state.sel) : undefined;
        if (!d) return renderSetSide();
        $('side').innerHTML = theoremPop(d, L, keys.length > 1);
    }

    /**
     * A theorem's pop-up. First what it says, in words, then the theorem as Unilog has it: its proposition and its proof,
     * as written, and its name; then where it is and what it rests on. The laid-out readings, and the rest, are under More. One of `several` selected closes on its own.
     */
    function theoremPop(d: Theorem, L: Load, several: boolean): string {
        const browse = state.scope.kind === 'browse';
        const pkg = pkgOf(d);
        const mine = pkg === session.mine && !browse && editable();
        const contra = d.prop === 'false';
        // Where a copy, or a refutation, can go: the package folders that are open.
        const targets = session.open.filter(isLocal);
        const link = (k: string) => {
            const x = L.byKey.get(k);
            return `<li><button type="button" data-key="${esc(k)}">${x ? dot(pkgOf(x)) : ''}<span>${x ? reading(x.view || x.prop) : esc(k)}<small>${esc(k)}</small></span></button></li>`;
        };
        const rests = d.restsOn.filter((k) => k !== d.key);
        // What uses it, wherever that is: a theorem that isn't in what is shown is gone to.
        const { theorems: usedBy, whole } = usedByAll(pkg, d.key);
        const user = (x: Theorem) => {
            const here = L.byKey.get(x.key);
            if (here && pkgOf(here) === pkgOf(x)) return link(x.key);
            return `<li><button type="button" data-act="to-theorem" data-pkg="${esc(pkgOf(x))}" data-theorem="${esc(x.key)}">${dot(pkgOf(x))}<span>${reading(x.view || x.prop)}<small>${esc(x.key)} · ${esc(titleOf(pkgOf(x)))}</small></span></button></li>`;
        };
        const source =
            (d.desc
                ? `${d.desc
                      .split('\n')
                      .map((l) => `# ${l}`.trimEnd())
                      .join('\n')}\n`
                : '') + d.src;
        const written = d.parts?.prop;
        const proof = d.parts ? d.parts.proof : d.kind === 'inference' ? d.src : '';
        const box = (label: string, code: string, note = '') =>
            `<h3>${label}</h3><div class="formal"><code>${esc(code)}</code><button type="button" data-copy="${esc(code)}">Copy</button></div>${note}`;
        const copies = mine
            ? ''
            : targets
                  .map(
                      (t) =>
                          `<button type="button" class="ghost" data-act="copy-in" data-ws="${esc(t)}">Edit a copy in ${esc(titleOf(t))}</button>`,
                  )
                  .join('');
        return (
            `<div class="side-head"><span class="badge ${contra ? 'contra' : d.kind === 'axiom' ? 'ax' : 'inf'}" style="--c:${colorOf(pkg)}">${contra ? '⊥ Contradiction' : d.kind === 'axiom' ? 'Axiom' : '∴ Inference'}</span>` +
            `<span class="grow"></span>${mine ? `<button type="button" class="ghost small" data-act="edit">Edit</button>` : ''}` +
            (several
                ? `<button type="button" class="x" data-act="unchoose" data-key="${esc(d.key)}" aria-label="Close this one">×</button></div>`
                : `<button type="button" class="x" data-act="close" aria-label="Close">×</button></div>`) +
            `<p class="in-words">${reading(d.view || d.prop)}</p>` +
            `<div class="fields">` +
            box(
                'Proposition',
                written || d.prop,
                written ? '' : `<p class="note">Not written in the file: Unilog works it out from the proof.</p>`,
            ) +
            (d.kind === 'inference' ? box('Proof', proof) : '') +
            box('Name', d.name) +
            `</div>` +
            `<p class="note where">${state.view === 'map' ? `<button type="button" class="chip" data-act="mod" data-id="${esc(`${pkg}::${d.module}`)}">${esc(d.module)}</button>` : `${esc(d.module)},`} in ${parts.pkgChip(pkg)}</p>` +
            (rests.length
                ? `<h3>Rests on ${rests.length} axiom${rests.length === 1 ? '' : 's'}</h3><div class="chips">${rests
                      .slice(0, 6)
                      .map(
                          (k) =>
                              `<button type="button" class="chip" data-key="${esc(k)}" title="${esc(k)}">${esc(L.byKey.get(k)?.name ?? k)}</button>`,
                      )
                      .join(
                          '',
                      )}${rests.length > 6 ? `<span class="note">and ${rests.length - 6} more</span>` : ''}</div>`
                : '') +
            (contra && !browse ? refuteSection(d, L, rests, targets) : '') +
            more(
                // Alone, More stays open for every theorem once opened; with several, each pop-up has its own.
                several ? `theorem:${d.key}` : 'theorem',
                (d.desc ? `<h3>Description</h3><p class="desc">${esc(d.desc)}</p>` : '') +
                    `<h3>Proposition, laid out</h3><div class="laid-out">${statement(d)}</div>` +
                    (d.proof
                        ? `<h3>Proof, step by step</h3><div class="steps">${steps(d.proof, (k) => L.byKey.get(k))}</div>`
                        : '') +
                    `<dl class="facts"><dt>Module</dt><dd>${esc(d.module)}</dd>` +
                    `<dt>Package</dt><dd>${dot(pkg)}${isLocal(pkg) ? `${esc(pkg)}${mine ? ' (this draft)' : ''}` : `<code>${esc(tagOf(pkg))}</code>`}</dd><dt>File</dt><dd><code>${esc(relFile(d.file))}:${d.line}</code></dd></dl>` +
                    (d.kind === 'axiom'
                        ? ''
                        : `<h3>Rests on ${rests.length} axiom${rests.length === 1 ? '' : 's'}</h3><ul class="links">${rests.map(link).join('')}</ul>`) +
                    `<h3>Used by ${usedBy.length}</h3>` +
                    (usedBy.length
                        ? `<ul class="links">${usedBy.map(user).join('')}</ul>`
                        : `<p class="note">Nothing here uses it.</p>`) +
                    (whole ? '' : `<p class="note">Not every package has been read, so there may be more.</p>`) +
                    `<div class="btn-row"><button type="button" class="ghost" data-copy="${esc(source)}">Copy source</button>${copies}</div>`,
            )
        );
    }

    // ---------- The belief set ----------

    /** The belief set being worked in, once its name is clicked: what it is, and what can be done with it. */
    function renderSetSide() {
        if (!session.mine || !state.setSel) return void ($('side').innerHTML = '');
        const r = session.mine,
            L = session.loaded,
            all = L.decls;
        const ax = all.filter((x) => x.kind === 'axiom').length;
        const own = all.filter((d) => pkgOf(d) === r).length;
        const contras = all.filter((d) => d.prop === 'false');
        const l = session.locals.get(r);
        const link = (d: Theorem) =>
            `<li><button type="button" data-key="${esc(d.key)}">${dot(pkgOf(d))}<span>${esc(d.name)}<small>${esc(d.key)} · rests on ${d.restsOn.length} axiom${d.restsOn.length === 1 ? '' : 's'}</small></span></button></li>`;
        $('side').innerHTML =
            `<div class="side-head"><span class="badge root" style="--c:${colorOf(r)}">${l ? 'Draft' : 'Belief set'}</span><span class="grow"></span>` +
            `<button type="button" class="x" data-act="close" aria-label="Close">×</button></div>` +
            `<h2>${esc(titleOf(r))}</h2>` +
            (contras.length
                ? `<p class="note contra-note">It proves <b>false</b>: what ${contras.length === 1 ? 'this rests' : 'these rest'} on can't all be true together.</p><ul class="links">${contras.map(link).join('')}</ul>`
                : '') +
            `<div class="btn-row">` +
            (l
                ? `<button class="ghost" type="button" data-act="pack" data-ws="${esc(r)}" title="dpm pack: its package goes into the IPFS node, where other drafts can depend on it">Pack</button>` +
                  `<button class="ghost" type="button" data-act="deps" data-ws="${esc(r)}">Dependencies</button>`
                : '') +
            `<button class="ghost" type="button" data-act="close-ws" data-ws="${esc(r)}">Close</button>` +
            `</div>` +
            packedLine(r) +
            more(
                'set',
                `<dl class="facts">${l ? `<dt>Folder</dt><dd><code>${esc(l.path)}</code></dd>` : ''}` +
                    `<dt>Theorems</dt><dd>${all.length}: ${own} its own, ${all.length - own} from what it depends on</dd>` +
                    `<dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${all.length - ax}</dd>` +
                    `<dt>Depends on</dt><dd>${
                        depsOf(r)
                            .map((m) => esc(titleOf(m)))
                            .join('; ') || 'nothing'
                    }</dd></dl>` +
                    `<div class="legend"><span><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-ax"/></svg>Axiom</span><span><svg viewBox="-10 -10 20 20"><circle r="7" class="lg-inf"/><text y="3.5">∴</text></svg>Inference</span><span><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-contra"/><text y="3.5">⊥</text></svg>Contradiction</span></div>`,
            );
    }

    const packedLine = (r: string) => {
        const cid = session.packed.get(r);
        return cid
            ? `<p class="status ok" id="pack-status">Packed as ${wholeCid(cid)} <button type="button" class="ghost small" data-act="pkg-of" data-pkg="${esc(cid)}">Show it</button><button type="button" class="ghost small" data-copy="${esc(cid)}">Copy CID</button></p>`
            : `<p class="status" id="pack-status" aria-live="polite"></p>`;
    };

    /** On a contradiction: what keeping a refutation of it in each of the open package folders would say. */
    function refuteSection(d: Theorem, S: Load, rests: string[], targets: string[]) {
        const R = refutation(d, S.byKey);
        const intro =
            `<p class="note contra-note">This set proves <b>false</b>, so the ${rests.length} axiom${rests.length === 1 ? '' : 's'} it rests on can't all be true together. ` +
            `Any belief set can keep that as one theorem: <i>if all of these, then false</i>. It is true by logic alone, so keeping it believes none of them, and needs no import or dependency.</p>`;
        const premises = `<ol class="premises">${R.hyps
            .map((k) => {
                const x = S.byKey.get(k);
                return `<li>${x ? reading(x.view || x.prop) : esc(k)}<small>${esc(k)}</small></li>`;
            })
            .join('')}</ol>`;
        const others = targets.filter((t) => t !== session.mine);
        const buttons = others
            .map(
                (t) =>
                    `<button type="button" class="primary small" data-act="refute" data-ws="${esc(t)}">Keep it in ${esc(titleOf(t))}</button>`,
            )
            .join('');
        return (
            intro +
            `<div class="refute"><span>These can't all be true:</span>${premises}` +
            (others.length
                ? `<div class="btn-row">${buttons}</div>`
                : `<p class="note">Open another draft beside this one to keep it there.</p>`) +
            `</div>`
        );
    }
    return { renderSide, alsoPops };
}
export type TheoremsPopup = ReturnType<typeof createTheoremsPopup>;
