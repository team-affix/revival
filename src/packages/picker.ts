// The one list of packages: for a draft's dependencies, for a rebase, and for the Packages page where a graph would
// be too small to read. Drawn from plain data to an HTML string; wirePackageList then makes it filter and move with
// the keys. It knows nothing of the page around it.
import { shortCid } from '../model/packages';
import { esc } from '../ui/html';
import { type Difference, type GroupedPackage, type PackageGroup } from './groups';
import { badgesOf } from './words';

/** Past this many packages, the Packages page is a list: in the graph their names would be too small to read. */
export const GRAPH_MOST = 25;
export const showsAsList = (packages: number, phone: boolean): boolean => phone || packages > GRAPH_MOST;

/** A list this short needs no filter. */
const FILTER_FROM = 6;
/** How many names a difference spells out: the rest are in its tooltip. */
const NAMES_MOST = 3;

export interface PackageList {
    /** The list's own id: also the name of its fields in a form. */
    id: string;
    /** What it is, for screen readers. */
    label: string;
    /** One package can be chosen, or many; or each is a button that opens it (data-act="pkg-of"). */
    choice: 'one' | 'many' | 'open';
    /** In parts, each with a heading of its own if it has a title. */
    parts: { title?: string; groups: PackageGroup[] }[];
    /** Open drafts, to open like packages: over the list, with `open`. */
    drafts?: { name: string; modules: string }[];
    /** The CIDs chosen (or, with `open`, the one shown). One that isn't in the list gets a row saying so. */
    chosen?: string[];
    /** What to say when there are no packages. */
    empty?: string;
    /** What the filter starts with: to draw the list again as it was. */
    filter?: string;
}

/** A short CID, in the one font that never draws two of its characters as something else. */
export const cidHtml = (cid: string): string =>
    `<code class="pkg-cid" title="${esc(cid)}">${esc(shortCid(cid))}</code>`;

export function packageList(o: PackageList): string {
    const all = o.parts.flatMap((p) => p.groups.flatMap((g) => g.packages));
    const here = new Set(all.map((p) => p.cid));
    const absent = o.choice === 'open' ? [] : (o.chosen ?? []).filter((c) => !here.has(c));
    const body =
        (o.drafts?.length
            ? `<section class="pkg-part"><h3>Open drafts</h3><ul>${o.drafts.map((d) => draftRow(o, d)).join('')}</ul></section>`
            : '') +
        (absent.length ? `<ul>${absent.map((c) => absentRow(o, c)).join('')}</ul>` : '') +
        o.parts
            .filter((p) => p.groups.some((g) => g.packages.length))
            .map((p) =>
                p.title
                    ? `<section class="pkg-part"><h3>${esc(p.title)}</h3>${groupsHtml(o, p.groups)}</section>`
                    : groupsHtml(o, p.groups),
            )
            .join('');
    // One package to choose from: its row already says whether it is chosen.
    const says = o.choice !== 'open' && all.length + absent.length !== 1;
    const filter =
        all.length < FILTER_FROM && !o.filter
            ? ''
            : `<input type="search" class="pkg-filter" value="${esc(o.filter ?? '')}" autocomplete="off" spellcheck="false" placeholder="Filter by name, theorem or CID" aria-label="Filter ${esc(o.label)}">`;
    return (
        `<div class="package-list" id="${esc(o.id)}" data-choice="${o.choice}" role="group" aria-label="${esc(o.label)}">${filter}` +
        `<div class="pkg-rows">${body || `<p class="note">${esc(o.empty ?? 'There are no packages yet.')}</p>`}` +
        `<p class="note pkg-none" role="status" hidden></p></div>` +
        (!says ? '' : `<p class="pkg-chosen" aria-live="polite">${chosenHtml(o.chosen ?? [])}</p>`) +
        `</div>`
    );
}

/** How a package differs from another, in words: "adds permitted_is_not_wrong to …gk6cw2os". Empty when it doesn't.
 * `who` draws a package or a draft: by its short CID, unless given. */
export function differsHtml(d: Difference, who: (id: string) => string = cidHtml): string {
    const list = (names: string[], html: (n: string) => string, tips = names) => {
        const more = names.length - NAMES_MOST;
        const said = names.slice(0, more > 0 ? NAMES_MOST - 1 : NAMES_MOST).map(html);
        if (more > 0) said.push(`${more + 1} more`);
        const last = said.pop()!;
        return `<span title="${esc(tips.join('\n'))}">${said.length ? `${said.join(', ')} and ${last}` : last}</span>`;
    };
    const name = (n: string) => `<code>${esc(n)}</code>`;
    const parts: string[] = [];
    // The first thing said also says what it is compared to.
    const than = (word: string) => (parts.length ? '' : `${word === 'unlike' ? ',' : ''} ${word} ${who(d.from)}`);
    if (d.adds.length) parts.push(`adds ${list(d.adds, name)}${than('to')}`);
    if (d.lacks.length) parts.push(`lacks ${list(d.lacks, name)}${than('unlike')}`);
    if (d.restates.length)
        parts.push(
            `states ${list(
                d.restates.map((r) => r.name),
                name,
                d.restates.map((r) => `${r.name}: ${r.prop}`),
            )} differently${than('from')}`,
        );
    if (d.uses.length)
        parts.push(
            `depends on ${list(d.uses, who)}${d.spares.length ? `, not ${list(d.spares, who)}` : than('unlike')}`,
        );
    else if (d.spares.length) parts.push(`doesn't depend on ${list(d.spares, who)}${than('unlike')}`);
    return parts.join('; ');
}

/** The buttons of a form that holds a list: they stay in view, however long the list is. */
export const listActions = (buttons: string): string => `<div class="actions pkg-actions">${buttons}</div>`;

const groupsHtml = (o: PackageList, groups: PackageGroup[]) =>
    groups
        .filter((g) => g.packages.length)
        .map((g) => {
            if (g.packages.length === 1) return `<ul>${row(o, g, g.packages[0]!)}</ul>`;
            return (
                `<section class="pkg-group"><h4 title="${esc(g.modules.join(', '))}">${esc(g.title)} <small>in ${g.packages.length} packages</small></h4>` +
                `<ul>${g.packages.map((p) => row(o, g, p)).join('')}</ul></section>`
            );
        })
        .join('');

function row(o: PackageList, g: PackageGroup, p: GroupedPackage): string {
    const alone = g.packages.length === 1;
    const names = (p.theorems ?? []).map((t) => t.name);
    const find = [p.cid, p.nickname ?? '', ...p.modules].join('\n').toLowerCase();
    const name = p.nickname ? `<b class="pkg-nick">${esc(p.nickname)}</b>` : '';
    const main = `${name}${alone ? `<span class="pkg-title" title="${esc(g.modules.join(', '))}">${esc(g.title)}</span>` : ''}${cidHtml(p.cid)}`;
    const kept = badges(p);
    const what = `<span class="pkg-main">${main}${kept}</span><span class="pkg-more">${facts(p).join(' · ')}</span><small class="pkg-hit" hidden></small>`;
    const on = o.chosen?.includes(p.cid) ?? false;
    const inner = o.choice === 'open' ? opens(o, p.cid, what) : pick(o, p.cid, on, what);
    return `<li class="pkg-row" data-find="${esc(find)}" data-theorems="${esc(names.join('\n'))}">${inner}</li>`;
}

const pick = (o: PackageList, cid: string, on: boolean, what: string) =>
    `<label class="pkg-pick"><input type="${o.choice === 'one' ? 'radio' : 'checkbox'}" name="${esc(o.id)}" value="${esc(cid)}"${on ? ' checked' : ''}><span class="pkg-what">${what}</span></label>`;

const opens = (o: PackageList, id: string, what: string) =>
    `<button type="button" class="pkg-pick" data-act="pkg-of" data-pkg="${esc(id)}"${o.chosen?.includes(id) ? ' aria-current="true"' : ''}><span class="pkg-what">${what}</span></button>`;

const draftRow = (o: PackageList, d: { name: string; modules: string }) =>
    `<li class="pkg-row" data-find="${esc(`${d.name}\n${d.modules}`.toLowerCase())}" data-theorems="">${opens(o, d.name, `<span class="pkg-main"><span class="pkg-title">${esc(d.name)}</span><small class="pkg-badge">Draft</small></span><span class="pkg-more">${esc(d.modules || 'no modules')}</span>`)}</li>`;

/** Chosen, but Revival doesn't have it: it stays chosen until it is unticked, rather than being dropped in silence. */
const absentRow = (o: PackageList, cid: string) =>
    `<li class="pkg-row" data-find="${esc(cid)}" data-theorems="">${pick(o, cid, true, `<span class="pkg-main">${cidHtml(cid)}</span><span class="pkg-more">Not here yet</span>`)}</li>`;

const badges = (p: GroupedPackage) =>
    badgesOf(p.kept, p.usedBy.drafts)
        .map((b) => `<small class="pkg-badge" title="${esc(b.tip)}">${esc(b.text)}</small>`)
        .join('');

/** What is said of a package under its name, each as HTML. */
function facts(p: GroupedPackage): string[] {
    const out: string[] = [];
    if (!p.theorems) out.push("can't be read yet");
    else out.push(`${p.theorems.length} theorem${p.theorems.length === 1 ? '' : 's'}`);
    const differs = p.differs ? differsHtml(p.differs) : '';
    if (differs) out.push(differs);
    else if (p.sameAs.length) out.push(`same theorems as ${p.sameAs.map(cidHtml).join(', ')}`);
    const users = p.usedBy.packages.length;
    if (users) out.push(users === 1 ? '1 package depends on it' : `${users} packages depend on it`);
    return out;
}

const chosenHtml = (cids: string[]) =>
    !cids.length
        ? 'None chosen'
        : `${cids.length === 1 ? 'Chosen' : `${cids.length} chosen`}: ${cids.map(cidHtml).join(' ')}`;

/** The CIDs chosen in a list. */
export const chosenIn = (list: Element): string[] =>
    Array.from(list.querySelectorAll<HTMLInputElement>('.pkg-pick input:checked')).map((i) => i.value);

/**
 * Whether a package matches a filter: every word of it is in its CID, nickname or modules, or in one theorem's name.
 * Gives the theorem's name when only that explains the match, and null when it doesn't match.
 */
export function matches(find: string, theorems: string[], filter: string): { theorem?: string } | null {
    // A short CID copied from the page starts with "…".
    const words = filter.toLowerCase().replaceAll('…', ' ').split(/\s+/).filter(Boolean);
    const rest = words.filter((w) => !find.includes(w));
    if (!rest.length) return {};
    const theorem = theorems.find((t) => rest.every((w) => t.toLowerCase().includes(w)));
    return theorem === undefined ? null : { theorem };
}

/**
 * Makes a drawn list work: the filter, the arrow keys (Home and End too), and what is chosen. Tab goes to one row
 * only, so that what comes after the list is one key away. Everything listens on the list itself: drawing it again
 * leaves nothing behind, and needs this called again.
 */
export function wirePackageList(list: HTMLElement): void {
    const filter = list.querySelector<HTMLInputElement>('.pkg-filter');
    const rows = Array.from(list.querySelectorAll<HTMLElement>('.pkg-row'));
    const target = (r: HTMLElement) => r.querySelector<HTMLElement>('input, button')!;
    const shown = () => rows.filter((r) => !r.hidden).map(target);
    const isOn = (t: HTMLElement) =>
        t instanceof HTMLInputElement ? t.checked : t.getAttribute('aria-current') === 'true';
    /** The one row Tab goes to: the one given, or the first chosen, or the first. */
    const tabTo = (at?: HTMLElement) => {
        const all = shown();
        const to = at ?? all.find(isOn) ?? all[0];
        for (const r of rows) target(r).tabIndex = target(r) === to ? 0 : -1;
    };
    const run = () => {
        const text = filter?.value ?? '';
        for (const r of rows) {
            const hit = matches(r.dataset.find!, r.dataset.theorems!.split('\n').filter(Boolean), text);
            r.hidden = !hit;
            const why = r.querySelector<HTMLElement>('.pkg-hit');
            if (!why) continue;
            why.hidden = !hit?.theorem;
            why.textContent = hit?.theorem ? `holds ${hit.theorem}` : '';
        }
        // Inner before outer: a part is empty once its groups are.
        for (const s of Array.from(list.querySelectorAll<HTMLElement>('.pkg-group, .pkg-part')).reverse())
            s.hidden = !s.querySelector('.pkg-row:not([hidden])');
        const none = list.querySelector<HTMLElement>('.pkg-none')!;
        none.hidden = !rows.length || shown().length > 0;
        none.textContent = none.hidden ? '' : `No package matches “${text.trim()}”.`;
        tabTo();
    };
    const go = (to: HTMLElement | undefined) => {
        if (!to) return;
        tabTo(to);
        to.focus();
        to.closest('.pkg-row')!.scrollIntoView({ block: 'nearest' });
    };

    filter?.addEventListener('input', run);
    list.addEventListener('change', (e) => {
        if (e.target === filter) return;
        const chosen = list.querySelector('.pkg-chosen');
        if (chosen) chosen.innerHTML = chosenHtml(chosenIn(list));
    });
    list.addEventListener('focusin', (e) => {
        if (e.target !== filter && e.target instanceof HTMLElement && e.target.closest('.pkg-pick')) tabTo(e.target);
    });
    list.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const all = shown();
        if (e.target === filter) {
            if (e.key === 'Escape' && filter!.value) {
                // Clears the filter, and only that: what the list is in stays.
                e.preventDefault();
                e.stopPropagation();
                filter!.value = '';
                run();
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                go(all[0]);
            } else if (e.key === 'Enter') {
                // Never sends the form: chooses the one package left, or goes to the first.
                e.preventDefault();
                if (all.length === 1 && !isOn(all[0]!)) all[0]!.click();
                else go(all[0]);
            }
            return;
        }
        const at = all.indexOf(e.target as HTMLElement);
        if (at < 0) return;
        const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        if (to < 0 && filter) return filter.focus();
        go(all[to]);
    });
    run();
}
