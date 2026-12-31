// The pop-up: what was clicked, beside it.
//
// Each page has one pop-up (#side, #pside, #mside), shown only while it has something in it. It stands beside
// what it is about, and follows it as the graph moves; a form stays where it opened, beside the button that
// opened it, or where the pop-up was when it turned into the form.
import type { TheoremsData } from '../theorems/data';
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
) {
    /** Where a theorem is drawn: its node in the graph (without its name, which can be far wider), or its card. */
    const drawnAt = (key: string): Element | null =>
        state.mode === 'graph'
            ? document.querySelector(`#stage .node[data-id="${CSS.escape(gid(key))}"] .body`)
            : document.querySelector(`#cards .card[data-key="${CSS.escape(key)}"]`);
    /** What a pop-up stands beside while it shows what was clicked: the thing itself, wherever it is now. */
    function followed(id: string): Element | null {
        const q = (sel: string) => document.querySelector(sel);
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
            if (!t || t.closest('#side, .also-pop, #pside, #mside, svg, #results, #picker')) return;
            opener = t;
            freshOpener = true;
        },
        true,
    );
    /**
     * Puts a pop-up beside `by`: to its right or its left, wherever there is room, always inside its view. With room on
     * both sides, it goes where it covers less of what the theorem rests on and what uses it; to the right if equal.
     */
    function place(pop: HTMLElement, by: Element) {
        if (phone.matches) return; // on a phone it is a sheet along the bottom
        const r = by.getBoundingClientRect();
        if (!r.width && !r.height) return;
        const v = pop.parentElement!.getBoundingClientRect();
        const w = pop.offsetWidth,
            h = pop.offsetHeight,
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
    const pops = ['side', 'pside', 'mside'].map((id) => $(id));
    const shown = (pop: HTMLElement) => !pop.hidden && !pop.parentElement!.hidden;
    function follow() {
        for (const pop of pops) {
            if (!shown(pop)) continue;
            if (pop.id === 'side' && state.form) continue; // a form stays where it is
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
        unstack(several.filter(([, at]) => at));
    }
    /**
     * Pop-ups beside theorems near one another would cover one another. From the top, each takes the free place
     * nearest the one beside its theorem: beside, above or below a pop-up already placed, and inside the view. Only if
     * there is none does it go below the others.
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
        const sorted = list
            .map(([p, at]) => ({ p, y: at.getBoundingClientRect().top }))
            .sort((a, b) => a.y - b.y)
            .map((e) => e.p);
        const done: Box[] = [];
        const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        for (const p of sorted) {
            const view = p.parentElement!.getBoundingClientRect();
            const at: Box = { x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight };
            const inside = (b: Box) =>
                b.x >= m - 0.5 &&
                b.y >= m - 0.5 &&
                b.x + b.w <= view.width - m + 0.5 &&
                b.y + b.h <= view.height - m + 0.5;
            const places: Box[] = [at];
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
                .sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0];
            let b = free;
            if (!b) {
                b = { ...at };
                for (let moved = true; moved;) {
                    moved = false;
                    for (const o of done)
                        if (meets(b, o)) {
                            b.y = o.y + o.h + gap;
                            moved = true;
                        }
                }
            }
            p.style.left = `${Math.round(b.x)}px`;
            p.style.top = `${Math.round(b.y)}px`;
            done.push(b);
        }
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
                e.target instanceof Element ? e.target.closest<HTMLElement>('#side, .also-pop, #pside, #mside') : null;
            if (!pop || phone.matches) return;
            const graph =
                pop.id === 'pside' ? pgraph : pop.id === 'mside' ? mgraph : state.mode === 'graph' ? tgraph : null;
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
