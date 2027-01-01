// The left column: every draft and package, its modules under it, and their theorems under those, with a filter. It is
// for looking: a click goes where the same click on the map does. What it says is read from files and what the node
// said alone: no theorem is loaded for it.
import { shortCid } from '../model/packages';
import { badgesOf, reasonText } from '../packages/words';
import { clean } from '../session/session';
import { $, esc } from '../ui/html';
import {
    type Key,
    type MapContext,
    type ModuleBox,
    type PackageBox,
    parseKey,
    type Part,
    pkgKey,
    thmKey,
} from './types';

/** A draft or a package, as the tree shows it. */
export interface TreePackage extends Pick<PackageBox, 'key' | 'title' | 'color' | 'draft' | 'current' | 'count'> {
    modules: Pick<ModuleBox, 'key' | 'name' | 'parent' | 'count' | 'names'>[];
    /** What its tooltip says. */
    tip?: string;
    /** Why it, or part of it, doesn't load, in a few words. */
    trouble?: string;
    /** The node says it isn't pinned. */
    unpinned?: boolean;
    /** It isn't here: it is being fetched, or it can't be had, and `why`. Then nothing is in it. */
    absent?: { k: 'fetching' } | { k: 'unavailable'; why: string };
}

interface Item {
    key: Key;
    k: 'p' | 'm' | 't';
    html: string;
    /** What it is called, in small letters: a theorem without its module, a module in full. */
    own: string;
    /** That, after the names of all it is in. */
    full: string;
    tip: string;
    /** The draft being worked in. */
    current: boolean;
    under: Item[];
}

/** A short CID, in the one font that never draws two of its characters as something else. */
const cidHtml = (title: string) => `<code class="pkg-cid">${esc(title)}</code>`;
const mark = (cls: string, color = '') => `<i class="ml-mark is-${cls}"${color && ` style="--c:${color}"`}></i>`;
/** The mark of a package: as in the graph, one that isn't pinned has a halo, and one that isn't here is hollow. */
function packageMark(p: TreePackage): string {
    if (p.draft) return mark('draft', p.color);
    if (p.absent) return `<i class="ml-mark is-${p.absent.k}">${p.absent.k === 'fetching' ? '…' : '?'}</i>`;
    if (!p.unpinned) return mark('pkg', p.color);
    return `<i class="ml-mark is-pkg unpinned" role="img" aria-label="Not pinned" title="Not pinned" style="--c:${p.color}"></i>`;
}
const countHtml = (n: number) => `<small class="ml-count">${n}</small>`;

/** Everything in a package, each under what it is in. */
function itemOf(p: TreePackage): Item {
    const { pkg } = parseKey(p.key);
    const names = `${pkg} ${p.title}`.toLowerCase();
    const byKey = new Map(p.modules.map((m) => [m.key, m]));
    /** How many theorems are in a module, those of the modules nested in it too, as on the map. */
    const countOf = (m: TreePackage['modules'][number]): number =>
        p.modules.reduce((n, x) => n + (x.parent === m.key ? countOf(x) : 0), m.count);
    const inside = (parent: Key | undefined): Item[] =>
        p.modules
            // One whose parent isn't there is at the top: nothing is left out.
            .filter((m) => (m.parent && byKey.has(m.parent) ? m.parent : undefined) === parent)
            .map((m) => {
                const full = `${names} ${m.name.toLowerCase()}`;
                const above = m.parent && byKey.get(m.parent)?.name;
                const label = above && m.name.startsWith(`${above}.`) ? m.name.slice(above.length + 1) : m.name;
                return {
                    key: m.key,
                    k: 'm',
                    own: m.name.toLowerCase(),
                    full,
                    html: `${mark('mod', p.color)}<span class="ml-name">${esc(label)}</span>${countHtml(countOf(m))}`,
                    tip: m.name,
                    current: false,
                    under: [...inside(m.key), ...m.names.map((t) => theoremItem(pkg, m.name, t, full))],
                };
            });
    // Folded, a package says which modules it holds: a CID alone says nothing.
    const more = p.draft ? '' : esc(p.modules.map((m) => m.name).join(', '));
    const absent = p.absent && (p.absent.k === 'fetching' ? 'Fetching' : `Unavailable: ${esc(p.absent.why)}`);
    const trouble = p.trouble
        ? `<span class="ml-bad" role="img" aria-label="${esc(p.trouble)}" title="${esc(p.trouble)}">!</span>`
        : '';
    return {
        key: p.key,
        k: 'p',
        own: names,
        full: names,
        html:
            `${packageMark(p)}<span class="ml-name">${p.draft ? esc(p.title) : cidHtml(p.title)}` +
            (absent
                ? ` <small class="is-${p.absent!.k}">${absent}</small></span>`
                : ` <small>${more}</small></span>${trouble}${countHtml(p.count)}`),
        tip: p.tip ?? '',
        current: p.current,
        under: inside(undefined),
    };
}
function theoremItem(pkg: string, module: string, t: { name: string; axiom: boolean }, above: string): Item {
    const own = t.name.toLowerCase();
    return {
        key: thmKey(pkg, `${module}.${t.name}`),
        k: 't',
        own,
        full: `${above}.${own}`,
        html: `${mark(t.axiom ? 'ax' : 'inf')}<span class="ml-name">${esc(t.name)}</span>`,
        tip: `${t.axiom ? 'Axiom' : 'Inference'}: ${module}.${t.name}`,
        current: false,
        under: [],
    };
}

export interface TreeView {
    packages: readonly TreePackage[];
    /** What is expanded, here and in the graph. */
    open: ReadonlySet<Key>;
    /** While something is typed: what the user expanded (true) and collapsed (false) in what matches. */
    typed?: ReadonlyMap<Key, boolean>;
    /** What is picked: its row is marked. One module everywhere is several. */
    picked: ReadonlySet<Key>;
    /** The row that Tab goes to: the first, if it isn't shown. */
    at?: Key;
}

const worked = new WeakMap<TreePackage, Item>();
const itemFor = (p: TreePackage) => worked.get(p) ?? worked.set(p, itemOf(p)).get(p)!;

/**
 * The rows: all of them, or those that match what is typed, in what they are in. Something matches when every word is
 * in its name or in those of what it is in, and one at least is in its own.
 */
export function treeHtml(v: TreeView, typed = ''): string {
    const words = typed.toLowerCase().replaceAll('…', ' ').split(/\s+/).filter(Boolean);
    /** What matches, and what that is in. */
    const found = new Set<Item>();
    const look = (i: Item, above: string): boolean => {
        let any = words.every((w) => i.full.includes(w)) && words.some((w) => i.own.includes(w) || !above.includes(w));
        for (const u of i.under) if (look(u, i.full)) any = true;
        if (any) found.add(i);
        return any;
    };
    const all = v.packages.map(itemFor);
    const top = words.length ? all.filter((p) => look(p, '')) : all;
    if (words.length && !top.length)
        return `<p class="note" role="status">No package, module or theorem is called “${esc(typed.trim())}”.</p>`;

    const row = (i: Item, level: number): string => {
        // Under something that matches, when nothing in it does, is all that is in it: collapsed, until it is expanded.
        const hits = i.under.filter((u) => found.has(u));
        const under = hits.length ? hits : i.under;
        const open = under.length > 0 && (words.length ? (v.typed?.get(i.key) ?? hits.length > 0) : v.open.has(i.key));
        const on = v.picked.has(i.key);
        const cls = ['ml-row', `ml-${i.k}`, on && 'on', i.current && 'cur', open && 'open'].filter(Boolean).join(' ');
        const fold = under.length
            ? `<button type="button" class="ml-fold" tabindex="-1" aria-hidden="true" data-fold="${esc(i.key)}"></button>`
            : '<span class="ml-fold"></span>';
        return (
            `<li class="${cls}" role="none" style="--level:${level - 1}">${fold}` +
            `<button type="button" class="ml-go" role="treeitem" aria-level="${level}"${under.length ? ` aria-expanded="${open}"` : ''} aria-selected="${on}" tabindex="${i.key === v.at ? 0 : -1}" data-act="box-go" data-box="${esc(i.key)}"${i.tip ? ` title="${esc(i.tip)}"` : ''}>${i.html}</button>` +
            (open ? `<ul role="group">${under.map((u) => row(u, level + 1)).join('')}</ul>` : '') +
            `</li>`
        );
    };
    return `<ul role="tree" aria-label="Packages">${top.map((p) => row(p, 1)).join('')}</ul>`;
}

/** Two sheets, the nearer with a minus on it: what editors have for this. */
const COLLAPSE_ALL = `<button type="button" class="ml-collapse" data-act="collapse-all" aria-label="Collapse all" title="Collapse all"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4.5v-1a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-1"/><rect x="2.5" y="5.5" width="8" height="8" rx="1"/><path d="M4.5 9.5h4"/></svg></button>`;

/** How long a finger stays on a row to open its menu, in milliseconds. */
const HOLD = 500;

/**
 * Keeps the tree drawn in `el`. What is typed in the filter, where it is scrolled to and what has the keyboard all stay when it
 * is drawn again. What is expanded and picked is the page's (MapState), and the graph shows the same.
 */
function createColumn(el: HTMLElement, { menu, toggle }: Pick<MapContext['act'], 'menu' | 'toggle'>) {
    /** While something is typed, what matches is expanded: an arrow then is for that alone, and the graph stays. */
    let typedFolds = new Map<Key, boolean>();
    let shown: (Pick<TreeView, 'packages' | 'open' | 'picked'> & { notes: string }) | undefined;
    let at: Key | undefined;
    let drawn = '';
    el.innerHTML = `<div class="ml-top"><input type="search" class="ml-filter" autocomplete="off" spellcheck="false" placeholder="Filter" aria-label="Filter packages, modules and theorems">${COLLAPSE_ALL}</div><div class="ml-rows"></div>`;
    const filter = el.querySelector<HTMLInputElement>('.ml-filter')!;
    const rows = el.querySelector<HTMLElement>('.ml-rows')!;
    const items = () => Array.from(rows.querySelectorAll<HTMLButtonElement>('.ml-go'));
    const rowOf = (key: Key | undefined) =>
        key ? rows.querySelector<HTMLButtonElement>(`.ml-go[data-box="${CSS.escape(key)}"]`) : null;
    const keyOf = (b: HTMLElement) => b.dataset.box as Key;
    const collapse = el.querySelector<HTMLButtonElement>('.ml-collapse')!;

    function draw() {
        if (!shown) return;
        collapse.disabled = !shown.open.size;
        const html = treeHtml({ ...shown, typed: typedFolds, at }, filter.value) + shown.notes;
        if (html === drawn) return;
        drawn = html;
        const top = el.scrollTop;
        const had = rows.contains(document.activeElement);
        rows.innerHTML = html;
        el.scrollTop = top;
        const row = rowOf(at) ?? rows.querySelector<HTMLButtonElement>('.ml-go');
        if (row) row.tabIndex = 0;
        if (had) row?.focus({ preventScroll: true });
    }
    function fold(key: Key, open: boolean) {
        if (!filter.value.trim()) return toggle(key, open);
        typedFolds.set(key, open);
        draw();
    }
    filter.addEventListener('input', () => {
        typedFolds = new Map();
        el.scrollTop = 0;
        draw();
    });
    el.addEventListener('click', (e) => {
        const target = e.target as Element;
        const chevron = target.closest<HTMLElement>('.ml-fold[data-fold]');
        if (chevron) {
            e.stopPropagation(); // the page has nothing to do for it
            fold(chevron.dataset.fold as Key, !chevron.parentElement!.classList.contains('open'));
            return;
        }
        const go = target.closest<HTMLElement>('.ml-go');
        if (go) at = keyOf(go); // and the page picks it
    });
    el.addEventListener('focusin', (e) => {
        const go = (e.target as Element).closest<HTMLElement>('.ml-go');
        if (!go || keyOf(go) === at) return;
        rows.querySelector('.ml-go[tabindex="0"]')?.setAttribute('tabindex', '-1');
        go.tabIndex = 0;
        at = keyOf(go);
    });
    el.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        const go = (b: HTMLElement | null | undefined) => {
            e.preventDefault();
            b?.focus({ preventScroll: true });
            b?.scrollIntoView({ block: 'nearest' });
        };
        if (e.target === filter) {
            if (e.key === 'Escape' && filter.value) {
                e.preventDefault();
                e.stopPropagation(); // clears the filter, and only that
                filter.value = '';
                draw();
            } else if (e.key === 'ArrowDown' || e.key === 'Enter') go(items()[0]);
            return;
        }
        const on = (e.target as Element).closest<HTMLElement>('.ml-go');
        if (!on || !/^(Arrow(Up|Down|Left|Right)|Home|End)$/.test(e.key)) return;
        const all = items();
        const i = all.indexOf(on as HTMLButtonElement);
        const open = on.getAttribute('aria-expanded');
        if (e.key === 'ArrowDown') go(all[i + 1]);
        else if (e.key === 'ArrowUp') go(i ? all[i - 1] : filter);
        else if (e.key === 'Home') go(all[0]);
        else if (e.key === 'End') go(all.at(-1));
        else {
            e.preventDefault();
            const right = e.key === 'ArrowRight';
            if (open === String(!right)) fold(keyOf(on), right);
            else if (!right) go(on.closest('ul')!.closest('.ml-row')?.querySelector<HTMLElement>('.ml-go'));
            else if (open) go(all[i + 1]);
        }
    });

    // ---------- The menu of a row, or of nothing ----------

    const openMenu = (target: Element, x: number, y: number) => {
        const go = target.closest('.ml-row')?.querySelector<HTMLElement>(':scope > .ml-go');
        menu(go ? keyOf(go) : null, { x, y }, go ?? el);
    };
    let held = 0;
    el.addEventListener('contextmenu', (e) => {
        const target = e.target as Element;
        if (target === filter) return; // the browser's own, to paste
        e.preventDefault();
        clearTimeout(held);
        if (e.button === 2 || e.pointerType === 'touch') return openMenu(target, e.clientX, e.clientY);
        const r = target.getBoundingClientRect(); // from the keyboard
        openMenu(target, r.left, r.bottom);
    });
    // Some phones have no contextmenu for a finger that stays where it is.
    let from = { x: 0, y: 0 };
    /** Lifting the finger that opened the menu is not a click on the row. */
    let opened = false;
    el.addEventListener('pointerdown', (e) => {
        clearTimeout(held);
        opened = false;
        if (e.pointerType !== 'touch' || e.target === filter) return;
        from = { x: e.clientX, y: e.clientY };
        held = window.setTimeout(() => {
            opened = true;
            openMenu(e.target as Element, from.x, from.y);
        }, HOLD);
    });
    el.addEventListener(
        'click',
        (e) => {
            if (opened) e.stopPropagation();
            opened = false;
        },
        true,
    );
    el.addEventListener('pointermove', (e) => {
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) clearTimeout(held);
    });
    for (const end of ['pointerup', 'pointercancel']) el.addEventListener(end, () => clearTimeout(held));

    return {
        /** Draws what there is now. Call it whenever anything changed: the same again changes nothing. */
        render(v: NonNullable<typeof shown>) {
            // What was just picked, in the graph say, comes into view: the page has expanded what it is in.
            const fresh = [...v.picked].filter((k) => !shown?.picked.has(k));
            const one = fresh.length === 1 ? fresh[0] : undefined;
            shown = v;
            if (one) at = one;
            draw();
            if (one) rowOf(one)?.scrollIntoView({ block: 'nearest' });
        },
    };
}

/** Makes the left column. */
export function createMapTree({ app, state, data, act }: MapContext): Part {
    const { session, packages } = app;
    const column = createColumn($('maplist'), act);

    function shownPackages(): TreePackage[] {
        const trees = session.open.map((id) => [id, new Set(session.treeOf(id))] as const);
        const of = (p: PackageBox): TreePackage => {
            if (p.draft) {
                const wrong = p.problem && reasonText({ k: 'broken', message: clean(p.problem) });
                return { ...p, tip: 'Draft', trouble: p.lost ?? wrong };
            }
            const needs = packages.lacking(p.pkg);
            const usedBy = trees.flatMap(([id, tree]) => (tree.has(p.pkg) ? [id] : []));
            const badges = badgesOf(packages.pinnedOf(p.pkg), usedBy);
            return {
                ...p,
                tip: badges.map((b) => b.text).join(', '),
                trouble: needs.length ? reasonText(packages.lackingState(p.pkg, needs)) : undefined,
            };
        };
        // Drafts first.
        const order = (p: PackageBox) => (p.draft ? 0 : 1);
        const first = (p: PackageBox) => (p.draft ? '' : (p.modules[0]?.name ?? ''));
        return [...data.packages()].sort((a, b) => order(a) - order(b) || first(a).localeCompare(first(b))).map(of);
    }
    function notes(): string {
        const bad = packages.unread;
        const { noDrafts } = app.state;
        const more = bad.slice(3);
        return (
            (noDrafts ? `<p class="note bad ml-unread" role="status">Drafts folder: ${esc(noDrafts)}</p>` : '') +
            (bad.length
                ? `<p class="note ml-unread">${bad
                      .slice(0, 3)
                      .map((u) => `${cidHtml(shortCid(u.cid))}: ${esc(u.error)}`)
                      .join(
                          '<br>',
                      )}${more.length ? `<br><span title="${esc(more.map((u) => `${u.cid}: ${u.error}`).join('\n'))}">and ${more.length} more</span>` : ''} <button type="button" class="linkish" data-act="node">Try again</button></p>`
                : '')
        );
    }
    function picked(): ReadonlySet<Key> {
        const { picked: p, also } = state;
        if (!p) return new Set();
        if (p.k === 'one') return new Set([p.key, ...also]);
        const all = data.modules().find((m) => m.name === p.module);
        return new Set(all?.holders.map((h) => h.key));
    }
    return {
        draw: () => column.render({ packages: shownPackages(), open: state.open, picked: picked(), notes: notes() }),
    };
}
