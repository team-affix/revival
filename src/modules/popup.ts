// The module pop-up, for the Theorems and Modules pages alike: plain data in, HTML out. The page gathers the data,
// and answers the buttons: each says what it does in data-act, and what to in data-id, data-pkg or data-name.
import { esc } from '../ui/html';
import { reading } from '../ui/words';

/** A package, as the pop-up names it. */
export interface PackageRef {
    /** Its CID, or an open draft's name. */
    id: string;
    /** What it is shown as: its short CID, or the draft's name. */
    title: string;
    /** Its colour, as CSS. */
    color: string;
}

/** A module a page can show: `id` is whatever the page knows it by. */
export interface ModuleRef {
    id: string;
    name: string;
    pkg: PackageRef;
}

/** What an import names, looked for where Unilog looks: in the whole open tree, a package and all it depends on. */
export type ModuleImport =
    | { k: 'found'; module: ModuleRef }
    /** Several packages in the tree hold a module of that name, so Unilog can't tell which is meant. */
    | { k: 'ambiguous'; name: string; in: PackageRef[] }
    /** Only packages outside the tree hold it. */
    | { k: 'elsewhere'; name: string; in: PackageRef[] }
    /** No package Revival has holds it. */
    | { k: 'missing'; name: string };

/** Whether Unilog could read the module, and if not, why. */
export type ModuleReading =
    | { k: 'read'; axioms: number; inferences: number }
    /** Its package depends on packages (`needs`: their CIDs, short) that are being fetched. `cancel`: that can be stopped. */
    | { k: 'getting'; needs: string[]; cancel?: boolean }
    /** They aren't here. `why` is what came of fetching them; without it, that hasn't been tried, or was cancelled. */
    | { k: 'needs'; needs: string[]; why?: 'not-found' | 'no-node' }
    /** Nothing in the tree holds one of its imports, and no package is missing that might: `imports` says which. */
    | { k: 'lacks' }
    /** Several packages in the tree hold a module called `name`: this one, or one it imports. */
    | { k: 'ambiguous'; name: string; in: PackageRef[] }
    /** A module it imports, directly or not, couldn't be read. Nothing is wrong with this one. */
    | { k: 'blocked'; by: ModuleRef }
    /** Its file's path can't be a module's name. */
    | { k: 'misnamed'; message: string }
    /** It doesn't check. `file` is as the person knows it: a path in the package. */
    | { k: 'broken'; file?: string; line?: number; message: string };

export interface ModuleView extends ModuleRef {
    /** Its file's path in its package: Ethics/Kant.ul. */
    file: string;
    /** The comment at the top of its file, if that describes the module. */
    about?: string;
    reading: ModuleReading;
    imports: ModuleImport[];
    importedBy: ModuleRef[];
    /** Its theorems, to list under More. */
    theorems?: { key: string; name: string; prop: string; axiom: boolean }[];
    /** How many other packages hold a module of this name: one click compares them (src/map/compare.ts). */
    others?: number;
    /** On the map: whether its box is open. Left out on a page that has no boxes to open. */
    open?: boolean;
    /** Whether the page already shows this module's theorems and no others. */
    showing?: boolean;
    /** For a module of an open draft: it can be written in, and deleted. */
    draft?: {
        /** How far deleting it has gone: asked for once (`sure`), or why it failed. */
        deleting?: { k: 'sure' } | { k: 'failed'; why: string };
    };
    /** Whether More is open. */
    more?: boolean;
}

const dot = (p: PackageRef) => `<i class="dot" style="--c:${esc(p.color)}"></i>`;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "A", "A and B", "A, B and C". */
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

const chip = (m: ModuleRef) =>
    `<button type="button" class="chip" data-act="mod" data-id="${esc(m.id)}" title="In ${esc(m.pkg.title)}">${dot(m.pkg)}${esc(m.name)}</button>`;
const pkgLink = (p: PackageRef) =>
    `<button type="button" class="linkish" data-act="pkg-of" data-pkg="${esc(p.id)}">${dot(p)}${esc(p.title)}</button>`;

/** An import that Unilog can't follow: its name, and why. While what the package needs isn't here, that is why. */
function lost(i: Exclude<ModuleImport, { k: 'found' }>, m: ModuleView): string {
    const waiting = m.reading.k === 'getting' || m.reading.k === 'needs';
    const why =
        i.k === 'ambiguous'
            ? `is in ${i.in.length} packages, so Unilog can't tell which is meant: ${list(i.in.map(pkgLink))}.`
            : i.k === 'elsewhere'
              ? `is in ${list(i.in.map(pkgLink))}, which ${esc(m.pkg.title)} doesn't depend on.` +
                (m.draft
                    ? ` <button type="button" class="linkish" data-act="deps" data-ws="${esc(m.pkg.id)}">Change what it depends on</button>`
                    : '')
              : waiting
                ? "isn't here yet."
                : 'is in no package here.';
    const mark = { ambiguous: '?', elsewhere: '↗', missing: waiting ? '…' : '×' }[i.k];
    return `<li class="${i.k}${waiting && i.k === 'missing' ? ' waiting' : ''}"><i aria-hidden="true">${mark}</i><span><code>${esc(i.name)}</code> ${why}</span></li>`;
}

function imports(m: ModuleView): string {
    if (!m.imports.length) return 'nothing';
    const found = m.imports.filter((i) => i.k === 'found');
    const rest = m.imports.filter((i) => i.k !== 'found');
    return (
        (found.length ? `<div class="chips">${found.map((i) => chip(i.module)).join('')}</div>` : '') +
        (rest.length ? `<ul class="lost">${rest.map((i) => lost(i, m)).join('')}</ul>` : '')
    );
}

/** How many theorems it holds; or, when Unilog couldn't read it, why. Never a count of what couldn't be read. */
function readingLine(m: ModuleView): string {
    const r = m.reading;
    if (r.k === 'read') {
        if (!r.axioms && !r.inferences) return `<p class="mod-reading">No theorems yet.</p>`;
        const parts = [r.axioms && count(r.axioms, 'axiom'), r.inferences && count(r.inferences, 'inference')];
        return `<p class="mod-reading">${parts.filter(Boolean).join(' and ')}</p>`;
    }
    if (r.k === 'broken') {
        const where = `${esc(r.file ?? m.file)}${r.line ? `, line ${r.line}` : ''}`;
        return `<div class="mod-reading bad" role="status"><b>Doesn't check</b>: <code>${where}</code>.<pre>${esc(r.message)}</pre></div>`;
    }
    const cant = (why: string) => `<div class="mod-reading wait" role="status"><b>Can't be read</b>: ${why}</div>`;
    if (r.k === 'lacks') return cant('an import is missing.');
    // Which import, and why, is under Imports: only the module's own name needs saying here.
    if (r.k === 'ambiguous' && r.name !== m.name) return cant('an import is in more than one package.');
    if (r.k === 'ambiguous')
        return cant(
            `${r.in.length} packages hold a module named <code>${esc(r.name)}</code>: ${list(r.in.map(pkgLink))}.`,
        );
    if (r.k === 'blocked') return cant(`it depends on ${chip(r.by)}, which can't be read. Nothing is wrong here.`);
    if (r.k === 'misnamed')
        return `<div class="mod-reading bad" role="status"><b>Can't be a module</b><pre>${esc(r.message)}</pre></div>`;
    const some = r.needs.length > 2 ? r.needs.slice(0, 2) : r.needs;
    const more = r.needs.length - some.length;
    const needs = list([...some.map((n) => `<code>${esc(n)}</code>`), ...(more ? [`${more} more`] : [])]);
    const button = (act: string, text: string) =>
        ` <button type="button" class="linkish" data-act="${act}" data-pkg="${esc(m.pkg.id)}">${text}</button>`;
    if (r.k === 'getting')
        return `<div class="mod-reading wait" role="status">Getting what it needs: ${needs}…${r.cancel ? button('get-cancel', 'Cancel') : ''}</div>`;
    const why = r.why
        ? { 'not-found': `, which couldn't be found`, 'no-node': ', and no IPFS node answers' }[r.why]
        : '';
    return (
        `<div class="mod-reading wait" role="status"><b>Can't be read yet</b>: it needs ${needs}${why}.` +
        `${button('get', r.why ? 'Try again' : 'Get it')}</div>`
    );
}

/** Deleting it: refused while a module imports it, which would stop checking; else asked twice. */
function deleting(m: ModuleView): string {
    if (!m.draft) return '';
    const users = m.importedBy;
    if (users.length)
        return (
            `<div class="mod-delete"><button type="button" class="ghost danger" disabled>Delete module</button>` +
            `<p class="note">${esc(list(users.map((u) => u.name)))} still ${users.length === 1 ? 'imports' : 'import'} it. Take ${users.length === 1 ? 'that import' : 'those imports'} out first.</p></div>`
        );
    const { deleting } = m.draft;
    const sure = deleting?.k === 'sure';
    const n = m.reading.k === 'read' ? m.reading.axioms + m.reading.inferences : null;
    const holds = n === null ? ' and everything in it' : n ? ` and its ${count(n, 'theorem')}` : '';
    return (
        `<div class="mod-delete"><button type="button" class="ghost danger" data-act="mod-delete" data-id="${esc(m.id)}"${sure ? ' data-sure="yes"' : ''}>${sure ? 'Click again to delete' : 'Delete module'}</button>` +
        (sure ? `<p class="note">Deletes <code>${esc(m.file)}</code>${holds} from the folder.</p>` : '') +
        (deleting?.k === 'failed' ? `<p class="note bad" role="status">${esc(deleting.why)}</p>` : '') +
        `</div>`
    );
}

/** One module: whether it could be read, what it imports and what imports it, then the rest behind More. */
export function modulePopup(m: ModuleView): string {
    const theorems = m.theorems ?? [];
    const empty = m.reading.k === 'read' && !m.reading.axioms && !m.reading.inferences;
    const actions =
        (m.open !== undefined
            ? empty || m.reading.k !== 'read'
                ? ''
                : `<button type="button" class="${m.open ? 'ghost' : 'primary'}" data-act="box-toggle" data-box="m:${esc(m.id)}">${m.open ? 'Close it' : 'Open it'}</button>`
            : m.reading.k === 'read' && !m.showing && !empty
              ? `<button type="button" class="primary" data-act="mod-theorems" data-id="${esc(m.id)}">Show its theorems</button>`
              : '') +
        (m.draft && m.reading.k !== 'misnamed'
            ? `<button type="button" class="${empty ? 'primary' : 'ghost'}" data-act="new-in" data-pkg="${esc(m.pkg.id)}" data-name="${esc(m.name)}">+ New theorem here</button>`
            : '');
    return (
        `<div class="side-head"><span class="badge mod">Module</span><span class="grow"></span>` +
        `<button type="button" class="x" data-act="mod-close" aria-label="Close">×</button></div>` +
        `<h2><code class="modname">${esc(m.name)}</code></h2>` +
        (m.about ? `<p class="desc">${esc(m.about)}</p>` : '') +
        readingLine(m) +
        (actions ? `<div class="btn-row">${actions}</div>` : '') +
        (m.others
            ? `<p class="note"><button type="button" class="linkish" data-act="everywhere" data-module="${esc(m.name)}">${m.others === 1 ? 'Another package holds' : `${m.others} other packages hold`} a module of this name</button></p>`
            : '') +
        `<dl class="facts mod-links"><dt>Package</dt><dd>${pkgLink(m.pkg)}</dd>` +
        `<dt>Imports</dt><dd>${imports(m)}</dd>` +
        `<dt>Imported by</dt><dd>${m.importedBy.length ? `<div class="chips">${m.importedBy.map(chip).join('')}</div>` : 'nothing'}</dd></dl>` +
        `<details class="more" data-more="module"${m.more ? ' open' : ''}><summary>More</summary>` +
        `<dl class="facts"><dt>File</dt><dd><code>${esc(m.file)}</code></dd></dl>` +
        (theorems.length
            ? `<h3>${count(theorems.length, 'theorem')}</h3><ul class="links">${theorems
                  .map(
                      (t) =>
                          `<li><button type="button" data-pkg="${esc(m.pkg.id)}" data-key="${esc(t.key)}">${dot(m.pkg)}<span>${reading(t.prop)}<small>${esc(t.name)}${t.axiom ? '' : ' · ∴'}</small></span></button></li>`,
                  )
                  .join('')}</ul>`
            : '') +
        deleting(m) +
        `</details>`
    );
}
