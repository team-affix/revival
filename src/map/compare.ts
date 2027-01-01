// The comparison panel: one module name, and every package that holds a module of that name, each told from one of
// them. comparePanel is plain data in, HTML out, as the module pop-up is (src/modules/popup.ts); createCompare gathers
// the data.
import { outline } from '../model/modules';
import { moduleOfPath } from '../model/source';
import type { PackageRef } from '../modules/popup';
import { compareModule, type Difference, type HolderFacts } from '../packages/groups';
import { namesNow } from '../packages/names';
import { type Badge, badgesOf, readLine } from '../packages/words';
import { pkgOf } from '../session/session';
import { esc } from '../ui/html';
import { reading } from '../ui/words';
import { type Key, type MapContext, modKey, parseKey, pkgKey, type Pop } from './types';

/** One package that holds the module. */
export interface Holder {
    pkg: PackageRef;
    /** Its module, on the map. */
    key: Key;
    /** Its short CID, when `pkg.title` is a nickname. */
    short?: string;
    draft?: boolean;
    badges?: Badge[];
    /** The names of its theorems. Left out while it can't be read, and then `unread` says why, as HTML. */
    theorems?: string[];
    unread?: string;
    /** How it differs from the first holder. Left out for the first itself, and when either can't be read. */
    differs?: Pick<Difference, 'adds' | 'lacks' | 'restates'> & {
        /** The names of packages it imports from and the first doesn't, and the other way round. */
        uses?: string[];
        spares?: string[];
    };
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

function differences({ adds, lacks, restates, uses = [], spares = [] }: NonNullable<Holder['differs']>): string {
    const lines = [
        adds.length ? `adds ${names(adds)}` : '',
        lacks.length ? `lacks ${names(lacks)}` : '',
        ...restates.map((r) => `says <code>${esc(r.name)}</code> differently:<br>${reading(r.prop)}`),
    ].filter(Boolean);
    const from = uses.length
        ? `imports from ${names(uses)}${spares.length ? `, not ${names(spares)}` : ''}`
        : spares.length
          ? `doesn't import from ${names(spares)}`
          : '';
    const same = lines.length ? '' : '<div class="note">The same theorems.</div>';
    if (from) lines.push(from);
    return same + (lines.length ? `<ul>${lines.map((l) => `<li>${l}</li>`).join('')}</ul>` : '');
}

function row(h: Holder, first: boolean): string {
    const tags = h.draft ? ['draft'] : (h.badges ?? []).map((b) => b.text);
    const n = h.theorems?.length ?? 0;
    return (
        `<li data-pkg="${esc(h.pkg.id)}"><div class="who"><button type="button" class="linkish" data-act="box-go" data-box="${esc(h.key)}"><i class="dot" style="--c:${esc(h.pkg.color)}"></i>${esc(h.pkg.title)}</button>` +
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

/** Says how each package's module of this name differs from the first one's. Its buttons: box-go, open-everywhere, close. */
export function comparePanel({ name, holders, used, open }: Comparison): string {
    const first = holders[0];
    const n = holders.length;
    const compared = holders.some((h) => h.theorems && h.differs);
    return (
        `<div class="side-head"><span class="badge mod">Module, in ${n} package${n === 1 ? '' : 's'}</span><span class="grow"></span>` +
        `<button type="button" class="x" data-act="close" aria-label="Close">×</button></div>` +
        `<h2><code class="modname">${esc(name)}</code></h2>` +
        (n > 1
            ? `<p class="note">They share a name, and may mean different things by it.${compared && first ? ` The others are compared with ${esc(first.pkg.title)}${used ? ', which your drafts use' : ''}.` : ''}</p>`
            : '') +
        `<ul class="vs">${holders.map((h, i) => row(h, !i)).join('')}</ul>` +
        (n > 1 && !open
            ? `<div class="btn-row"><button type="button" class="ghost" data-act="open-everywhere" data-module="${esc(name)}">Open ${n === 2 ? 'both' : `all ${n}`} on the map</button></div>`
            : '')
    );
}

export function createCompare({ app, state, data }: MapContext): Pop {
    const { session, packages } = app;

    /** A holder's theorems in the module, and the packages it imports from. */
    function factsOf(pkg: string, name: string): HolderFacts {
        const box = data
            .packages()
            .find((p) => p.pkg === pkg)
            ?.modules.find((m) => m.name === name);
        const from = [...new Set((box?.imports ?? []).map((k) => parseKey(k).pkg))].filter((p) => p !== pkg);
        const load = session.holderOf(pkg) ?? session.browseLoad(pkg);
        const theorems = load.decls.filter((d) => pkgOf(d) === pkg && d.module === name);
        // Fewer than are written in it: some can't be read, and it isn't for a comparison to guess what they say.
        const files = session.filesOf(pkg);
        const file = Object.keys(files).find((f) => moduleOfPath(f) === name);
        if (file && theorems.length < outline(files[file]!).theorems.length) return { id: pkg, from };
        return { id: pkg, from, theorems: theorems.map((d) => ({ name: d.name, prop: d.view || d.prop })) };
    }

    return {
        html(name) {
            const everywhere = data.modules().find((m) => m.name === name)?.holders ?? [];
            for (const h of everywhere) void packages.getMissing(h.pkg); // looking at it gets what it lacks
            const inUse = new Set(session.open.flatMap((r) => session.treeOf(r)));
            const first = [...new Set([session.mine, ...session.open, ...inUse])].filter(Boolean);
            const facts = everywhere.map((h) => factsOf(h.pkg, name));
            const called = namesNow(session);
            const titles = (ids: string[]) => ids.map((id) => called(id).name);
            const holders = compareModule(name, facts, first).map(({ id, theorems, differs }): Holder => {
                const { name: title, nickname, title: short } = called(id);
                const draft = session.isLocal(id);
                const users = session.open.filter((r) => r !== id && session.treeOf(r).includes(id));
                return {
                    pkg: { id, title, color: session.colorOf(id) },
                    key: modKey(id, name),
                    short: nickname && short,
                    draft,
                    badges: draft ? [] : badgesOf(packages.pinnedOf(id), users),
                    theorems: theorems?.map((t) => t.name),
                    unread: draft ? "Doesn't check." : readLine(packages.readState(id), id),
                    differs: differs && { ...differs, uses: titles(differs.uses), spares: titles(differs.spares) },
                };
            });
            const base = holders[0];
            return comparePanel({
                name,
                holders,
                used: base && !base.draft && inUse.has(base.pkg.id),
                open: holders.every((h) => state.open.has(pkgKey(h.pkg.id)) && state.open.has(h.key)),
            });
        },
    };
}
