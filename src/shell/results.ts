// The search's results, under its box. What there is to find is the session's (src/session/search.ts).
import type { Theorem } from '../model/source';
import { createSearch } from '../session/search';
import { pkgOf } from '../session/session';
import { $, esc } from '../ui/html';
import { reading } from '../ui/words';
import type { App } from './page';

/** `writing`: whether a theorem is being written, when only what its proof can use is searched. */
export function createResults({ session, parts }: App, writing: () => boolean) {
    const { holderOf, isLocal, titleOf } = session;
    const { dot, pkgName, unread } = parts;
    const { find } = createSearch(session);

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
            (groups.length || pkgs.length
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
    }
    return { search };
}
export type Search = ReturnType<typeof createResults>;
