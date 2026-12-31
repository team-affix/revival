// The search's results, under its box. What there is to find is the session's (src/session/search.ts).
import type { Theorem } from '../model/source';
import { createSearch } from '../session/search';
import { pkgOf } from '../session/session';
import { $, esc } from '../ui/html';
import { reading } from '../ui/words';
import type { App } from './page';
import type { StartDraft } from './start';

/**
 * `writing`: whether a theorem is being written, when only what its proof can use is searched. `inFolder`: the drafts in
 * the drafts folder.
 */
export function createResults({ session, parts }: App, writing: () => boolean, inFolder: () => StartDraft[]) {
    const { holderOf, isLocal, titleOf } = session;
    const { dot, pkgName, unread } = parts;
    const { find } = createSearch(session);

    // The result the arrow keys are at. The keyboard stays in the search box, so typing goes on refining it.
    let at = -1;
    const found = () => Array.from($('results').querySelectorAll('button'));
    function moveTo(i: number) {
        const all = found();
        at = all.length ? (i + all.length) % all.length : -1;
        all.forEach((b, j) => {
            b.id = `r-${j}`;
            b.classList.toggle('at', j === at);
        });
        if (at < 0) $('q').removeAttribute('aria-activedescendant');
        else {
            $('q').setAttribute('aria-activedescendant', `r-${at}`);
            all[at]!.scrollIntoView({ block: 'nearest' });
        }
    }
    /** A key pressed in the search box: up and down go through the results, Enter goes to one. Whether it was used. */
    function key(e: KeyboardEvent): boolean {
        if ($('results').hidden) return false;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            moveTo(e.key === 'ArrowDown' ? at + 1 : Math.max(at, 0) - 1);
            return true;
        }
        if (e.key !== 'Enter') return false;
        found()[Math.max(at, 0)]?.click();
        return true;
    }

    function search(input: string) {
        const q = input.trim();
        const box = $('results');
        if (!q) {
            box.hidden = true;
            return;
        }
        const { all, groups } = find(q, writing());
        const lower = q.toLowerCase();
        const most = 12;
        const from = (d: Theorem) => (pkgOf(d) === session.mine ? '' : ` · ${titleOf(pkgOf(d))}`);
        const pkgs = writing()
            ? []
            : [...session.open.filter(isLocal), ...session.packages.map((p) => p.cid)].filter((n) =>
                  isLocal(n)
                      ? n.toLowerCase().includes(lower)
                      : lower.length > 3 && n.includes(lower.replace(/^…/, '')),
              );
        // Drafts that aren't open, by name: closed ones, and those in the drafts folder.
        const paths = new Set([...session.locals.values()].map((f) => f.path));
        const drafts = writing()
            ? []
            : [
                  ...[...session.locals.values()]
                      .filter((f) => !session.open.includes(f.name))
                      .map((f) => ({ ...f, act: `data-act="open-pkg" data-pkg="${esc(f.name)}"` })),
                  ...inFolder()
                      .filter((d) => !paths.has(d.path))
                      .map((d) => ({ ...d, act: `data-act="open-draft" data-path="${esc(d.path)}"` })),
              ].filter((d) => d.name.toLowerCase().includes(lower));
        const partly = writing() ? [] : session.packages.map((p) => p.cid).filter((p) => !holderOf(p) && unread(p));
        const heading = (h: string, n: number) =>
            `<h4>${esc(h)}${n > most ? ` <span>the first ${most} of ${n}</span>` : ''}</h4>`;
        // What wasn't searched, and why: the node's packages, when it hasn't said what it keeps.
        const n = session.node;
        const unlisted = !!n && 'unlisted' in n && !!n.unlisted;
        const unasked = !n
            ? `<p>Still looking in your IPFS node…</p>`
            : unlisted
              ? `<p>Your IPFS node doesn't let Revival list what it keeps, so those packages aren't searched.</p>`
              : n.error
                ? `<p>${n.api ? `No IPFS node answers at <code>${esc(n.api)}</code>` : "Your IPFS node can't be asked"}, so the packages it keeps aren't searched.</p>`
                : '';
        box.innerHTML =
            groups
                .map(
                    ([h, ds]) =>
                        heading(h, ds.length) +
                        ds
                            .slice(0, most)
                            .map(
                                (d) =>
                                    `<button type="button" data-pkg="${esc(pkgOf(d))}" data-key="${esc(d.key)}">${dot(pkgOf(d))}<span>${reading(d.view || d.prop)}<small>${esc(d.key + from(d))}</small></span></button>`,
                            )
                            .join(''),
                )
                .join('') +
            (drafts.length
                ? heading('Drafts', drafts.length) +
                  drafts
                      .slice(0, most)
                      .map(
                          (d) =>
                              `<button type="button" ${d.act}><span>${esc(d.name)}<small>${esc(d.path)}</small></span></button>`,
                      )
                      .join('')
                : '') +
            (pkgs.length
                ? heading('Packages', pkgs.length) +
                  pkgs
                      .slice(0, most)
                      .map(
                          (p) =>
                              `<button type="button" data-act="pkg-of" data-pkg="${esc(p)}">${dot(p)}${pkgName(p)}</button>`,
                      )
                      .join('')
                : '') +
            (groups.length || pkgs.length || drafts.length
                ? ''
                : all.length
                  ? `<p>Nothing matches, in ${all.length} theorem${all.length === 1 ? '' : 's'}. Try a name, a symbol such as <code>lies</code>, or a pattern such as <code>wrong X</code>.</p>`
                  : n && !n.error && !unlisted
                    ? `<p>There are no theorems to search yet: your IPFS node keeps no packages with any that check, and nothing is open.</p>`
                    : '') +
            (partly.length
                ? `<p>Not all of ${partly.map((p) => `<code>${esc(titleOf(p))}</code>`).join(', ')} is searched: something it depends on isn't here. Look at the package to get it.</p>`
                : '') +
            (writing() ? '' : unasked);
        box.hidden = false;
        at = -1; // none yet: Enter goes to the first
        $('q').removeAttribute('aria-activedescendant');
    }
    return { search, key };
}
export type Search = ReturnType<typeof createResults>;
