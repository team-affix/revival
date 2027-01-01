// The pop-ups: what was clicked, beside it.
//
// A theorem's is #side, a module's #mside, a package's #pside and a comparison's #mapside: each is shown only while it
// has something in it. It stands beside what it is about, and follows it as the map moves; a form stays where it
// opened, beside the button that opened it, or where the pop-up was when it turned into the form.
import type { MapPage } from '../map/page';
import { $ } from '../ui/html';
import type { App } from './page';
import { moreOpen } from './parts';

/** A phone: one column, and the pop-up a sheet along the bottom. */
export const phone = matchMedia('(max-width: 720px)');

/** `alsoPops`: the pop-ups of the theorems selected besides the one clicked last. */
export function createPopups({ state }: App, alsoPops: Map<string, HTMLElement>, map: MapPage) {
    // The button that opened the last form: any button outside the pop-ups and the map.
    let opener: Element | null = null;
    let freshOpener = false;
    document.addEventListener(
        'click',
        (e) => {
            const t = e.target instanceof Element ? e.target.closest('button') : null;
            if (!t || t.closest('#side, .also-pop, #pside, #mside, #mapside, svg, #results, #picker')) return;
            opener = t.closest('#menu') ? $('menu-at') : t;
            freshOpener = true;
        },
        true,
    );
    /** How tall a pop-up is with nothing in it out of sight, or as tall as its view allows. */
    const tall = (pop: HTMLElement) =>
        Math.min(pop.scrollHeight + pop.offsetHeight - pop.clientHeight, pop.parentElement!.clientHeight - 16);
    /**
     * Puts a pop-up beside `by`: to its right, or to its left if there is no room there, always inside its view.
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
        let x = right + w > v.width - m ? left : right;
        x = Math.max(m, Math.min(x, v.width - w - m));
        pop.style.left = `${Math.round(x)}px`;
        pop.style.top = `${Math.round(y)}px`;
    }
    // On the map, where each pop-up went: it stays on that side while the map moves, as long as there is room there.
    const went = new WeakMap<HTMLElement, { box: string; side: number }>();
    /**
     * Beside, under or over a thing on the map: wherever it covers the least of what is lit with it, and never the thing
     * itself if there is a way. A package or a module is its whole box, not only the button with its name. If there is no
     * room beside that, as when it is open and large, the pop-up goes beside the name.
     */
    function placeOnMap(pop: HTMLElement, by: Element) {
        const name = by.getBoundingClientRect();
        const whole = by.closest('.map-th') ? null : by.closest('.map-box');
        const r = whole ? whole.getBoundingClientRect() : name;
        const v = pop.parentElement!.getBoundingClientRect();
        const [w, h, gap, m] = [pop.offsetWidth, tall(pop), 14, 4];
        const fit = (x: number, y: number) => ({
            x: Math.max(m, Math.min(x - v.left, v.width - w - m)) + v.left,
            y: Math.max(m, Math.min(y - v.top, v.height - h - m)) + v.top,
        });
        const around = (b: DOMRect) => {
            const mid = b.left + b.width / 2 - w / 2;
            return [
                fit(b.right + gap, b.top - 10),
                fit(b.left - gap - w, b.top - 10),
                fit(mid, b.bottom + gap),
                fit(mid, b.top - gap - h),
            ];
        };
        const spots = whole ? [...around(r), ...around(name)] : around(r);
        const over = (s: { x: number; y: number }, b: DOMRect) =>
            s.x < b.right && b.left < s.x + w && s.y < b.bottom && b.top < s.y + h;
        /** How much of something it would cover: none is 0, and a corner of it less than all of it. */
        const covers = (s: { x: number; y: number }, b: DOMRect) => {
            const wide = Math.min(s.x + w, b.right) - Math.max(s.x, b.left);
            const high = Math.min(s.y + h, b.bottom) - Math.max(s.y, b.top);
            return wide > 0 && high > 0 ? 0.5 + (0.5 * wide * high) / (b.width * b.height) : 0;
        };
        const box = (by.closest<HTMLElement>('[data-box]') ?? by.querySelector<HTMLElement>('[data-box]'))?.dataset.box;
        const was = went.get(pop);
        const clear = (s: { x: number; y: number }) => !over(s, r);
        const stays = (s: { x: number; y: number }) => clear(s) || (!!whole && !over(s, name) && !spots.some(clear));
        let side = was && was.box === box && stays(spots[was.side]!) ? was.side : -1;
        if (side < 0) {
            // What has faded counts too, for less than anything lit: it is there to be clicked next.
            const others = [...document.querySelectorAll('#map :is(.map-th, .map-box:not(.open))')]
                .filter((e) => e !== by && !e.contains(by))
                .map((e) => [e.getBoundingClientRect(), e.matches('.dim') ? 1e-5 : 1] as const);
            const cost = spots.map(
                (s) =>
                    (over(s, name) ? 1e8 : 0) +
                    (over(s, r) ? 1e6 : 0) +
                    others.reduce((sum, [b, much]) => sum + covers(s, b) * much, 0),
            );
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
                const y = 8;
                const low = v.clientWidth < 680; // too narrow for both side by side: it goes under the map
                pop.style.maxHeight = low ? '42%' : `${v.clientHeight - y - 8}px`;
                pop.style.left = `${v.clientWidth - pop.offsetWidth - 8}px`;
                pop.style.top = `${low ? v.clientHeight - pop.offsetHeight - 8 : y}px`;
                continue;
            }
            const t = map.beside();
            if (t) place(pop, t);
        }
        // With several theorems selected, each has its pop-up beside it. On a phone, only the last one clicked: its
        // sheet along the bottom.
        const several: [HTMLElement, Element][] = [];
        for (const [k, pop] of alsoPops) {
            const at = map.beside(k);
            pop.hidden = !at || phone.matches || !!state.form;
            if (pop.hidden) continue;
            place(pop, at!);
            several.push([pop, at!]);
        }
        if (several.length && shown($('side')) && state.sel) several.push([$('side'), map.beside(state.sel)!]);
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
            // A form takes the keyboard as it is drawn, but can't while its pop-up is hidden.
            if (was && !pop.hidden && state.form && !pop.contains(document.activeElement))
                pop.querySelector<HTMLElement>('#form input')?.focus();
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
    // The wheel over a pop-up goes through to the map under it: a zoom doesn't stop because the pointer passed
    // over one. Only a wheel that starts over a pop-up with more to show, and isn't a pinch, scrolls the pop-up.
    document.addEventListener(
        'wheel',
        (e) => {
            const pop =
                e.target instanceof Element
                    ? e.target.closest<HTMLElement>('#side, .also-pop, #pside, #mside, #mapside')
                    : null;
            if (!pop || phone.matches) return;
            const { graph } = map;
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
