// The comparison panel: one module name, and every package that holds a module of that name, each told from one of
// them. Plain data in, HTML out, as the module pop-up is (src/modules/popup.ts).
import type { PackageRef } from '../modules/popup';
import type { Difference } from '../packages/groups';
import type { Badge } from '../packages/words';
import { esc } from '../ui/html';
import { reading } from '../ui/words';

/** One package that holds the module. */
export interface Holder {
    pkg: PackageRef;
    /** What the map knows its module by. */
    id: string;
    /** Its short CID, when `pkg.title` is a nickname. */
    short?: string;
    draft?: boolean;
    badges?: Badge[];
    /** The names of its theorems. Left out while it can't be read, and then `unread` says why, as HTML. */
    theorems?: string[];
    unread?: string;
    /** How it differs from the first holder. Left out for the first itself, and when either can't be read. */
    differs?: Pick<Difference, 'adds' | 'lacks' | 'restates'>;
}

export interface Comparison {
    /** The module's name. */
    name: string;
    /** Every holder. The first is the one that the others are compared with. */
    holders: Holder[];
    /** Whether an open draft uses the first one. */
    used?: boolean;
    /** Whether the map shows every one of them open. */
    open?: boolean;
}

/** How many names are listed before the rest wait behind a count. */
const MOST = 8;
const codes = (names: string[]) => names.map((n) => `<code>${esc(n)}</code>`).join(', ');
const names = (all: string[]) =>
    all.length <= MOST + 1
        ? codes(all)
        : `${codes(all.slice(0, MOST))}<details class="rest"><summary>and ${all.length - MOST} more</summary>${codes(all.slice(MOST))}</details>`;

function differences({ adds, lacks, restates }: NonNullable<Holder['differs']>): string {
    const lines = [
        adds.length ? `adds ${names(adds)}` : '',
        lacks.length ? `lacks ${names(lacks)}` : '',
        ...restates.map((r) => `says <code>${esc(r.name)}</code> differently:<br>${reading(r.prop)}`),
    ].filter(Boolean);
    return lines.length
        ? `<ul>${lines.map((l) => `<li>${l}</li>`).join('')}</ul>`
        : '<div class="note">The same theorems.</div>';
}

function row(h: Holder, first: boolean): string {
    const tags = h.draft ? ['draft'] : (h.badges ?? []).map((b) => b.text);
    const n = h.theorems?.length ?? 0;
    return (
        `<li data-pkg="${esc(h.pkg.id)}"><div class="who"><button type="button" class="linkish" data-act="mod" data-id="${esc(h.id)}"><i class="dot" style="--c:${esc(h.pkg.color)}"></i>${esc(h.pkg.title)}</button>` +
        (h.short ? `<code class="cid">${esc(h.short)}</code>` : '') +
        (tags.length ? `<span class="note">${esc(tags.join(' · '))}</span>` : '') +
        `</div>` +
        (!h.theorems
            ? `<div class="note" role="status">${h.unread || "Can't be read yet."}</div>`
            : first || !h.differs
              ? `<div class="note">${n ? `${n} theorem${n === 1 ? '' : 's'}: ${names(h.theorems)}` : 'No theorems yet.'}</div>`
              : differences(h.differs)) +
        `</li>`
    );
}

/** Says how each package's module of this name differs from the first one's. Its buttons: mod, open-same, mod-close. */
export function comparePanel({ name, holders, used, open }: Comparison): string {
    const first = holders[0];
    const n = holders.length;
    const compared = holders.some((h) => h.theorems && h.differs);
    return (
        `<div class="side-head"><span class="badge mod">Module, in ${n} package${n === 1 ? '' : 's'}</span><span class="grow"></span>` +
        `<button type="button" class="x" data-act="mod-close" aria-label="Close">×</button></div>` +
        `<h2><code class="modname">${esc(name)}</code></h2>` +
        (n > 1
            ? `<p class="note">They share a name, and may mean different things by it.${compared && first ? ` The others are compared with ${esc(first.pkg.title)}${used ? ', which your drafts use' : ''}.` : ''}</p>`
            : '') +
        `<ul class="vs">${holders.map((h, i) => row(h, !i)).join('')}</ul>` +
        (n > 1 && !open
            ? `<div class="btn-row"><button type="button" class="ghost" data-act="open-same" data-name="${esc(name)}">Open ${n === 2 ? 'both' : `all ${n}`} on the map</button></div>`
            : '')
    );
}
