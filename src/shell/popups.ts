// The pop-up: what was clicked, beside it.
//
// Each page has one pop-up (#side, #pside, #mside), shown only while it has something in it. It stands beside
// what it is about, and follows it as the graph moves; a form stays where it opened, beside the button that
// opened it, or where the pop-up was when it turned into the form.
import type { TheoremsData } from '../theorems/data';
import type { MapPage } from '../map/page';
import type { ForceGraph } from '../ui/graph';
import { $ } from '../ui/html';
import type { ModNode, PkgNode, TNode } from './nodes';
import type { App } from './page';
import { moreOpen } from './parts';

/** A phone: one column, and the pop-up a sheet along the bottom. */
export const phone = matchMedia('(max-width: 720px)');

/** The pages' graphs, for the wheel over a pop-up to go through to. */
interface Graphs {
    tgraph: ForceGraph<TNode>;
    pgraph: ForceGraph<PkgNode>;
    mgraph: ForceGraph<ModNode>;
}

/** `alsoPops`: the pop-ups of the theorems selected besides the one clicked last. */
export function createPopups(
    { state }: App,
    { gid, regionOf }: TheoremsData,
    alsoPops: Map<string, HTMLElement>,
    { tgraph, pgraph, mgraph }: Graphs,
    map?: MapPage,
) {
    /** Where a theorem is drawn: its node in the graph (without its name, which can be far wider), or its card. */
    const drawnAt = (key: string): Element | null =>
        map
            ? map.beside(key)
            : state.mode === 'graph'
              ? document.querySelector(`#stage .node[data-id="${CSS.escape(gid(key))}"] .body`)
              : document.querySelector(`#cards .card[data-key="${CSS.escape(key)}"]`);
    /** What a pop-up stands beside while it shows what was clicked: the thing itself, wherever it is now. */
    function followed(id: string): Element | null {
        const q = (sel: string) => document.querySelector(sel);
        if (map) return map.beside();
        if (id === 'side') {
            if (state.sel) return drawnAt(state.sel);
            if (state.modSel) return q(`#stage .hull-label[data-group="${CSS.escape(regionOf(state.modSel))}"]`);
            if (state.setSel) return q('#scopes .ws.cur');
            return null;
        }
        if (id === 'pside')
            return state.pkgSel ? q(`#pstage .node[data-id="${CSS.escape(state.pkgSel)}"] .body`) : null;
        return state.modGraphSel ? q(`#mstage .node[data-id="${CSS.escape(state.modGraphSel)}"] .body`) : null;
    }
    // The button that opened the last form: any button outside the pop-ups and the graphs.
    let opener: Element | null = null;
    let freshOpener = false;
    document.addEventListener(
        'click',
        (e) => {
            const t = e.target instanceof Element ? e.target.closest('button') : null;
            if (!t || t.closest('#side, .also-pop, #pside, #mside, #mapside, svg, #results, #picker')) return;
            opener = t;
            freshOpener = true;
        },
        true,
    );
    /** How tall a pop-up is with nothing in it out of sight, or as tall as its view allows. */
    const tall = (pop: HTMLElement) =>
        Math.min(pop.scrollHeight + pop.offsetHeight - pop.clientHeight, pop.parentElement!.clientHeight - 16);
    /**
     * Puts a pop-up beside `by`: to its right or its left, wherever there is room, always inside its view. With room on
     * both sides, it goes where it covers less of what the theorem rests on and what uses it; to the right if equal.
     */
    function place(pop: HTMLElement, by: Element) {
        if (phone.matches) return; // on a phone it is a sheet along the bottom
        const r = by.getBoundingClientRect();
        if (!r.width && !r.height) return;
        if (by.closest('#map') && !alsoPops.size) return placeOnMap(pop, by);
        const v = pop.parentElement!.getBoundingClientRect();
        const w = pop.offsetWidth,
            h = tall(pop),
            gap = 14,
            m = 8;
        const right = r.right - v.left + gap;
        const left = r.left - v.left - gap - w;
        const y = Math.max(m, Math.min(r.top - v.top - 10, v.height - h - m));
        const covered = (x: number) =>
            [...document.querySelectorAll('#stage .node.hl .body')].filter((e) => {
                const b = e.getBoundingClientRect();
                const [cx, cy] = [b.x + b.width / 2 - v.left, b.y + b.height / 2 - v.top];
                return cx > x && cx < x + w && cy > y && cy < y + h;
            }).length;
        let x = right;
        if (right + w > v.width - m) x = left;
        else if (left >= m && by.closest('#stage') && covered(left) < covered(right)) x = left;
        x = Math.max(m, Math.min(x, v.width - w - m));
        pop.style.left = `${Math.round(x)}px`;
        pop.style.top = `${Math.round(y)}px`;
    }
    // On the map, where each pop-up went: it stays on that side while the map moves, as long as there is room there.
    const went = new WeakMap<HTMLElement, { box: string; side: number }>();
    /**
     * Beside, under or over a thing on the map: wherever it covers the least of what is lit with it, and never the thing
     * itself if there is a way.
     */
    function placeOnMap(pop: HTMLElement, by: Element) {
        const r = by.getBoundingClientRect();
        const v = pop.parentElement!.getBoundingClientRect();
        const [w, h, gap, m] = [pop.offsetWidth, tall(pop), 14, 8];
        const fit = (x: number, y: number) => ({
            x: Math.max(m, Math.min(x - v.left, v.width - w - m)) + v.left,
            y: Math.max(m, Math.min(y - v.top, v.height - h - m)) + v.top,
        });
        const mid = r.left + r.width / 2 - w / 2;
        const spots = [
            fit(r.right + gap, r.top - 10),
            fit(r.left - gap - w, r.top - 10),
            fit(mid, r.bottom + gap),
            fit(mid, r.top - gap - h),
        ];
        const over = (s: { x: number; y: number }, b: DOMRect) =>
            s.x < b.right && b.left < s.x + w && s.y < b.bottom && b.top < s.y + h;
        const box = (by.closest<HTMLElement>('[data-box]') ?? by.querySelector<HTMLElement>('[data-box]'))?.dataset.box;
        const was = went.get(pop);
        let side = was && was.box === box && !over(spots[was.side]!, r) ? was.side : -1;
        if (side < 0) {
            const lit = [...document.querySelectorAll('#map :is(.map-th, .map-box:not(.open)):not(.dim)')]
                .filter((e) => e !== by && !e.contains(by))
                .map((e) => e.getBoundingClientRect());
            const cost = spots.map((s) => (over(s, r) ? 1e6 : 0) + lit.filter((b) => over(s, b)).length);
            side = cost.indexOf(Math.min(...cost));
            went.set(pop, { box: box ?? '', side });
        }
        pop.style.left = `${Math.round(spots[side]!.x - v.left)}px`;
        pop.style.top = `${Math.round(spots[side]!.y - v.top)}px`;
    }
    const pops = ['side', 'pside', 'mside', 'mapside'].map((id) => $(id));
    const shown = (pop: HTMLElement) => !pop.hidden && !pop.parentElement!.hidden;
    function follow() {
        for (const pop of pops) {
            if (!shown(pop)) continue;
            if (pop.id === 'side' && state.form) {
                // A form stays where it is, but for its buttons: as it gets longer, it moves up to keep them in view.
                pop.style.maxHeight = '';
                const y = Math.max(8, pop.parentElement!.clientHeight - tall(pop) - 8);
                if (!phone.matches && pop.offsetTop > y) pop.style.top = `${Math.floor(y)}px`;
                continue;
            }
            if (pop.id === 'mapside' && !phone.matches) {
                // What it says is about boxes all over the map: it stays at the right, and the map keeps clear of it.
                const v = pop.parentElement!;
                const y = $('maphead').offsetHeight + 8;
                const low = v.clientWidth < 680; // too narrow for both side by side: it goes under the map
                pop.style.maxHeight = low ? '42%' : `${v.clientHeight - y - 8}px`;
                pop.style.left = `${v.clientWidth - pop.offsetWidth - 8}px`;
                pop.style.top = `${low ? v.clientHeight - pop.offsetHeight - 8 : y}px`;
                continue;
            }
            const t = followed(pop.id);
            if (t) place(pop, t);
        }
        // With several theorems selected, each has its pop-up beside it. On a phone, only the last one clicked: its
        // sheet along the bottom.
        const several: [HTMLElement, Element][] = [];
        for (const [k, pop] of alsoPops) {
            const at = drawnAt(k);
            pop.hidden = !at || phone.matches || !!state.form;
            if (pop.hidden) continue;
            place(pop, at!);
            several.push([pop, at!]);
        }
        if (several.length && shown($('side')) && state.sel) several.push([$('side'), drawnAt(state.sel)!]);
        const beside = several.filter(([, at]) => at);
        if (!beside.length) for (const pop of pops) pop.style.maxHeight = '';
        unstack(beside);
    }
    // Where each of several pop-ups stood, from its own theorem, and how high it was and could be.
    let stood = new Map<HTMLElement, { of: string; dx: number; dy: number; h: number; tall: number }>();
    const thingOf = (el: Element) => {
        const { box, id, key } = el.closest<HTMLElement>('[data-box], [data-id], [data-key]')?.dataset ?? {};
        return box ?? id ?? key ?? '';
    };
    /** Keeps several pop-ups as they stood, each moving with its theorem, as long as they all fit. Whether they do. */
    function stay(list: [HTMLElement, Element][], m: number): boolean {
        if (list.length !== stood.size) return false;
        const done: Box[] = [];
        for (const [p, el] of list) {
            const was = stood.get(p);
            if (!was || was.of !== thingOf(el) || was.tall !== tall(p)) return false;
            const view = p.parentElement!.getBoundingClientRect();
            const by = el.getBoundingClientRect();
            const b = { x: by.left - view.left + was.dx, y: by.top - view.top + was.dy, w: p.offsetWidth, h: was.h };
            const out = b.x < m - 1 || b.y < m - 1 || b.x + b.w > view.width - m + 1 || b.y + b.h > view.height - m + 1;
            if (out || done.some((o) => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h))
                return false;
            done.push(b);
        }
        list.forEach(([p], i) => {
            const b = done[i]!;
            p.style.maxHeight = b.h < tall(p) ? `${Math.floor(b.h)}px` : '';
            p.style.left = `${Math.round(b.x)}px`;
            p.style.top = `${Math.round(b.y)}px`;
        });
        return true;
    }
    /**
     * Pop-ups beside theorems near one another would cover one another. From the top, each takes the free place
     * nearest the one beside its theorem: beside, above or below a pop-up already placed, and inside the view. If there
     * is none, it goes above or below another, still beside its theorem if it can, and is made shorter to fit: the rest
     * of it scrolls. It is never outside the view, where it couldn't be reached; if there is no room at all, it covers others.
     */
    interface Box {
        x: number;
        y: number;
        w: number;
        h: number;
    }
    function unstack(list: [HTMLElement, Element][]) {
        const gap = 8,
            m = 8;
        if (stay(list, m)) return;
        const sorted = list
            .map(([p, el]) => ({ p, el, by: el.getBoundingClientRect() }))
            .sort((a, b) => a.by.top - b.by.top);
        const done: Box[] = [];
        const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        for (const { p, by } of sorted) {
            const view = p.parentElement!.getBoundingClientRect();
            // At most half the view each, so that two fit one above the other.
            const most = list.length > 1 ? Math.floor((view.height - gap) / 2) - m : Infinity;
            const at: Box = { x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: Math.min(tall(p), most) };
            const inside = (b: Box) =>
                b.x >= m - 0.5 &&
                b.y >= m - 0.5 &&
                b.x + b.w <= view.width - m + 0.5 &&
                b.y + b.h <= view.height - m + 0.5;
            // Right and left of its own theorem, level with it, or under or over a pop-up that is there already.
            const sides = [by.right - view.left + 14, by.left - view.left - 14 - at.w];
            const places: Box[] = [
                at,
                ...sides.flatMap((x) => [
                    { ...at, x },
                    ...done.flatMap((o) => [
                        { ...at, x, y: o.y + o.h + gap },
                        { ...at, x, y: o.y - at.h - gap },
                    ]),
                ]),
            ];
            const aside = (b: Box) => sides.some((x) => Math.abs(b.x - x) < 1);
            for (const o of done)
                places.push(
                    { ...at, x: o.x + o.w + gap },
                    { ...at, x: o.x - at.w - gap },
                    { ...at, y: o.y + o.h + gap },
                    { ...at, y: o.y - at.h - gap },
                    { ...at, x: o.x + o.w + gap, y: o.y },
                    { ...at, x: o.x - at.w - gap, y: o.y },
                );
            const free = places
                .filter((b) => inside(b) && !done.some((o) => meets(b, o)))
                .sort(
                    (a, b) =>
                        +aside(b) - +aside(a) ||
                        Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y),
                )[0];
            let b = free;
            if (!b) {
                const least = 160;
                const shorter = done
                    .flatMap((o) => {
                        const under = o.y + o.h + gap;
                        const xs = [at.x, o.x];
                        return xs.flatMap((x) => [
                            { ...at, x, y: under, h: Math.min(at.h, view.height - m - under) },
                            { ...at, x, y: m, h: Math.min(at.h, o.y - gap - m) },
                        ]);
                    })
                    .filter((b) => b.h >= least && inside(b) && !done.some((o) => meets(b, o)))
                    .sort((a, b) => Math.abs(a.x - at.x) - Math.abs(b.x - at.x) || b.h - a.h)[0];
                b = shorter ?? { ...at, y: Math.max(m, Math.min(at.y, view.height - m - at.h)) };
            }
            p.style.maxHeight = b.h < tall(p) ? `${Math.floor(b.h)}px` : '';
            p.style.left = `${Math.round(b.x)}px`;
            p.style.top = `${Math.round(b.y)}px`;
            done.push(b);
        }
        stood = new Map(
            sorted.map(({ p, by, el }, i) => {
                const view = p.parentElement!.getBoundingClientRect();
                const { x, y, h } = done[i]!;
                return [
                    p,
                    { of: thingOf(el), dx: x - by.left + view.left, dy: y - by.top + view.top, h, tall: tall(p) },
                ];
            }),
        );
    }
    for (const pop of pops) {
        pop.hidden = true;
        new MutationObserver(() => {
            const was = pop.hidden;
            pop.hidden = !pop.childElementCount;
            if (!pop.hidden) $('tip').hidden = true;
            if (!pop.hidden && pop.id === 'side' && state.form && (was || freshOpener) && opener) place(pop, opener);
            freshOpener = false;
            follow();
        }).observe(pop, { childList: true });
    }
    const frame = () => {
        follow();
        requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    document.addEventListener(
        'toggle',
        (e) => {
            const d = e.target;
            if (!(d instanceof HTMLDetailsElement) || !d.dataset.more) return;
            if (d.open) moreOpen.add(d.dataset.more);
            else moreOpen.delete(d.dataset.more);
        },
        true,
    );
    // The wheel over a pop-up goes through to the graph under it: a zoom doesn't stop because the pointer passed
    // over one. Only a wheel that starts over a pop-up with more to show, and isn't a pinch, scrolls the pop-up.
    document.addEventListener(
        'wheel',
        (e) => {
            const pop =
                e.target instanceof Element
                    ? e.target.closest<HTMLElement>('#side, .also-pop, #pside, #mside, #mapside')
                    : null;
            if (!pop || phone.matches) return;
            const graph = map
                ? map.graph
                : pop.id === 'pside'
                  ? pgraph
                  : pop.id === 'mside'
                    ? mgraph
                    : state.mode === 'graph'
                      ? tgraph
                      : null;
            if (!graph) return;
            const zooming = e.timeStamp - graph.lastWheel < 400;
            if (!zooming && !e.ctrlKey && scrolls(e.target as Element, pop, e.deltaY)) return;
            graph.wheel(e);
        },
        { passive: false, capture: true },
    );
    /** Whether the wheel would scroll something in a pop-up, from `el` out to the pop-up itself, that way. */
    function scrolls(el: Element, pop: HTMLElement, dy: number): boolean {
        for (let n: Element | null = el; n && pop.contains(n); n = n.parentElement) {
            const o = getComputedStyle(n).overflowY;
            if (o !== 'auto' && o !== 'scroll') continue;
            if (dy > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : dy < 0 && n.scrollTop > 0) return true;
        }
        return false;
    }
    return { pops, shown };
}
