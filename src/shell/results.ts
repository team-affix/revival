// The search's results, under its box. What there is to find is the session's (src/session/search.ts).
import type { ModuleEverywhere } from '../map/types';
import { shortCid } from '../model/packages';
import type { Theorem } from '../model/source';
import { createSearch, type Found } from '../session/search';
import { namesNow } from '../packages/names';
import { pkgOf } from '../session/session';
import { $, esc, field } from '../ui/html';
import { reading } from '../ui/words';
import type { Acts, App } from './page';
import type { StartDraft } from './start';

/** A whole CID, as one is pasted. */
const CID = /^(b[a-z2-7]{50,}|Qm[1-9A-HJ-NP-Za-km-z]{44})$/;

/**
 * `writing`: whether a theorem is being written, when only what its proof can use is searched. `inFolder`: the drafts in
 * the drafts folder. `modules`: every module name there is, on the one page.
 */
export function createResults(
    { session, nav, parts, packages }: App,
    writing: () => boolean,
    inFolder: () => StartDraft[],
    modules?: () => ModuleEverywhere[],
) {
    const { isLocal, known, titleOf } = session;
    const { dot, pkgName } = parts;
    const { start, warm } = createSearch(session);

    let current = false; // whether what is shown is what the search box says now, not what it said before
    let entered = false; // Enter was pressed before there was anything to go to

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
        if (e.key === 'Enter' && !current && field('q').value.trim()) return (entered = true);
        if ($('results').hidden) return false;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            moveTo(e.key === 'ArrowDown' ? at + 1 : Math.max(at, 0) - 1);
            return true;
        }
        if (e.key !== 'Enter') return false;
        const to = found()[Math.max(at, 0)];
        entered = !to;
        to?.click();
        return true;
    }

    function search(input: string) {
        const q = input.trim();
        current = entered = false;
        at = -1; // none yet: Enter goes to the first
        $('q').removeAttribute('aria-activedescendant');
        if (!q) {
            $('results').hidden = true;
            return;
        }
        // It may take a while, and shows what it has now and then. Put away meanwhile, it stays so.
        let over = false;
        start(q, writing(), (f) => {
            if (field('q').value.trim() !== q || (current && $('results').hidden)) over = true;
            if (over) return;
            draw(q, f);
        });
    }

    function draw(q: string, { all, groups, unread, done }: Found) {
        const box = $('results');
        const lower = q.toLowerCase();
        const most = 12;
        const called = namesNow(session);
        /** A package, by its nickname if it has one, with its CID beside it. */
        const nick = (p: string) => {
            const { nickname, title } = called(p);
            return nickname
                ? `<em class="pk"><b>${esc(nickname)}</b><small>${esc(title)} · ${esc(session.holds(p, 2))}</small></em>`
                : pkgName(p);
        };
        const from = (d: Theorem) => (pkgOf(d) === session.mine ? '' : ` · ${called(pkgOf(d)).name}`);
        const pkgs = writing()
            ? []
            : [...session.open.filter(isLocal), ...session.packages.map((p) => p.cid)].filter((n) =>
                  isLocal(n)
                      ? n.toLowerCase().includes(lower)
                      : !!called(n).nickname?.toLowerCase().includes(lower) ||
                        (lower.length > 3 && n.includes(lower.replace(/^…/, ''))),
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
        // A package's CID that Revival doesn't have: to get, and look at.
        const cid = !writing() && CID.test(q) && !known(q) ? q : '';
        const mods = writing() ? [] : (modules?.() ?? []).filter((m) => m.name.toLowerCase().includes(lower));
        const names = (us: Found['unread']) => us.map((u) => `<code>${esc(titleOf(u.pkg))}</code>`).join(', ');
        const lacking = unread.filter((u) => u.missing.length);
        const broken = unread.filter((u) => !u.missing.length);
        const was = at < 0 ? '' : JSON.stringify(found()[at]?.dataset);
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
                              `<button type="button" data-act="pkg-of" data-pkg="${esc(p)}">${dot(p)}${nick(p)}</button>`,
                      )
                      .join('')
                : '') +
            (mods.length
                ? heading('Modules', mods.length) +
                  mods
                      .slice(0, most)
                      .map(({ name, holders: [one, ...more] }) =>
                          more.length
                              ? `<button type="button" data-act="everywhere" data-module="${esc(name)}"><span>${esc(name)}<small>in ${more.length + 1} packages</small></span></button>`
                              : `<button type="button" data-act="box-go" data-box="${esc(one!.key)}">${dot(one!.pkg)}<span>${esc(name)}<small>${esc(one!.nickname ?? one!.title)}</small></span></button>`,
                      )
                      .join('')
                : '') +
            (cid
                ? heading('A package', 1) +
                  `<button type="button" data-act="get-cid" data-pkg="${esc(cid)}"><span>Get <code>${esc(shortCid(cid))}</code><small>Looks for it through your IPFS node</small></span></button>`
                : '') +
            (groups.length || mods.length || pkgs.length || drafts.length || cid
                ? ''
                : !done
                  ? '<p>Searching…</p>'
                  : all.length
                    ? `<p>Nothing matches, in ${all.length} theorem${all.length === 1 ? '' : 's'}. Try a name, a symbol such as <code>lies</code>, or a pattern such as <code>wrong X</code>.</p>`
                    : n && !n.error && !unlisted
                      ? `<p>There are no theorems to search yet: your IPFS node keeps no packages with any that check, and nothing is open.</p>`
                      : '') +
            (lacking.length
                ? `<p>Not all of ${names(lacking)} is searched: something it depends on isn't here. Look at the package to get it.</p>`
                : '') +
            (broken.length ? `<p>Not all of ${names(broken)} is searched: some of it doesn't check.</p>` : '') +
            (writing() ? '' : unasked);
        box.hidden = false;
        current = true;
        // More was found: the arrow keys are still at the same result.
        const same = was ? found().findIndex((b) => JSON.stringify(b.dataset) === was) : -1;
        at = -1;
        if (same >= 0) moveTo(same);
        if (entered) found()[0]?.click();
    }

    /** Gets a package by its CID, then goes to its theorems, unless this was put away meanwhile. */
    async function getCid(cid: string) {
        const box = $('results');
        const say = (html: string) => {
            box.innerHTML = html;
            box.hidden = false;
        };
        const name = `<code>${esc(shortCid(cid))}</code>`;
        const stop = `<button type="button" data-act="stop-cid" data-pkg="${esc(cid)}">Cancel</button>`;
        say(`<p id="r-getting">Getting ${name}…</p>${stop}`);
        const waiting = () => !box.hidden && !!document.getElementById('r-getting');
        try {
            await packages.openCid(cid);
        } catch (e) {
            if (waiting()) say(`<p class="bad">Couldn't get ${name}: ${esc((e as Error).message)}</p>`);
            return;
        }
        if (!waiting()) return;
        box.hidden = true;
        nav.go({ view: 'theorems', pkg: cid });
    }
    const acts: Acts = {
        'get-cid': (el) => void getCid(el.dataset.pkg ?? ''),
        'stop-cid': (el) => packages.cancel(el.dataset.pkg ?? ''),
    };
    return { search, key, warm, acts };
}
export type Search = ReturnType<typeof createResults>;
