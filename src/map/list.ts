// The left column of the map: the open drafts, every module by its name with the packages that hold one, and every
// package. Filtering, folding and the keys are its own; what a row opens is not: each calls for one of the map's actions.
import { shortCid } from '../model/packages';
import { namesNow } from '../packages/names';
import { badgesOf } from '../packages/words';
import { clean } from '../session/session';
import { $, esc } from '../ui/html';
import { type MapContext, modKey, type ModuleEverywhere, parseKey, type Part, pkgKey } from './types';

/** A draft or a package, as the list shows it. */
export interface ListBox {
    /** A draft's name, or a package's CID. */
    id: string;
    /** A draft's name, or the short CID. */
    title: string;
    nickname?: string;
    /** As CSS has it. */
    color: string;
    modules: string[];
    draft?: boolean;
    /** How many theorems it holds, once they are counted. */
    count?: number;
    /** Whether it is pinned in the node, and the open drafts that use it: a package's only. */
    pinned?: boolean;
    usedBy?: string[];
    /** It doesn't check, or can't be read: why, in a few words. */
    trouble?: string;
}

/** A module by its name: what holds one, and how many theorems it has in the open draft that alone holds it. */
export type ListModule = Pick<ModuleEverywhere, 'name'> & { holders: string[]; count?: number };

/** What is chosen: its row is marked. */
export type Chosen = { k: 'box'; id: string } | { k: 'module'; name: string; id?: string };

export interface MapList {
    /** Open drafts and packages, in the order to show them. */
    boxes: ListBox[];
    /** Every module name, in the order to show them. */
    modules: ListModule[];
    /** The draft being worked in. */
    current?: string;
    chosen?: Chosen;
    /** The modules whose packages are shown under them. */
    open: ReadonlySet<string>;
    /** Whether the list of every package is unfolded. */
    allOpen: boolean;
    /** Whether a module can be added to the current draft. */
    canAdd: boolean;
    /** The packages in the node that couldn't be read, and why. */
    unread?: { cid: string; error: string }[];
    /** Why the drafts folder couldn't be read, so that the drafts in it aren't here. */
    noDrafts?: string;
}

/** Whether every word typed is in one of the texts. */
const has = (words: string[], ...texts: (string | undefined)[]) => {
    const all = texts.join('\n').toLowerCase();
    return words.every((w) => all.includes(w));
};
const dot = (color: string) => `<i class="dot" style="--c:${color}"></i>`;
/** A short CID, in the one font that never draws two of its characters as something else. */
const cidHtml = (b: ListBox) => `<code class="pkg-cid">${esc(b.title)}</code>`;
/** What a box is called: a nickname, a draft's name, or a CID, which keeps its own font. */
const nameHtml = (b: ListBox) => (b.nickname || b.draft ? esc(b.nickname ?? b.title) : cidHtml(b));
const troubleHtml = (b: ListBox) =>
    b.trouble
        ? `<span class="ml-bad" role="img" aria-label="${esc(b.trouble)}" title="${esc(b.trouble)}">!</span>`
        : '';

interface Row {
    act: string;
    data: Record<string, string>;
    on: boolean;
    html: string;
    tip?: string;
    cls?: string;
    /** What stands beside or under the button. */
    after?: string;
}
function rowHtml(o: Row): string {
    const data = Object.entries(o.data).map(([k, v]) => ` data-${k}="${esc(v)}"`);
    return (
        `<li class="ml-row${o.on ? ' on' : ''}${o.cls ? ` ${o.cls}` : ''}">` +
        `<button type="button" class="ml-go" data-act="${o.act}"${data.join('')}${o.on ? ' aria-current="true"' : ''}${o.tip ? ` title="${esc(o.tip)}"` : ''}>${o.html}</button>` +
        `${o.after ?? ''}</li>`
    );
}

/** The rows, without the filter above them: those that match what is typed in it. */
export function rowsHtml(v: MapList, typed = ''): string {
    const words = typed.toLowerCase().replaceAll('…', ' ').split(/\s+/).filter(Boolean);
    const isBox = (id: string) => v.chosen?.k === 'box' && v.chosen.id === id;

    const drafts = v.boxes
        .filter((b) => b.draft && has(words, b.title))
        .map((b) =>
            rowHtml({
                act: 'box-go',
                data: { box: pkgKey(b.id) },
                on: isBox(b.id),
                cls: b.id === v.current ? 'cur' : '',
                html: `${dot(b.color)}<span class="ml-name">${esc(b.title)}</span>${troubleHtml(b)}${b.count === undefined ? '' : `<small class="ml-count">${b.count}</small>`}`,
            }),
        );
    const byId = new Map(v.boxes.map((b) => [b.id, b]));
    const modules = v.modules.map((m) => moduleRow(v, m, byId, words)).filter(Boolean);
    const packages = v.boxes
        .filter((b) => !b.draft && has(words, b.id, b.nickname, ...b.modules))
        .map((b) => {
            const more = [
                b.nickname ? cidHtml(b) : '',
                esc(b.modules.join(', ') || 'no modules'),
                b.pinned === false ? 'not pinned' : '',
            ];
            return rowHtml({
                act: 'box-go',
                data: { box: pkgKey(b.id) },
                on: isBox(b.id),
                tip: badgesOf(b.pinned, b.usedBy ?? [])
                    .map((x) => x.text)
                    .join(', '),
                html: `${dot(b.color)}<span class="ml-name">${nameHtml(b)}<small>${more.filter(Boolean).join(' · ')}</small></span>${troubleHtml(b)}`,
            });
        });

    if (words.length && !drafts.length && !modules.length && !packages.length)
        return `<p class="note" role="status">No draft, module or package here matches “${esc(typed.trim())}”. To find a theorem, search above.</p>`;
    const section = (title: string, rows: string[], foot = '') =>
        rows.length || foot ? `<section><h3>${title}</h3><ul>${rows.join('')}</ul>${foot}</section>` : '';
    // While something is typed, only what matches it is shown, and all of that.
    const add = (act: string, text: string) =>
        words.length ? '' : `<button type="button" class="add" data-act="${act}">+ ${text}</button>`;
    const unfolded = v.allOpen || words.length > 0;
    const all = `<button type="button" class="ml-all" data-act="list-all" aria-expanded="${unfolded}"${words.length ? ' disabled' : ''}>All packages <span>${packages.length}</span> ${unfolded ? '▾' : '▸'}</button>`;
    const bad = words.length ? [] : (v.unread ?? []);
    const unread = bad.length
        ? `<p class="note ml-unread"><span title="${esc(bad.map((u) => `${u.cid}: ${u.error}`).join('\n'))}">${bad.length} package${bad.length === 1 ? '' : 's'} in your node couldn't be read.</span> <button type="button" class="linkish" data-act="node">Try again</button></p>`
        : '';
    return (
        section(
            'Drafts',
            drafts,
            (v.noDrafts && !words.length
                ? `<p class="note bad ml-unread" role="status">Your drafts folder can't be read: ${esc(v.noDrafts)}</p>`
                : '') + add('open-ws', 'Open or create'),
        ) +
        section('Modules, in every package', modules, v.canAdd ? add('new-module', 'New module') : '') +
        (packages.length ? section(all, unfolded ? packages : [], ' ') : '') +
        unread
    );
}

/** A module name, and under it what holds one, when unfolded. Empty when it doesn't match. */
function moduleRow(v: MapList, m: ListModule, byId: Map<string, ListBox>, words: string[]): string {
    const holders = m.holders.flatMap((id) => byId.get(id) ?? []);
    const byName = has(words, m.name);
    // A package's nickname or CID finds it under each module it holds: then only that package is under it.
    const found = byName ? holders : holders.filter((b) => has(words, m.name, b.nickname, b.id));
    const only = holders[0];
    if (!only || !found.length) return '';
    const many = holders.length > 1;
    const open = many && (v.open.has(m.name) || !byName);
    const chosen = v.chosen?.k === 'module' && v.chosen.name === m.name ? v.chosen : undefined;
    const under = found.map((b) =>
        rowHtml({
            act: 'box-go',
            data: { box: modKey(b.id, m.name) },
            on: chosen?.id === b.id,
            html: `${dot(b.color)}<span class="ml-name">${nameHtml(b)}${b.draft ? '<small>draft</small>' : b.nickname ? `<small>${cidHtml(b)}</small>` : ''}</span>${troubleHtml(b)}`,
        }),
    );
    const fold = `<button type="button" class="ml-fold" data-act="list-fold" data-fold="${esc(m.name)}" aria-expanded="${open}" aria-label="The packages that hold ${esc(m.name)}">${open ? '▾' : '▸'}</button>`;
    return rowHtml({
        act: many ? 'everywhere' : 'box-go',
        data: many ? { module: m.name } : { box: modKey(only.id, m.name) },
        // One of its packages is what is chosen: that row is marked instead, if it shows.
        on: !!chosen && !(open && chosen.id !== undefined),
        tip: many ? undefined : `In ${only.nickname ?? only.title}`,
        html: `${dot(many ? 'var(--soft)' : only.color)}<span class="ml-name">${esc(m.name)}${many ? `<small>in ${holders.length} packages</small>` : ''}</span>${m.count === undefined ? '' : `<small class="ml-count">${m.count}</small>`}`,
        after: (many && byName ? fold : '') + (open ? `<ul class="ml-holders">${under.join('')}</ul>` : ''),
    });
}

/** A list this short needs no filter. */
const FILTER_FROM = 8;

/**
 * Keeps the left column drawn in `el`. What is typed in the filter, which modules are unfolded, where it is scrolled
 * to and what has the keyboard all stay when it is drawn again.
 */
function createColumn(el: HTMLElement) {
    const open = new Set<string>();
    let allOpen = false;
    let shown: Omit<MapList, 'open' | 'allOpen'> | undefined;
    let drawn = '';
    el.innerHTML = `<input type="search" class="ml-filter" autocomplete="off" spellcheck="false" placeholder="Filter" aria-label="Filter drafts, modules and packages" hidden><div class="ml-rows"></div>`;
    const filter = el.querySelector<HTMLInputElement>('.ml-filter')!;
    const rows = el.querySelector<HTMLElement>('.ml-rows')!;
    const buttons = () => Array.from(rows.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    /** What a button is for, to find it again once the rows are new. */
    const idOf = (b: HTMLElement) =>
        JSON.stringify([b.dataset.act, b.dataset.box, b.dataset.module, b.dataset.fold, !!b.closest('.ml-holders')]);

    function draw() {
        if (!shown) return;
        filter.hidden = !filter.value && shown.modules.length + shown.boxes.length < FILTER_FROM;
        const html = rowsHtml({ ...shown, open, allOpen }, filter.value);
        if (html === drawn) return;
        drawn = html;
        const at = el.scrollTop;
        const focus = document.activeElement;
        const was = focus instanceof HTMLElement && rows.contains(focus) ? idOf(focus) : undefined;
        rows.innerHTML = html;
        el.scrollTop = at;
        if (was)
            buttons()
                .find((b) => idOf(b) === was)
                ?.focus({ preventScroll: true });
    }
    filter.addEventListener('input', () => {
        el.scrollTop = 0;
        draw();
    });
    el.addEventListener('click', (e) => {
        const b = (e.target as Element).closest<HTMLElement>('[data-act]');
        if (b?.dataset.act === 'list-fold') {
            const name = b.dataset.fold!;
            if (!open.delete(name)) open.add(name);
        } else if (b?.dataset.act === 'list-all') allOpen = !allOpen;
        else return;
        e.stopPropagation(); // the page has nothing to do for it
        draw();
    });
    el.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        const all = buttons().filter((b) => !b.classList.contains('ml-fold'));
        const go = (b: HTMLElement | undefined) => {
            e.preventDefault();
            b?.focus();
            b?.scrollIntoView({ block: 'nearest' });
        };
        if (e.target === filter) {
            if (e.key === 'Escape' && filter.value) {
                e.preventDefault();
                e.stopPropagation(); // clears the filter, and only that
                filter.value = '';
                draw();
            } else if (e.key === 'ArrowDown' || e.key === 'Enter') go(all[0]);
            return;
        }
        const at = all.indexOf(e.target as HTMLButtonElement);
        if (at < 0) return;
        if (e.key === 'ArrowDown') go(all[at + 1]);
        else if (e.key === 'ArrowUp') go(at ? all[at - 1] : filter.hidden ? undefined : filter);
        else if (e.key === 'Home') go(all[0]);
        else if (e.key === 'End') go(all.at(-1));
        else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            // As in a tree: right unfolds; left folds, or goes from a package to the module it is under.
            const left = e.key === 'ArrowLeft';
            const under = all[at]!.closest('.ml-holders');
            const fold = all[at]!.parentElement!.querySelector<HTMLElement>(':scope > .ml-fold');
            if (under && left) go(under.parentElement!.querySelector<HTMLElement>('.ml-go')!);
            else if (fold && (fold.getAttribute('aria-expanded') === 'true') === left) {
                e.preventDefault();
                fold.click();
            }
        }
    });
    return {
        /** Draws what there is now. Call it whenever anything changed: the same again changes nothing. */
        render(v: Omit<MapList, 'open' | 'allOpen'>) {
            // The packages of a module just chosen show under it. They can be folded again while it stays chosen.
            const c = v.chosen;
            if (c?.k === 'module' && JSON.stringify(c) !== JSON.stringify(shown?.chosen)) open.add(c.name);
            shown = v;
            draw();
        },
    };
}

/** Makes the left column. What it says is read from files and what the node said alone: no theorem is loaded for it. */
export function createMapList({ app, state, data }: MapContext): Part {
    const { session, packages } = app;
    const column = createColumn($('maplist'));

    function boxes(): ListBox[] {
        const named = namesNow(session);
        const counts = new Map(data.packages().map((p) => [p.pkg, p.count]));
        const box = (id: string): ListBox => {
            const { title, nickname } = named(id);
            return { id, title, nickname, color: session.colorOf(id), modules: session.modulesOf(id) };
        };
        const drafts = session.open.map((id) => {
            const lost = session.isLocal(id) && session.local(id).lost;
            const problem = session.problemsOf(id)[0];
            const trouble = lost
                ? `Its folder can't be read: ${lost}`
                : problem && `It doesn't check: ${clean(problem.message)}`;
            return { ...box(id), draft: true, count: counts.get(id), trouble };
        });
        const trees = session.open.map((id) => [id, new Set(session.treeOf(id))] as const);
        const rest = session.packages
            .filter((p) => !session.open.includes(p.cid))
            .map(({ cid }) => {
                const needs = packages.lacking(cid);
                return {
                    ...box(cid),
                    pinned: packages.pinnedOf(cid),
                    usedBy: trees.flatMap(([id, tree]) => (tree.has(cid) ? [id] : [])),
                    trouble: needs.length ? `It needs ${needs.map(shortCid).join(', ')}, which isn't here` : undefined,
                };
            })
            .sort((a, b) => order(a) - order(b) || (a.modules[0] ?? '').localeCompare(b.modules[0] ?? ''));
        return [...drafts, ...rest];
    }
    /** Those with a nickname first: the user named them to find them. */
    const order = (b: ListBox) => (b.nickname ? 0 : 1);

    function modules(): ListModule[] {
        const counts = new Map(
            data.packages().flatMap((p) => (p.draft ? p.modules.map((m) => [m.key, m.count] as const) : [])),
        );
        return data.modules().map(({ name, holders }) => ({
            name,
            holders: holders.map((h) => h.pkg),
            count: holders.length === 1 ? counts.get(holders[0]!.key) : undefined,
        }));
    }
    function chosen(): Chosen | undefined {
        const { picked } = state;
        if (!picked) return undefined;
        if (picked.k === 'everywhere') return { k: 'module', name: picked.module };
        const at = parseKey(picked.key);
        if (at.k === 'p') return { k: 'box', id: at.pkg };
        const name = at.k === 'm' ? at.name : at.name.slice(0, at.name.lastIndexOf('.'));
        return { k: 'module', name, id: at.pkg };
    }
    return {
        draw() {
            column.render({
                boxes: boxes(),
                modules: modules(),
                current: session.mine || undefined,
                chosen: chosen(),
                canAdd: !!session.mine && session.isLocal(session.mine),
                unread: packages.unread,
                noDrafts: app.state.noDrafts,
            });
        },
    };
}
