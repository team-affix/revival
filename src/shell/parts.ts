// Small pieces of the window drawn the same way everywhere: a package's colour and name, More, a line about the
// IPFS node, and why some of a package isn't shown.
import { CID_END, shortCid } from '../model/packages';
import type { PackagesData } from '../packages/data';
import { readLine } from '../packages/words';
import { clean, type Session } from '../session/session';
import { $, esc } from '../ui/html';
import type * as Unilog from '../unilog';

/** A whole CID, with the end that its short form shows standing out. */
export const wholeCid = (cid: string) =>
    `<code class="cid">${esc(cid.slice(0, -CID_END))}<b>${esc(cid.slice(-CID_END))}</b></code>`;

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
    const { cidOf, colorOf, holds, isLocal, known, relFile, titleOf } = session;

    const dot = (n: string) => `<i class="dot" style="--c:${colorOf(n)}"></i>`;
    /** A package in a list: its short CID, and the modules it holds under it. */
    const pkgName = (n: string) =>
        `<em class="pk"><code>${esc(titleOf(n))}</code><small>${esc(holds(n, 2)) || 'no modules'}</small></em>`;
    /** A package to click, in a side panel: its short CID (or folder name), and the modules it holds. */
    const pkgChip = (n: string) =>
        !known(n)
            ? `<button type="button" class="chip missing" data-act="pkg-of" data-pkg="${esc(n)}" title="${esc(n)}">${esc(shortCid(n))} ${data.stateOf(n).k === 'fetching' ? 'Fetching' : 'Unavailable'}</button>`
            : `<button type="button" class="chip" data-act="pkg-of" data-pkg="${esc(n)}" title="${esc(isLocal(n) ? n : cidOf(n))}: ${esc(holds(n, 99))}">${dot(n)}${esc(titleOf(n))}</button>`;
    /** Why some of a published package isn't shown, if so. */
    const unread = (n: string): string => readLine(data.readState(n), n);
    /** The IPFS node, in a line: shown only when it doesn't answer, since then packing and rebasing can't work. */
    function nodeLine(): string {
        const n = session.node;
        if (!n) return `<p class="note node-line" data-state="asking" hidden></p>`;
        if (n.error)
            return `<p class="note node-line bad" data-state="bad">No IPFS node answers, so drafts can't be packed. Start one (<code>ipfs daemon</code>). <button type="button" class="linkish" data-act="node">Ask again</button></p>`;
        return `<p class="note node-line" data-state="ok" data-packages="${n.packages.length}" hidden></p>`;
    }

    let wrong: Unilog.Problem | undefined; // the first problem of the set being worked in
    function banner(p: Unilog.Problem | undefined) {
        wrong = p;
        drawBanner();
    }
    /**
     * The banner: the set being worked in doesn't check, and why, or some of it can't be read, as what it depends on
     * is unavailable. Hidden otherwise, and while that is being fetched, which the tree and the map say.
     */
    function drawBanner() {
        const p = wrong;
        if (!p) {
            const lacks = session.mine && session.cutShort(session.mine) && data.lackingState(session.mine);
            const unavailable = !!lacks && lacks.k === 'missing';
            if (unavailable)
                $('banner').innerHTML =
                    `<b>Some of ${esc(titleOf(session.mine))} can't be read.</b> ${readLine({ ...lacks, partly: false }, session.mine)}`;
            return void ($('banner').hidden = !unavailable);
        }
        const where = p.file ? `${relFile(p.file)}${p.line ? `, line ${p.line}` : ''}` : '';
        $('banner').innerHTML =
            `<b>${esc(where)} doesn't check.</b> Revival shows it as it was when it last did, if it has seen that, and won't write to it until it checks.\n${esc(clean(p.message))}`;
        $('banner').hidden = false;
    }
    return { dot, pkgName, pkgChip, unread, nodeLine, banner, drawBanner };
}
export type Parts = ReturnType<typeof createParts>;
