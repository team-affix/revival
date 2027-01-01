// The map's boxes as cards, in #mapcards: a package is a heading, its modules are under it, and an open module's theorems
// are cards that say what they say. The same boxes are open here and on the map.
import { pkgOf } from '../session/session';
import { phone } from '../shell/popups';
import { $, esc } from '../ui/html';
import { reading } from '../ui/words';
import {
    parseKey,
    thmKey,
    type Drawn,
    type Key,
    type MapContext,
    type ModuleBox,
    type PackageBox,
    type TheoremBox,
} from './types';

/** Which theorems the cards show. The map shows them all, each drawn as what it is. */
export type Kind = 'all' | 'axiom' | 'inference';
const KINDS: [Kind, string][] = [
    ['all', 'All'],
    ['axiom', 'Axioms'],
    ['inference', 'Inferences'],
];

const toggle = (key: Key, open: boolean, what: string) =>
    `<button type="button" class="tog" data-act="box-toggle" data-box="${esc(key)}" aria-expanded="${open}" aria-label="${open ? 'Close' : 'Open'} ${esc(what)}" title="${open ? 'Close it' : 'Open it here'}">${open ? '▾' : '▸'}</button>`;

/** A package's heading. */
export function packageHead(p: PackageBox): string {
    const name = p.nickname ?? p.title;
    const holds = p.modules.map((m) => m.name).join(', ');
    return (
        `<div class="box-head" style="--c:${p.color}">${toggle(p.key, p.open, name)}` +
        `<button type="button" class="nm${p.draft || p.nickname ? '' : ' cid'}" data-act="box-pick" data-box="${esc(p.key)}"><i class="dot"></i>${esc(name)}</button>` +
        (p.nickname ? `<code>${esc(p.title)}</code>` : '') +
        `<span class="holds">${esc(holds) || 'no modules'}</span></div>`
    );
}

const card = (t: TheoremBox, color: string) =>
    `<button type="button" class="card ${t.axiom ? 'ax' : 'inf'}" style="--c:${t.contra ? 'var(--bad)' : color}" data-act="box-pick" data-box="${esc(t.key)}">` +
    `<span class="kind">${t.contra ? '⊥ Contradiction' : t.axiom ? 'Axiom' : '∴ Inference'}${t.axiom ? '' : ` · rests on ${t.rests}`}</span>` +
    `<span class="say">${reading(t.prop)}</span>` +
    (t.desc ? `<span class="desc">${esc(t.desc)}</span>` : '') +
    `<span class="nm">${esc(t.name)}</span></button>`;

/** A module's heading, and its theorems of this kind if it is open. */
export function moduleCards(m: ModuleBox, color: string, kind: Kind, readable = true): string {
    const shown = m.theorems.filter((t) => kind === 'all' || t.axiom === (kind === 'axiom'));
    const none = !readable
        ? '' // the package says why
        : m.theorems.length
          ? `No ${kind === 'axiom' ? 'axioms' : 'inferences'} here.`
          : 'No theorems yet.';
    return (
        `<div class="mod-head" style="--c:${color}">${toggle(m.key, m.open, m.name)}` +
        `<button type="button" class="nm" data-act="box-pick" data-box="${esc(m.key)}">${esc(m.name)}</button>` +
        `<span>${m.open && kind !== 'all' && m.theorems.length ? `${shown.length} of ${m.count}` : m.count}</span></div>` +
        (!m.open
            ? ''
            : shown.length
              ? `<div class="grid">${shown.map((t) => card(t, color)).join('')}</div>`
              : none && `<p class="note">${none}</p>`)
    );
}

/** Whether these cards would say the same. */
const same = (a: unknown, b: unknown) =>
    a === b ||
    (Array.isArray(a) &&
        Array.isArray(b) &&
        a.length === b.length &&
        (a as TheoremBox[]).every((t, i) => {
            const u = (b as TheoremBox[])[i]!;
            return (
                t.key === u.key && t.prop === u.prop && t.axiom === u.axiom && t.desc === u.desc && t.rests === u.rests
            );
        }));

export function createMapCards({ app, state, data, act }: MapContext): Drawn {
    const { session, parts } = app;
    const root = $('mapcards');
    root.innerHTML = `<div class="filters" role="group" aria-label="Which theorems to show"></div><div class="boxes"></div>`;
    const [filters, boxes] = root.children as unknown as [HTMLElement, HTMLElement];
    let kind: Kind = 'all';
    // What each part of the list was last drawn from, by key: only what changed is drawn again, as there can be
    // thousands of cards.
    let parted = new Map<string, { el: HTMLElement; from: unknown[] }>();

    /** What the picked theorem rests on, and what uses it, all the way, in every open draft that holds it. */
    function related(key: Key): Map<Key, 'rests on' | 'uses it'> {
        const rel = new Map<Key, 'rests on' | 'uses it'>();
        const at = parseKey(key);
        if (at.k !== 't') return rel;
        const held = session.open.filter((r) => session.treeOf(r).includes(at.pkg)).map(session.loadOf);
        for (const L of held.length ? held : [session.browseLoad(at.pkg)]) {
            const d = L.byKey.get(at.name);
            if (!d || pkgOf(d) !== at.pkg) continue;
            for (const [next, what] of [
                [(k: string) => L.byKey.get(k)?.uses ?? [], 'rests on'],
                [(k: string) => L.usedBy.get(k) ?? [], 'uses it'],
            ] as const) {
                const seen = new Set([at.name]);
                const todo = [at.name];
                for (let k = todo.pop(); k !== undefined; k = todo.pop())
                    for (const u of next(k)) {
                        const x = L.byKey.get(u);
                        if (!x || seen.has(u)) continue;
                        seen.add(u);
                        todo.push(u);
                        rel.set(thmKey(pkgOf(x), u), what);
                    }
            }
        }
        return rel;
    }

    function draw() {
        // Where the keyboard is, in case what it is on is drawn again.
        const at = document.activeElement;
        const on = at instanceof HTMLElement && root.contains(at) ? { ...at.dataset } : null;
        filters.innerHTML = KINDS.map(
            ([k, l]) =>
                `<button type="button" data-show="${k}" class="${k === kind ? 'on' : ''}" aria-pressed="${k === kind}">${l}</button>`,
        ).join('');
        const next: typeof parted = new Map();
        const order: HTMLElement[] = [];
        const put = (key: string, cls: string, from: unknown[], html: () => string) => {
            let p = parted.get(key);
            if (!p || p.from.length !== from.length || !p.from.every((x, i) => same(x, from[i]))) {
                const el = p?.el ?? document.createElement('section');
                el.className = cls;
                el.innerHTML = html();
                p = { el, from };
            }
            next.set(key, p);
            order.push(p.el);
        };
        const packages = data.packages();
        for (const p of packages) {
            const head = packageHead(p);
            const why = p.open
                ? p.lost || p.problem
                    ? `<p class="note bad">${esc(p.lost ?? p.problem!)}</p>`
                    : parts.unread(p.pkg)
                : '';
            put(p.key, 'box', [head, why], () => head + why);
            if (!p.open) continue;
            for (const m of p.modules)
                put(m.key, 'mod', [m.open, m.count, m.theorems, p.color, m.open && kind, why], () =>
                    moduleCards(m, p.color, kind, !why),
                );
        }
        if (!packages.length) put('', 'box', [], () => '<p class="empty">Nothing here yet.</p>');
        for (const [k, p] of parted) if (next.get(k)?.el !== p.el) p.el.remove();
        parted = next;
        order.forEach((el, i) => {
            if (boxes.children[i] !== el) boxes.insertBefore(el, boxes.children[i] ?? null);
        });
        light();
        if (on && !at?.isConnected)
            Array.from(root.querySelectorAll('button'))
                .find(({ dataset: d }) => d.act === on.act && d.box === on.box && d.show === on.show)
                ?.focus();
    }

    let last: Key | null = null;
    /** What is picked stands out, with what it is tied to; the rest fades. */
    function light() {
        const { picked, also } = state;
        const one = picked?.k === 'one' ? picked.key : null;
        const rel = one && !also.length ? related(one) : new Map<Key, string>();
        const lit = data.lit();
        for (const el of root.querySelectorAll<HTMLElement>('.nm[data-box], .card')) {
            const key = el.dataset.box as Key;
            const r = rel.get(key);
            const sel = key === one || also.includes(key);
            el.classList.toggle('sel', sel);
            el.classList.toggle('rel', !!r);
            el.classList.toggle('faded', !!lit && !lit.has(key));
            if (r) el.dataset.rel = r;
            else delete el.dataset.rel;
        }
        // On a phone its pop-up comes up over the lower half: it moves above that.
        if (one && one !== last && phone.matches) elementOf(one)?.scrollIntoView({ block: 'nearest' });
        last = one;
    }

    root.addEventListener('click', (e) => {
        const b = e.target instanceof Element ? e.target.closest<HTMLElement>('button') : null;
        if (!b) {
            if (state.picked && !app.state.form) act.pick(null);
        } else if (b.dataset.show) {
            kind = b.dataset.show as Kind;
            draw();
        } else if (b.matches('.card') && (e.shiftKey || e.ctrlKey || e.metaKey) && !app.state.form) {
            e.stopPropagation(); // the window would pick it alone
            act.pickAlso([b.dataset.box as Key]);
        }
    });
    // On a heading, the right arrow opens and the left one closes, as on the map.
    root.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const t = e.target instanceof Element ? e.target.closest('.box-head, .mod-head') : null;
        const key = t?.querySelector<HTMLElement>('.tog')?.dataset.box;
        if (!key) return;
        e.preventDefault();
        act.toggle(key as Key, e.key === 'ArrowRight');
    });

    const elementOf = (key: Key) => root.querySelector(`[data-act="box-pick"][data-box="${CSS.escape(key)}"]`);
    return {
        draw,
        elementOf,
        reveal(keys) {
            // Hidden by the filter, a theorem that is gone to would be nowhere: the filter gives way.
            if (kind !== 'all' && keys.some((k) => parseKey(k).k === 't' && !elementOf(k))) {
                kind = 'all';
                draw();
            }
            const first = keys.map(elementOf).find(Boolean);
            first?.scrollIntoView({ block: phone.matches ? 'nearest' : 'center' });
        },
    };
}
