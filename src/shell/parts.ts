// Small pieces of the window that every page draws the same way: a package's colour and name, More, a line about the
// IPFS node, and why some of a package can't be read.
import { CID_END, shortCid } from '../model/packages';
import type { PackagesData } from '../packages/data';
import { clean, pkgOf, type Session } from '../session/session';
import { $, esc } from '../ui/html';
import type * as Unilog from '../unilog';

/** A whole CID, with the end that its short form shows standing out. */
export const wholeCid = (cid: string) =>
    `<code class="cid">${esc(cid.slice(0, -CID_END))}<b>${esc(cid.slice(-CID_END))}</b></code>`;

/** A package's box in a graph, round its modules. */
export const pkgRegion = (pkg: string) => `#pkg:${pkg}`;

export const formStatus = (id: string, cls: string, text: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = `status ${cls}`;
    el.textContent = text;
};

// What a click shows first is short. The rest waits behind More, which stays open, for each kind of thing, once
// it has been opened.
export const moreOpen = new Set<string>();

export const more = (kind: string, html: string) =>
    html
        ? `<details class="more" data-more="${kind}"${moreOpen.has(kind) ? ' open' : ''}><summary>More</summary>${html}</details>`
        : '';

export function createParts(session: Session, data: PackagesData) {
    const { browseLoad, cidOf, colorOf, holds, isLocal, known, modulesOf, relFile, titleOf } = session;

    const dot = (n: string) => `<i class="dot" style="--c:${colorOf(n)}"></i>`;
    /** A package in a list: its short CID, and the modules it holds under it. */
    const pkgName = (n: string) =>
        `<em class="pk"><code>${esc(titleOf(n))}</code><small>${esc(holds(n, 2)) || 'no modules'}</small></em>`;
    /** A package to click, in a side panel: its short CID (or folder name), and the modules it holds. */
    const pkgChip = (n: string) =>
        !known(n)
            ? `<span class="chip missing" title="${esc(n)}: not on this computer, so modules that import from it can't be read">${esc(shortCid(n))} (missing)</span>`
            : `<button type="button" class="chip" data-act="pkg-of" data-pkg="${esc(n)}" title="${esc(isLocal(n) ? n : cidOf(n))}: ${esc(holds(n, 99))}">${dot(n)}${esc(titleOf(n))}</button>`;
    /** Why some of a published package isn't shown, if so: what it depends on is missing, or it doesn't check. */
    function unread(n: string): string {
        const L = browseLoad(n);
        if (!L.problems.length) return '';
        const read = new Set(L.decls.filter((d) => pkgOf(d) === n).map((d) => d.module));
        const not = modulesOf(n).filter((m) => !read.has(m));
        if (!not.length) return '';
        const lacks = data.lacking(n);
        const tags = lacks.map((d) => `<code title="${esc(d)}">${esc(shortCid(d))}</code>`).join(', ');
        if (data.getting.has(n)) return `Getting what it depends on (${tags})…`;
        const what = `Revival can't read ${not.map((m) => `<b>${esc(m)}</b>`).join(', ')}: `;
        if (!lacks.length) return `${what}${esc(clean(L.problems[0]!.message))}`;
        return (
            `${what}what it depends on (${tags}) isn't on this computer` +
            (data.notFound.has(n)
                ? `, and couldn't be fetched: ${esc(data.notFound.get(n)!)}. <button type="button" class="linkish" data-act="get" data-pkg="${esc(n)}">Try again</button>`
                : '.')
        );
    }
    /** The IPFS node, in a line: shown only when it doesn't answer, since then packing and rebasing can't work. */
    function nodeLine(): string {
        const n = session.node;
        if (!n) return `<p class="note node-line" data-state="asking" hidden></p>`;
        if (n.error)
            return `<p class="note node-line bad" data-state="bad">No IPFS node answers, so drafts can't be packed. Start one (<code>ipfs daemon</code>). <button type="button" class="linkish" data-act="node">Ask again</button></p>`;
        return `<p class="note node-line" data-state="ok" data-packages="${n.packages.length}" hidden></p>`;
    }

    /** The banner: the set being worked in doesn't check, and why. Hidden when it does. */
    function banner(p: Unilog.Problem | undefined) {
        if (!p) return void ($('banner').hidden = true);
        const where = p.file ? `${relFile(p.file)}${p.line ? `, line ${p.line}` : ''}` : '';
        $('banner').innerHTML =
            `<b>${esc(where)} doesn't check.</b> Revival shows it as it was when it last did, if it has seen that, and won't write to it until it checks.\n${esc(clean(p.message))}`;
        $('banner').hidden = false;
    }
    return { dot, pkgName, pkgChip, unread, nodeLine, banner };
}
export type Parts = ReturnType<typeof createParts>;
