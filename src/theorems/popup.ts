// A theorem's pop-up, and one each for the others picked with it.
import { refutation } from '../model/refutation';
import { type Theorem } from '../model/source';
import { pkgOf, type Load } from '../session/session';
import type { App } from '../shell/page';
import { more } from '../shell/parts';
import { $, esc } from '../ui/html';
import { reading, statement, steps } from '../ui/words';
import type { TheoremsData } from './data';

export function createTheoremsPopup({ session, state, parts }: App, data: TheoremsData) {
    const { colorOf, editable, isLocal, relFile, tagOf, titleOf } = session;
    const { chosen, currentLoad, usedByAll } = data;
    const { dot } = parts;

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

    function dropAlso() {
        for (const el of alsoPops.values()) el.remove();
        alsoPops.clear();
    }

    function renderSide(): void {
        if (state.form) return dropAlso(); // the form stays as it is while it is open
        $('side').scrollTop = 0;
        if (!state.sel) {
            dropAlso();
            return void ($('side').innerHTML = '');
        }
        const L = currentLoad();
        const keys = chosen();
        renderAlso(keys.length > 1 ? keys.slice(0, -1) : [], L);
        const d = L.byKey.get(state.sel);
        $('side').innerHTML = d ? theoremPop(d, L, keys.length > 1) : '';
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
        const targets = session.writable();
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
                          `<button type="button" class="ghost" data-act="copy-in" data-ws="${esc(t)}">Copy to draft ${esc(titleOf(t))}</button>`,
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
            `<p class="note where"><button type="button" class="chip" data-act="mod" data-id="${esc(`${pkg}::${d.module}`)}">${esc(d.module)}</button> in ${parts.pkgChip(pkg)}</p>` +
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

    /** On a contradiction: what importing it as proof by contradiction to each of the other drafts would say. */
    function refuteSection(d: Theorem, S: Load, rests: string[], targets: string[]) {
        const R = refutation(d, S.byKey);
        const intro =
            `<p class="note contra-note">This proves <b>false</b>, so the ${rests.length} axiom${rests.length === 1 ? '' : 's'} it rests on can't all be true together. ` +
            `Import it as proof by contradiction to any draft, as one theorem: <i>if all of these, then false</i>. It is true by logic alone, so the draft believes none of them, and depends on nothing more.</p>`;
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
                    `<button type="button" class="primary small" data-act="refute" data-ws="${esc(t)}">Import as proof by contradiction to ${esc(titleOf(t))}</button>`,
            )
            .join('');
        return (
            intro +
            `<div class="refute"><span>These can't all be true:</span>${premises}` +
            (others.length
                ? `<div class="btn-row">${buttons}</div>`
                : `<p class="note">Open another draft beside this one to import this as proof by contradiction to it.</p>`) +
            `</div>`
        );
    }
    return { renderSide, alsoPops };
}
export type TheoremsPopup = ReturnType<typeof createTheoremsPopup>;
