// The map: packages, the modules in them and the theorems in those, as one graph: circles that open where they are.
// Where things go is layout.ts's; what is open and picked is page.ts's. Panning and zooming never open anything.
import { esc, $ } from '../ui/html';
import { reading } from '../ui/words';
import { readLine, reasonHtml } from '../packages/words';
import {
    type Arrow,
    arrowsOf,
    bendClear,
    countOf,
    hasNote,
    glows,
    isAway,
    MapLayout,
    moduleHasNote,
    nameIn,
    onCurve,
    sizeOf,
    sizeOfModule,
    type Place,
    type Spot,
    standsFor,
    underName,
} from './layout';
import { type Graph, type Key, type MapContext, type PackageBox, parseKey, pkgKey } from './types';

const still = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 720px)');

/** How long boxes and the view take to get where they go, in milliseconds. */
const MOVE = 380;
/** How long everything takes to settle into place when Revival opens. */
const SETTLE = 1100;
/** Of a large module, the theorems drawn at once, and then in each frame: none keeps the window waiting. */
const AT_ONCE = 400;
/** Below this zoom names are smaller than 11 pixels. Only to show the whole map does the view go further off. */
const READABLE = 0.96;
/** For several packages: their names are drawn larger from far off. */
const SEVERAL = 0.55;
const ease = (f: number) => 1 - (1 - Math.min(1, Math.max(0, f))) ** 3;
const plural = (n: number) => `${n} theorem${n === 1 ? '' : 's'}`;

/** A box, or a theorem, as it is drawn. */
interface Drawing {
    /** What it is in. */
    up?: Key;
    el: HTMLElement;
    /** What its title was drawn from: drawn again only when that changes. */
    said: string;
    /** What a click picks, and what has the keyboard. */
    face: HTMLElement;
    /** Only a box: where its title is, and what is in it. */
    head?: HTMLElement;
    inside?: HTMLElement;
    blob?: SVGCircleElement;
    /** Round what is open and not pinned: it glows. */
    halo?: SVGCircleElement;
}

/** Where the packages were, and which of them somebody put there, for the next time Revival is opened: it is this browser that remembers. */
const PLACES = 'revival.places';
function remembered(): MapLayout {
    try {
        const at = JSON.parse(localStorage.getItem(PLACES) ?? '{}') as Record<Key, [number, number, 1?]>;
        const all = Object.entries(at) as [Key, [number, number, 1?]][];
        return new MapLayout(
            all.map(([k, [x, y]]) => [k, { x, y }]),
            all.filter(([, [, , put]]) => put).map(([k]) => k),
        );
    } catch {
        return new MapLayout();
    }
}

export function createMapGraph({ app, state, data, act }: MapContext): Graph {
    const map = $('map');
    map.innerHTML = `<div class="map-world"><svg class="map-blobs" aria-hidden="true"></svg><svg class="map-lines" aria-hidden="true">${[
        'dim',
        '',
        'hl',
    ]
        .map((c) => `<path class="map-line box ${c}"/><path class="map-line ${c}"/><path class="map-arrow ${c}"/>`)
        .join('')}</svg><div class="map-things"></div></div>
        <div class="legend map-legend" hidden><span data-says="unpinned"><svg viewBox="-14 -14 28 28"><circle r="7" class="lg-halo"/><circle r="7" class="lg-ax"/></svg>Not pinned</span><span data-says="fetching"><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-away"/><text y="3">…</text></svg>Fetching</span><span data-says="unavailable"><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-away"/><text y="3.5">?</text></svg>Unavailable</span><span data-says="theorem"><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-ax"/></svg>Axiom</span><span data-says="theorem"><svg viewBox="-10 -10 20 20"><circle r="7" class="lg-inf"/><text y="3.5">∴</text></svg>Inference</span><span data-says="theorem"><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-contra"/><text y="3.5">⊥</text></svg>Contradiction</span></div>
        <div class="map-select" hidden></div>`;
    const world = map.querySelector<HTMLElement>('.map-world')!;
    const blobs = map.querySelector<SVGElement>('.map-blobs')!;
    const things = map.querySelector<HTMLElement>('.map-things')!;
    const legend = map.querySelector<HTMLElement>('.map-legend')!;
    const band = map.querySelector<HTMLElement>('.map-select')!;
    const paths = [...map.querySelectorAll('path')].filter((p) => p.parentElement!.matches('.map-lines'));

    const layout = remembered();
    /** Where everything is going, and where what isn't a theorem is now: `f` is how far open. */
    let places = new Map<Key, Place>();
    let now = new Map<Key, Spot & { f: number }>();
    let links: Arrow[] = [];
    const drawn = new Map<Key, Drawing>();
    /** Theorems not drawn yet. */
    let waiting: Place[] = [];
    /** What stands out, while anything does. */
    let bright: ReadonlySet<Key> | null = null;
    let strong = new Set<Arrow>();

    // ---------- The view ----------

    const cam = { x: 0, y: 0, s: 1 };
    /** Where the view is going, while it is. */
    let goal: typeof cam | null = null;
    /** Where the view was before it went to what was opened, and what was open then: until somebody moves it. */
    let back: { open: string; cam: typeof cam; framed: boolean }[] = [];
    /** Nobody moved the view since it was framed: then it is framed again when the window changes. */
    let framed = true;
    /** The size it was framed for: the window can change while a phone shows the tree. */
    let fitted = { w: 0, h: 0 };
    /** There was no room to draw in: a hidden map is drawn once it shows. */
    let stale = true;
    /** What reveal() asked for while there was no room. */
    let later: Key[] | null = null;
    /** What was picked when it was last drawn. */
    let looked: Key | null = null;
    let size = { w: 0, h: 0 };
    let gliding = 0;
    let moving = 0;

    let nameSize = 1;
    /** Only what is in a title: thousands of theorems would take a while. */
    function enlarge(head: HTMLElement) {
        head.style.setProperty('--larger', `${nameSize}`);
        head.classList.toggle('far', nameSize > 1.1);
    }
    const look = () => {
        world.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.s})`;
        // From far off, names are drawn larger, and what is under them not at all: they stay readable.
        const larger = Math.round(Math.min(1.45, Math.max(1, 0.85 / cam.s)) * 20) / 20;
        if (larger === nameSize) return;
        nameSize = larger;
        for (const d of drawn.values()) if (d.head) enlarge(d.head);
    };
    function glide(to: typeof cam) {
        cancelAnimationFrame(gliding);
        goal = to;
        const from = { ...cam };
        const start = performance.now();
        const step = (t: number) => {
            const f = still.matches ? 1 : ease((t - start) / MOVE);
            for (const k of ['x', 'y', 's'] as const) cam[k] = from[k] + (to[k] - from[k]) * f;
            look();
            if (f < 1) gliding = requestAnimationFrame(step);
            else goal = null;
        };
        step(start);
    }
    function boundsOf(keys: Key[]) {
        const rs = keys.map((k) => places.get(k)).filter((r) => !!r);
        if (!rs.length) return null;
        const x = Math.min(...rs.map((r) => r.x + r.room.x0)),
            y = Math.min(...rs.map((r) => r.y + r.room.y0));
        const w = Math.max(...rs.map((r) => r.x + r.room.x1)) - x,
            h = Math.max(...rs.map((r) => r.y + r.room.y1)) - y;
        return { x, y, w, h };
    }
    /**
     * Shows all of these, no larger than `most`; if they'd be smaller than `least`, from their top left. `gently`: no
     * further than it takes to see them; with `whole`, it may also go further off for that.
     */
    function frame(
        keys: Key[],
        least: number,
        { most = 1, gently = false, whole = false, now: atOnce = false, high = false } = {},
    ) {
        const all = boundsOf(keys);
        if (!all || !size.w) return;
        const { x, y, w, h } = all;
        const H = clearHeight();
        const W = clearWidth();
        if (gently && cam.s >= least) {
            const [left, top] = [x * cam.s + cam.x, y * cam.s + cam.y];
            const [wide, tall] = [w * cam.s, h * cam.s];
            if (left >= 0 && top >= 0 && left + wide <= W && top + tall <= H) return;
            // Of what is partly in view, no further than it takes to see the rest.
            const seen = left < size.w && top < size.h && left + wide > 0 && top + tall > 0;
            if (!whole && seen && wide <= W - 32 && tall <= H - 32) {
                const into = (at: number, long: number, room: number) =>
                    Math.max(16 - at, 0) + Math.min(room - 16 - at - long, 0);
                return glide({ s: cam.s, x: cam.x + into(left, wide, W), y: cam.y + into(top, tall, H) });
            }
        }
        const fit = Math.min((W - 56) / w, (H - 56) / h);
        const s = Math.max(least, Math.min(most, fit));
        const at = (room: number, long: number, from: number, middle = false) =>
            (middle || long * s <= room - 10 ? (room - long * s) / 2 : 20) - from * s;
        // Of one thing too large, its name, which is in the middle at the top.
        const to = { s, x: at(W, w, x, keys.length === 1), y: at(high ? H * 0.6 : H, h, y) };
        if (!atOnce) return glide(to);
        cancelAnimationFrame(gliding);
        Object.assign(cam, to);
        goal = null;
        look();
    }
    /** Whether there is room for all of these, with their names, large enough to read. */
    function fits(...keys: Key[]): boolean {
        const all = boundsOf(keys)!;
        return all.w * READABLE <= clearWidth() - 10 && all.h * READABLE <= clearHeight() - 10;
    }
    /** How much of the map is above the pop-up: on a phone, that is over its lower part. */
    function clearHeight(): number {
        const top = map.getBoundingClientRect().top;
        const panel = panelRect();
        if (!narrow.matches) return panel && isLow(panel) ? panel.top - top : size.h;
        const pops = [...document.querySelectorAll('#side, #mside, #pside, #mapside')]
            .map((e) => e.getBoundingClientRect())
            .filter((r) => r.height);
        return Math.max(90, Math.min(size.h, ...pops.map((r) => r.top - top)));
    }
    /** The panel about a module everywhere stays at the right, or along the bottom if there is little room. */
    function panelRect(): DOMRect | null {
        const r = narrow.matches ? null : document.querySelector('#mapside')?.getBoundingClientRect();
        return r?.width ? r : null;
    }
    const isLow = (panel: DOMRect) => panel.top - map.getBoundingClientRect().top > size.h * 0.3;
    /** How much of the map is left of it. */
    function clearWidth(): number {
        const panel = panelRect();
        return panel && !isLow(panel) ? Math.min(size.w, panel.left - map.getBoundingClientRect().left) : size.w;
    }
    const allPackages = () => [...places.values()].filter((p) => !p.up).map((p) => p.key);
    function fitAll(now = false, gently = false) {
        framed = true;
        fitted = size;
        // With too much to show and still read it, the draft worked in, and as much as there is room for round it. On a
        // phone that is where no pop-up covers it.
        const all = boundsOf(allPackages());
        // To see all of it, theorems may be a little smaller than reading them takes: packages' names stay large.
        const low = narrow.matches ? 0.62 : 0.42;
        const draft = allPackages().find((k) => places.get(k)!.pkg.current);
        if (all && draft && Math.min((size.w - 56) / all.w, (size.h - 56) / all.h) < low)
            return frame([draft], narrow.matches ? low : READABLE, {
                now,
                gently,
                most: narrow.matches ? low : READABLE,
                high: narrow.matches,
            });
        // Few things are shown larger: the window is theirs. Until the node answers, its packages may still come.
        frame(allPackages(), low, { now, gently, most: app.session.node ? 1.35 : 1 });
    }
    /** Somebody moved the view: it stays as they left it. */
    function taken() {
        cancelAnimationFrame(gliding);
        framed = false;
        back = [];
        goal = null;
    }
    let resting = 0;
    /** While the view moves it is only moved, and drawn sharp again once it rests. */
    function onTheMove() {
        world.classList.add('moving');
        clearTimeout(resting);
        resting = window.setTimeout(() => world.classList.remove('moving'), 160);
    }
    function zoom(by: number, cx: number, cy: number) {
        taken();
        onTheMove();
        const s = Math.min(2.5, Math.max(0.08, cam.s * by));
        cam.x = cx - ((cx - cam.x) * s) / cam.s;
        cam.y = cy - ((cy - cam.y) * s) / cam.s;
        cam.s = s;
        look();
    }

    // ---------- What is in it ----------

    function toggleHtml(p: Place, name: string) {
        const what = p.open ? 'Collapse' : 'Expand';
        return `<button type="button" class="map-toggle" data-act="box-toggle" data-box="${esc(p.key)}" aria-expanded="${p.open}" aria-label="${what} ${esc(name)}" title="${what}"><span>${p.open ? '▾' : '▸'}</span></button>`;
    }
    function packageHead(p: Place) {
        const { pkg, open } = p;
        const name = pkg.title;
        const count = isAway(pkg)
            ? pkg.here.k === 'fetching'
                ? '…'
                : '?'
            : pkg.lost || pkg.problem
              ? '!'
              : pkg.read.k === 'ok'
                ? pkg.count
                : pkg.read.k === 'bad'
                  ? '!'
                  : '?';
        const cid = !pkg.draft ? ' class="cid"' : '';
        return faceHtml(
            p,
            name,
            open ? '' : String(count),
            `<b${cid}>${esc(name)}</b>${open ? '' : `<small>${esc(underName(pkg))}</small>`}${pkg.here.k === 'unavailable' ? `<small>${esc(pkg.here.reason)}</small>` : ''}`,
        );
    }
    function moduleHead(p: Place) {
        const m = p.module!;
        return faceHtml(p, m.name, p.open ? '' : String(countOf(m, p.pkg)), `<b>${esc(nameIn(m))}</b>`);
    }
    function faceHtml(p: Place, name: string, count: string, who: string) {
        return (
            // There is nothing to open in what isn't here.
            (isAway(p.pkg) ? '' : toggleHtml(p, name)) +
            `<button type="button" class="map-face" data-act="box-pick" data-box="${esc(p.key)}">${p.open ? '' : `<span class="map-count">${count}</span>`}<span class="map-who">${who}</span></button>`
        );
    }
    /** What an open box says besides what is in it. */
    function noteOf({ pkg, module, open }: Place): string {
        if (!open) return '';
        if (module) {
            if (!moduleHasNote(module, pkg)) return '';
            if (!module.count && pkg.read.k === 'ok') return 'No theorems yet.';
        }
        if (pkg.lost) return esc(pkg.lost);
        if (pkg.problem) return reasonHtml({ k: 'broken', message: pkg.problem });
        if (module) {
            // Its package's own note, round it, has the button.
            if (pkg.read.k === 'ok') return "Doesn't check";
            return reasonHtml(pkg.read.k === 'bad' ? { ...pkg.read, k: 'broken' } : pkg.read);
        }
        return hasNote(pkg)
            ? readLine(pkg.read, app.session.cidOf(pkg.pkg))
            : pkg.modules.length
              ? ''
              : 'Empty. No modules yet.';
    }
    const put = (el: HTMLElement, { x, y }: Spot) => {
        el.style.transform = `translate(${x}px,${y}px)`;
    };

    function drawBox(p: Place) {
        let d = drawn.get(p.key);
        if (!d) {
            const el = document.createElement('div');
            el.className = `map-box ${p.module ? 'a-module' : 'a-package'}`;
            el.dataset.key = p.key;
            el.innerHTML =
                '<div class="map-head"></div><div class="map-note" hidden></div><div class="map-inside"></div>';
            const [head, , inside] = [...el.children] as HTMLElement[];
            const blob = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            blobs.append(blob);
            let halo: SVGCircleElement | undefined;
            if (!p.up) blob.before((halo = document.createElementNS('http://www.w3.org/2000/svg', 'circle')));
            d = { up: p.up, el, said: '', face: el, head: head!, inside: inside!, blob, halo };
            enlarge(head!);
            drawn.set(p.key, d);
            (p.up ? drawn.get(p.up)!.inside! : things).append(el);
        }
        const { el, head } = d;
        const { room, r } = p;
        for (const e of [el, d.blob!]) e.style.setProperty('--c', p.pkg.color);
        el.style.setProperty('--r', `${r}px`);
        // It is as large as what it takes up, and what is in it is placed from its middle.
        el.style.setProperty('--x', `${-room.x0}px`);
        el.style.setProperty('--y', `${-room.y0}px`);
        el.style.width = `${room.x1 - room.x0}px`;
        el.style.height = `${room.y1 - room.y0}px`;
        d.blob!.setAttribute('r', p.open ? `${r}` : '0');
        d.halo?.setAttribute('r', p.open && glows(p.pkg) ? `${r}` : '0');
        d.halo?.setAttribute('class', 'map-halo');
        el.style.setProperty('--note', `${p.note ?? 0}px`);
        d.blob!.setAttribute(
            'class',
            `map-blob ${p.module ? 'of-module' : 'of-package'}${p.pkg.draft ? ' draft' : ''}${p.pkg.current ? ' current' : ''}`,
        );
        el.classList.toggle('open', p.open);
        el.classList.toggle('draft', p.pkg.draft);
        el.classList.toggle('current', p.pkg.current);
        el.classList.toggle('unread', p.pkg.read.k !== 'ok');
        el.classList.toggle('unpinned', glows(p.pkg));
        el.classList.toggle('away', isAway(p.pkg));
        el.classList.toggle('unavailable', p.pkg.here.k === 'unavailable');
        el.classList.toggle('hollow', !(p.module ? countOf(p.module, p.pkg) : p.pkg.count));
        el.classList.toggle('broken', !!(p.pkg.lost || p.pkg.problem));
        const html = p.module ? moduleHead(p) : packageHead(p);
        if (html !== d.said) {
            // The keyboard stays on the same button.
            const had = head!.contains(document.activeElement) ? document.activeElement!.className : '';
            head!.innerHTML = html;
            d.said = html;
            d.face = head!.querySelector('.map-face')!;
            if (had) head!.querySelector<HTMLElement>(`.${had}`)?.focus({ preventScroll: true });
        }
        const note = el.children[1] as HTMLElement;
        const says = noteOf(p);
        if (note.dataset.said !== says) {
            note.innerHTML = note.dataset.said = says;
            note.hidden = !says;
        }
    }
    function drawTheorem(p: Place): Drawing {
        const t = p.theorem!;
        const kind = t.contra ? 'contra' : t.axiom ? 'ax' : 'inf';
        let d = drawn.get(p.key);
        if (!d) {
            const el = document.createElement('button');
            el.type = 'button';
            el.dataset.act = 'box-pick';
            el.dataset.box = p.key;
            d = { up: p.up, el, said: '', face: el };
            drawn.set(p.key, d);
            drawn.get(p.up!)!.inside!.append(el);
        }
        const { el } = d;
        const said = `${kind} ${t.name}`;
        if (said !== d.said) {
            d.said = said;
            el.className = `map-th ${kind}`;
            el.setAttribute('aria-label', `${t.name}, ${t.contra ? 'contradiction' : t.axiom ? 'axiom' : 'inference'}`);
            el.innerHTML = `<i>${t.contra ? '⊥' : t.axiom ? '' : '∴'}</i><span>${esc(t.name)}</span>`;
        }
        // Tab goes to the first of a module, and the arrow keys from there.
        el.tabIndex = p.module!.theorems[0] === t ? 0 : -1;
        const up = places.get(p.up!)!;
        put(el, { x: p.x - up.x, y: p.y - up.y });
        lightUp(p.key, el);
        return d;
    }
    let filling = 0;
    /** Draws the theorems still to be drawn, some in each frame. */
    function fill() {
        cancelAnimationFrame(filling);
        for (const p of waiting.splice(0, AT_ONCE)) if (!drawn.has(p.key)) drawTheorem(p);
        if (waiting.length) filling = requestAnimationFrame(fill);
    }

    function draw() {
        // With no room there is nothing to see: the map is drawn once there is.
        measure();
        stale = !size.w || !size.h;
        if (stale) return;
        const first = !places.size;
        place();
        // What is in something else now is drawn afresh there, with all that is in it.
        const gone = new Set<Key>();
        for (const key of drawn.keys()) if (!places.has(key)) gone.add(key);
        for (const { key, up } of places.values())
            if (drawn.has(key) && (drawn.get(key)!.up !== up || (up && gone.has(up)))) gone.add(key);
        for (const key of gone) {
            const d = drawn.get(key)!;
            d.el.remove();
            d.blob?.remove();
            d.halo?.remove();
            drawn.delete(key);
        }
        light();
        waiting = [];
        for (const p of places.values()) {
            if (!p.theorem) drawBox(p);
            else if (drawn.has(p.key)) drawTheorem(p);
            else waiting.push(p);
        }
        // Those in view, or nearest to it, first.
        if (waiting.length > AT_ONCE) {
            const [cx, cy] = [(size.w / 2 - cam.x) / cam.s, (size.h / 2 - cam.y) / cam.s];
            const far = (p: Place) => Math.hypot(p.x - cx, p.y - cy);
            waiting = waiting
                .map((p) => [far(p), p] as const)
                .sort((a, b) => a[0] - b[0])
                .map(([, p]) => p);
        }
        fill();
        // It explains what there is to see, and no more.
        const all = [...places.values()];
        const says: Record<string, boolean> = {
            unpinned: all.some((p) => glows(p.pkg)),
            fetching: all.some((p) => p.pkg.here.k === 'fetching'),
            unavailable: all.some((p) => p.pkg.here.k === 'unavailable'),
            theorem: all.some((p) => p.theorem),
        };
        for (const e of legend.querySelectorAll<HTMLElement>('[data-says]')) e.hidden = !says[e.dataset.says!];
        legend.hidden = !Object.values(says).includes(true);
        for (const [key, d] of drawn) if (d.head) lightUp(key, d.el, d.blob, d.halo);
        // Until somebody moves it, or looks at something, the view shows everything there is.
        const more = allPackages().length !== many;
        many = allPackages().length;
        if (first) fitAll(true);
        else if (more && framed) fitAll(false, true);
        const opened = first ? [] : [...places.values()].filter((p) => p.open && now.has(p.key) && !openNow.has(p.key));
        const [was, is] = [openNow, openOf(places.values())].map((ks) => [...ks].sort().join(' '));
        settle(first ? SETTLE : MOVE, first);
        // What was opened comes near enough to read. Once it is closed, if nobody moved the view, it is as it was.
        if (opened.length) {
            // Nobody chose how near it is: then it may go further off, to show all of it.
            const whole = framed || back.length > 0;
            back.push({ open: was!, cam: { ...(goal ?? cam) }, framed });
            framed = false;
            const top = opened.find((p) => !p.up || !opened.some((q) => q.key === p.up))!;
            // With it, the whole map if there is room, so that no name beside it is cut. If not, with a module,
            // all of its package.
            const packages = allPackages();
            const all = whole && fits(...packages);
            frame(all ? packages : [top.up && fits(top.up) ? top.up : top.key], READABLE, {
                gently: true,
                whole,
            });
        } else if (was !== is) {
            const at = back.findIndex((b) => b.open === is);
            const [then] = at < 0 ? [] : back.splice(at);
            if (then) {
                framed = then.framed;
                glide(then.cam);
            }
        }
        // On a phone, what was picked comes out from under its pop-up.
        const key = state.picked?.k === 'one' ? state.picked.key : null;
        if (narrow.matches && key && key !== looked) later ??= [key];
        looked = key;
        if (later) {
            // What was clicked can be seen: the view comes no nearer for it.
            reveal(later, later.length === 1 && later[0] === key ? Math.min(cam.s, READABLE) : READABLE);
            later = null;
        }
    }
    /** How many packages there were when it was last drawn. */
    let many = 0;
    /** Where everything goes, and the arrows between. */
    function place(at?: ReadonlyMap<Key, Spot>) {
        places = layout.place(data.packages(), state.open, at);
        links = arrowsOf(places);
        if (!at) {
            bendClear(links, places);
            remember();
        }
    }
    let stored = '';
    function remember() {
        const at = JSON.stringify(
            Object.fromEntries(
                [...layout.base].map(([k, { x, y }]) => [
                    k,
                    [Math.round(x), Math.round(y), ...(layout.put.has(k) ? [1] : [])],
                ]),
            ),
        );
        if (at === stored) return;
        stored = at;
        try {
            localStorage.setItem(PLACES, at);
        } catch {
            // No room, or not allowed: it is laid out again next time, much the same.
        }
    }
    /** Where each is on the map, and how large, of its full size: of what is in something that grows, both change. */
    const real = new Map<Key, Spot & { s: number }>();
    /** Shows what isn't a theorem where it is now, `f` of the way to its place, and the arrows. */
    function show(ps: Place[], onTheWay = false) {
        for (const p of places.values()) {
            if (p.theorem) continue;
            const at = now.get(p.key)!,
                up = p.up && now.get(p.up),
                box = p.up && real.get(p.up);
            // What is in something that is still growing is as small as that is.
            real.set(
                p.key,
                up && box
                    ? { x: box.x + (at.x - up.x) * box.s, y: box.y + (at.y - up.y) * box.s, s: box.s * at.f }
                    : { x: at.x, y: at.y, s: at.f },
            );
        }
        for (const p of ps) {
            const at = now.get(p.key)!,
                up = p.up && now.get(p.up),
                d = drawn.get(p.key)!;
            put(d.el, up ? { x: at.x - up.x, y: at.y - up.y } : at);
            // The name goes up with the top of the circle.
            d.head!.style.transform = p.open && at.f < 1 ? `translateY(${p.r * (1 - at.f)}px)` : '';
            if (!p.open) continue;
            const { x, y, s } = real.get(p.key)!;
            for (const c of [d.blob, d.halo]) c?.setAttribute('transform', `translate(${x} ${y}) scale(${s})`);
            d.inside!.style.transform = at.f < 1 ? `scale(${at.f})` : '';
        }
        drawLinks(onTheWay);
    }
    /** Brings everything to its place, for all to see. What is new comes out of what it is in, or from nearer by. */
    function settle(ms: number, first = false) {
        cancelAnimationFrame(moving);
        const boxes = [...places.values()].filter((p) => !p.theorem);
        const was = now;
        now = new Map();
        const from = new Map<Key, Spot & { f: number }>();
        for (const p of boxes) {
            const a = was.get(p.key);
            const goal = p.up && places.get(p.up),
                up = p.up && from.get(p.up);
            const f =
                !p.open || (a && openNow.has(p.key)) || first
                    ? 1
                    : (p.module ? sizeOfModule(p.module, p.pkg) : sizeOf(p.pkg)) / p.r;
            const spread = first ? 0.55 : 1;
            const start =
                a ??
                (up && goal
                    ? { x: up.x + p.x - goal.x, y: up.y + p.y - goal.y }
                    : { x: p.x * spread, y: p.y * spread });
            from.set(p.key, { x: start.x, y: start.y, f });
        }
        openNow = openOf(boxes);
        const at = (p: Place, f: number) => {
            const a = from.get(p.key)!;
            return { x: a.x + (p.x - a.x) * f, y: a.y + (p.y - a.y) * f, f: a.f + (1 - a.f) * f };
        };
        const going = boxes.filter((p) => {
            const a = from.get(p.key)!;
            return Math.abs(a.x - p.x) + Math.abs(a.y - p.y) > 0.5 || a.f < 1;
        });
        // What is in something that moves, moves with it.
        const held = () => fingers.size > 0 && !dragged;
        const animate = (!still.matches || held()) && going.length > 0;
        for (const p of boxes) now.set(p.key, at(p, animate && going.includes(p) ? 0 : 1));
        look();
        show(boxes, animate);
        if (!animate) return;
        let start = performance.now();
        const step = (t: number) => {
            // Nothing moves from under a button while it is down, or the click would be lost.
            if (held()) start = t;
            const f = still.matches && !held() ? 1 : ease((t - start) / ms);
            for (const p of going) now.set(p.key, at(p, f));
            show(f < 1 ? going : boxes, f < 1);
            if (f < 1) moving = requestAnimationFrame(step);
        };
        moving = requestAnimationFrame(step);
    }
    /** What was open when it was last drawn. */
    let openNow = new Set<Key>();
    const openOf = (ps: Iterable<Place>) => new Set([...ps].filter((p) => p.open).map((p) => p.key));

    // ---------- Arrows ----------

    /** An end of an arrow: where it is, and how far its edge is from there. */
    function endOf(key: Key) {
        const p = places.get(key)!;
        if (p.theorem) {
            const [up, goal] = [real.get(p.up!)!, places.get(p.up!)!];
            return { x: up.x + (p.x - goal.x) * up.s, y: up.y + (p.y - goal.y) * up.s, edge: p.r * up.s, open: false };
        }
        const { x, y, s } = real.get(key)!;
        // A closed draft's ring is its edge.
        return { x, y, edge: (p.pkg.draft && !p.up && !p.open ? p.r + 7 : p.r) * s, open: p.open };
    }
    /** What each arrow was last drawn as, and between where. */
    const drawnAs = new WeakMap<Arrow, { at: [number, number, number, number]; line: string; head: string }>();
    /**
     * All arrows of one look are one path: thousands of them move as one. While things move and there are many, those
     * between theorems that move with them wait until they are there.
     */
    function drawLinks(onTheWay = false) {
        const fewer = onTheWay && links.length > 800;
        const lots = links.length > 1500;
        world.classList.toggle('lots', lots);
        const ends = new Map<Key, ReturnType<typeof endOf>>();
        const end = (key: Key) => ends.get(key) ?? ends.set(key, endOf(key)).get(key)!;
        const out = paths.map(() => [] as string[]);
        const n = (x: number) => Math.round(x * 10) / 10;
        for (const l of links) {
            const [a, b] = [end(l.from), end(l.to)];
            const box = l.from[0] !== 't' && l.to[0] !== 't';
            const look = bright ? (strong.has(l) ? 2 : 0) : 1;
            const say = (line: string, head: string) => {
                out[look * 3 + (box ? 0 : 1)]!.push(line);
                out[look * 3 + 2]!.push(head);
            };
            const was = drawnAs.get(l);
            if (was?.at[0] === a.x && was.at[1] === a.y && was.at[2] === b.x && was.at[3] === b.y) {
                say(was.line, was.head);
                continue;
            }
            if (fewer && !box) continue;
            const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const on = (t: number) => onCurve(a, b, l.bend, t);
            /** Where the curve comes out of an end, going from it. */
            const leave = (e: typeof a, from: number, to: number) => {
                if (!e.open) {
                    // So near its end the curve is all but straight.
                    const t = e.edge / (long * Math.sqrt(1 + 4 * l.bend * l.bend));
                    const p = on(from + (to - from) * t);
                    return from + (to - from) * Math.min(1, (t * e.edge) / Math.hypot(p.x - e.x, p.y - e.y));
                }
                let [x, y] = [from, to];
                for (let i = 0; i < 10; i++) {
                    const t = (x + y) / 2;
                    const p = on(t);
                    if (Math.hypot(p.x - e.x, p.y - e.y) < e.edge) x = t;
                    else y = t;
                }
                return y;
            };
            const f = leave(a, 0, 1),
                g = leave(b, 1, 0);
            if (g - f < 0.02) continue; // they touch: nothing between them to draw
            const [start, tip] = [on(f), on(g)];
            const head = Math.min((box ? 11 : 8) * nameSize, (g - f) * long * 0.7);
            const neck = on(Math.max(f, g - head / long));
            const [dx, dy] = [tip.x - neck.x, tip.y - neck.y];
            const d = Math.hypot(dx, dy) || 1;
            const [ux, uy] = [(dx / d) * head * 0.42, (dy / d) * head * 0.42];
            // The piece of the curve from `f` to the neck is a curve of the same kind.
            const h = Math.max(f, g - (head / long) * 0.8);
            const [c, e] = [on((f + h) / 2), on(h)];
            // Thousands of curves take long to draw: straight, they don't.
            const line = lots
                ? `M${n(start.x)} ${n(start.y)}L${n(e.x)} ${n(e.y)}`
                : `M${n(start.x)} ${n(start.y)}Q${n(2 * c.x - (start.x + e.x) / 2)} ${n(2 * c.y - (start.y + e.y) / 2)} ${n(e.x)} ${n(e.y)}`;
            const tri = `M${n(tip.x)} ${n(tip.y)}L${n(neck.x - uy)} ${n(neck.y + ux)}L${n(neck.x + uy)} ${n(neck.y - ux)}z`;
            drawnAs.set(l, { at: [a.x, a.y, b.x, b.y], line, head: tri });
            say(line, tri);
        }
        paths.forEach((p, i) => p.setAttribute('d', out[i]!.join('')));
    }

    // ---------- What stands out ----------

    const under = (key: Key, box: Key) => {
        for (let k: Key | undefined = key; k; k = places.get(k)?.up) if (k === box) return true;
        return false;
    };
    let sel = new Set<Key>();
    let held = new Set<Key>();
    /** What is picked stands out, with what it is tied to. The rest fades. */
    function light() {
        bright = data.lit();
        const { picked } = state;
        const drawnFor = (ks: Key[]) => new Set(ks.map((k) => standsFor(places, k)).filter((k) => !!k));
        const everywhere = picked?.k === 'everywhere' && data.modules().find((m) => m.name === picked.module);
        held = drawnFor(everywhere ? everywhere.holders.map((h) => h.key) : []);
        sel = drawnFor(picked?.k === 'one' ? [picked.key, ...state.also] : []);
        // Of theorems, all that leads to them and from them; of a box, what goes in and out of it.
        // Of a module wherever it is, none: what uses it has faded.
        const chain = picked?.k === 'one' && picked.key.startsWith('t:');
        strong = new Set(
            links.filter((l) =>
                chain
                    ? bright?.has(l.from) && bright.has(l.to)
                    : [...sel].some((k) => under(l.from, k) !== under(l.to, k)),
            ),
        );
    }
    function lightUp(key: Key, el: HTMLElement, blob?: SVGCircleElement, halo?: SVGCircleElement) {
        halo?.classList.toggle('dim', !!bright && !bright.has(key));
        blob?.classList.toggle('dim', !!bright && !bright.has(key));
        blob?.classList.toggle('sel', sel.has(key));
        blob?.classList.toggle('held', held.has(key));
        el.classList.toggle('dim', !!bright && !bright.has(key));
        el.classList.toggle('sel', sel.has(key));
        el.classList.toggle('held', held.has(key));
    }

    // ---------- The pointer ----------

    const keyAt = (e: Event) =>
        ((e.target as Element).closest?.<HTMLElement>('[data-box]')?.dataset.box ?? null) as Key | null;
    const spot = (e: MouseEvent) => {
        const r = map.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    /** The open circle the pointer is in, where nothing else is: of one in another, the inner. */
    const around = (at: Spot): Key | null =>
        [...places.values()].filter((p) => p.open && Math.hypot(at.x - p.x, at.y - p.y) < p.r).at(-1)?.key ?? null;
    /** Asks for the menu of what is there, or of nothing. */
    function menu(key: Key | null, x: number, y: number) {
        hideTip();
        act.menu(key, { x, y }, elementOf(key ?? undefined) ?? map);
    }
    const canOpen = (key: Key) => !isAway(places.get(key)!.pkg);
    /** How long a finger stays where it went down to ask for the menu, in milliseconds. */
    const LONG = 500;
    let pressing = 0;
    let pressed = false;
    function longPress(key: Key | null, x: number, y: number) {
        clearTimeout(pressing);
        // That finger picks and drags nothing any more.
        pressed = dragged = true;
        down = null;
        menu(key, x, y);
    }
    map.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const key = keyAt(e) ?? around(inWorld(spot(e)));
        if (!fingers.size) menu(key, e.clientX, e.clientY);
        else if (!dragged) longPress(key, e.clientX, e.clientY);
    });
    const fingers = new Map<number, { x: number; y: number }>();
    /** Where the pointer went down, until it has gone far enough to be a drag. */
    let down: { x: number; y: number; select: boolean; key: Key | null } | null = null;
    /** What is being dragged, where from, and where the packages were then. */
    let pulled: { key: Key; off: Spot; was: Map<Key, Spot>; at?: Map<Key, Spot> } | null = null;
    let dragged = false;
    let lastWheel = -Infinity;
    function wheel(e: WheelEvent) {
        e.preventDefault();
        lastWheel = e.timeStamp;
        hideTip();
        const { x, y } = spot(e);
        zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), x, y);
    }
    map.addEventListener('wheel', wheel, { passive: false });
    map.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        if (!fingers.size) {
            dragged = false;
            down = { ...spot(e), select: e.shiftKey, key: keyAt(e) };
        }
        fingers.set(e.pointerId, spot(e));
        clearTimeout(pressing);
        if (e.pointerType !== 'touch' || fingers.size > 1) return;
        const { clientX: x, clientY: y } = e;
        const key = keyAt(e) ?? around(inWorld(spot(e)));
        pressing = window.setTimeout(() => longPress(key, x, y), LONG);
    });
    map.addEventListener('pointermove', (e) => {
        const was = fingers.get(e.pointerId);
        if (!was || !down) return;
        const at = spot(e);
        if (!dragged) {
            if (Math.hypot(at.x - down.x, at.y - down.y) < 5) return;
            dragged = true;
            clearTimeout(pressing);
            map.setPointerCapture(e.pointerId);
            map.classList.add(down.select ? 'selecting' : 'panning');
            hideTip();
            if (!down.select && down.key && places.has(down.key)) pull(down.key, down);
        }
        if (down.select) {
            band.hidden = false;
            band.style.cssText = `left:${Math.min(at.x, down.x)}px;top:${Math.min(at.y, down.y)}px;width:${Math.abs(at.x - down.x)}px;height:${Math.abs(at.y - down.y)}px`;
            return;
        }
        if (pulled && fingers.size === 1) {
            fingers.set(e.pointerId, at);
            return tug(at);
        }
        const [a, b] = [...fingers.values()];
        fingers.set(e.pointerId, at);
        if (b) {
            const [c, d] = [...fingers.values()];
            const apart = (p: typeof at, q: typeof at) => Math.hypot(p.x - q.x, p.y - q.y) || 1;
            return zoom(apart(c!, d!) / apart(a!, b), (c!.x + d!.x) / 2, (c!.y + d!.y) / 2);
        }
        taken();
        onTheMove();
        cam.x += at.x - was.x;
        cam.y += at.y - was.y;
        look();
    });
    const inWorld = ({ x, y }: Spot): Spot => ({ x: (x - cam.x) / cam.s, y: (y - cam.y) / cam.s });
    function pull(key: Key, from: Spot) {
        cancelAnimationFrame(moving);
        cancelAnimationFrame(gliding);
        for (const p of places.values()) if (!p.theorem) now.set(p.key, { x: p.x, y: p.y, f: 1 });
        const p = places.get(key)!,
            at = inWorld(from);
        const was = new Map([...places.values()].filter((q) => !q.up).map((q) => [q.key, { x: q.x, y: q.y }]));
        pulled = { key, off: { x: at.x - p.x, y: at.y - p.y }, was };
        taken();
    }
    /** What is dragged goes with the pointer, and what is linked to it some of the way. */
    function tug(pointer: Spot) {
        const { key, off, was } = pulled!;
        const p = places.get(key)!,
            at = inWorld(pointer);
        const to = { x: at.x - off.x, y: at.y - off.y };
        const beside = [...places.values()].filter((q) => q.up === p.up);
        // Between closed packages, and between what is open, by the packages the arrows go between.
        const top = (k: Key) => pkgKey(parseKey(k).pkg);
        const arrows = p.up ? links : links.map((l) => ({ ...l, from: top(l.from), to: top(l.to) }));
        if (p.up) layout.moveInside(key, { x: to.x - p.x, y: to.y - p.y }, beside, arrows);
        else pulled!.at = layout.drag(key, to, beside, arrows);
        place(pulled!.at ?? was);
        for (const q of places.values()) {
            if (q.theorem) {
                if (under(key, q.up!) && drawn.has(q.key)) drawTheorem(q);
            } else {
                now.set(q.key, { x: q.x, y: q.y, f: 1 });
                if (q.open) drawBox(q);
            }
        }
        show(
            [...places.values()].filter((q) => !q.theorem),
            true,
        );
    }
    function letGo() {
        if (!pulled) return;
        if (pulled.at) layout.drop(pulled.key, pulled.was, pulled.at);
        pulled = null;
        place();
        for (const q of places.values()) if (!q.theorem) drawBox(q);
        light();
        settle(MOVE);
    }
    const up = (e: PointerEvent) => {
        if (!fingers.delete(e.pointerId) || fingers.size) return;
        clearTimeout(pressing);
        map.classList.remove('panning', 'selecting');
        letGo();
        if (!band.hidden && down && e.type === 'pointerup') {
            const at = spot(e);
            const [x1, x2] = [at.x, down.x].sort((a, b) => a - b).map((x) => (x - cam.x) / cam.s);
            const [y1, y2] = [at.y, down.y].sort((a, b) => a - b).map((y) => (y - cam.y) / cam.s);
            const inIt = [...places.values()].filter((p) => {
                const { x, y } = p;
                return p.theorem && x >= x1! && x <= x2! && y >= y1! && y <= y2!;
            });
            if (inIt.length)
                act.pickAlso(
                    inIt.map((p) => p.key),
                    true,
                );
        }
        band.hidden = true;
        down = null;
        // The click that ends a drag comes right after it, if at all.
        setTimeout(() => (dragged = false), pressed ? 300 : 0);
        pressed = false;
    };
    map.addEventListener('pointerup', up);
    map.addEventListener('pointercancel', up);
    map.addEventListener(
        'click',
        (e) => {
            if (!dragged) return;
            dragged = false;
            e.stopPropagation();
            e.preventDefault();
        },
        true,
    );
    /** Whether this adds to what is picked, instead of picking anew. */
    const adds = (e: MouseEvent | KeyboardEvent) => e.shiftKey || e.ctrlKey || e.metaKey;
    // A box's buttons and a theorem say what they do (data-act), and the window does it. The rest is here.
    map.addEventListener('click', (e) => {
        const key = keyAt(e);
        hideTip();
        if (!key) {
            // A note's buttons do what they say. With a key held, to add to what is picked, a miss drops nothing.
            if (!adds(e) && !(e.target as Element).closest('button, a, .map-note') && state.picked) act.pick(null);
        } else if (places.get(key)?.theorem && adds(e)) {
            e.stopPropagation();
            act.pickAlso([key]);
        }
    });
    map.addEventListener('dblclick', (e) => {
        const key = keyAt(e);
        if (key) {
            if ((e.target as Element).closest('.map-face') && canOpen(key)) act.toggle(key);
        } else if (!(e.target as Element).closest('button, a, .map-note')) fitAll();
    });

    // ---------- The keyboard ----------

    const focus = (key: Key | undefined) => elementOf(key)?.focus({ preventScroll: true });
    map.addEventListener('keydown', (e) => {
        const key = keyAt(e);
        if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
            e.preventDefault();
            if (e.repeat) return;
            // Some systems ask for it themselves too, as the key goes down or up.
            const again = new AbortController();
            const stop = (e: Event) => {
                e.preventDefault();
                e.stopPropagation();
            };
            window.addEventListener('contextmenu', stop, { capture: true, signal: again.signal });
            window.addEventListener('keyup', () => setTimeout(() => again.abort(), 50), { once: true });
            const { left, top, width, height } = (elementOf(key ?? undefined) ?? map).getBoundingClientRect();
            return key ? menu(key, left, top + height) : menu(null, left + width / 2, top + height / 2);
        }
        const p = key && places.get(key);
        if (!p) return;
        // Not every browser makes a click of Enter with a key held.
        if (p.theorem && adds(e) && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            if (!e.repeat) act.pickAlso([key]);
            return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const step = (by: number) => {
            const beside = [...places.values()].filter((q) => q.up === p.up);
            return beside[beside.findIndex((q) => q.key === p.key) + by]?.key;
        };
        const keys: Record<string, () => void> = {
            ArrowRight: () => {
                if (p.theorem) focus(step(1));
                else if (!p.open) {
                    if (canOpen(p.key)) act.toggle(p.key, true);
                } else focus([...places.values()].find((q) => q.up === p.key)?.key);
            },
            ArrowLeft: () => {
                if (p.open) act.toggle(p.key, false);
                else focus(p.up);
            },
            ArrowDown: () => focus(step(1)),
            ArrowUp: () => focus(step(-1)),
        };
        if (!keys[e.key]) return;
        e.preventDefault();
        keys[e.key]!();
    });
    // What the keyboard goes to is in view: by moving the view, never by scrolling what is under it.
    map.addEventListener('scroll', () => map.scrollTo(0, 0));
    map.addEventListener('focusin', (e) => {
        const key = keyAt(e);
        if (!key || !(e.target as Element).matches(':focus-visible')) return;
        const p = places.get(key)!;
        // Of what is open, its name.
        const { x0, x1, y0, y1 } = p.room;
        const r = p.open ? { x: (x0 + x1) / 2 - 100, y: y0, w: 200, h: 30 } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        const [x, y] = [(p.x + r.x) * cam.s + cam.x, (p.y + r.y) * cam.s + cam.y];
        const into = (at: number, long: number, room: number) =>
            at < 8 ? 24 - at : at + long > room - 8 ? Math.max(24 - at, room - 24 - at - long) : 0;
        const [dx, dy] = [into(x, r.w * cam.s, size.w), into(y, r.h * cam.s, size.h)];
        if (dx || dy) glide({ s: cam.s, x: cam.x + dx, y: cam.y + dy });
    });

    // ---------- The tooltip ----------

    const tip = $('tip');
    const hideTip = () => (tip.hidden = true);
    function tipOf({ pkg, module, theorem }: Place): string {
        const where = (p: PackageBox) => esc(p.title);
        if (theorem) {
            const kind = theorem.contra ? 'Contradiction' : theorem.axiom ? 'Axiom' : '∴ Inference';
            const { form } = app.state;
            const writing = form?.mode === 'new' || form?.mode === 'edit';
            return `<b>${reading(theorem.prop)}</b>${theorem.desc ? `<p>${esc(theorem.desc)}</p>` : ''}<small>${kind} · ${esc(module!.name)}.${esc(theorem.name)} · in ${where(pkg)}</small>${writing ? '<em>Click to use it in the proof</em>' : ''}`;
        }
        if (module)
            return `<b>${esc(module.name)}</b><small>${plural(countOf(module, pkg))} · in ${where(pkg)}</small>`;
        if (isAway(pkg))
            return `<b>${esc(app.session.cidOf(pkg.pkg))}</b><small>${esc(underName(pkg))}${pkg.here.k === 'unavailable' ? `: ${esc(pkg.here.reason)}` : ''}</small>`;
        const holds = pkg.modules.map((m) => m.name);
        const more = holds.length > 12 ? ` and ${holds.length - 12} more` : '';
        return `<b>${esc(pkg.draft ? pkg.pkg : app.session.cidOf(pkg.pkg))}</b><small>Holds ${esc(holds.slice(0, 12).join(', ') || 'no modules')}${more} · ${plural(pkg.count)}${pkg.draft ? ' · not published' : pkg.pinned === false ? ' · not pinned' : ''}</small>`;
    }
    map.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch' || dragged) return;
        const key = keyAt(e);
        const p = key && !(e.target as Element).closest('.map-toggle') && places.get(key);
        // What has a pop-up open says it there.
        if (!p || (state.picked?.k === 'one' && state.picked.key === key)) return hideTip();
        if (tip.hidden || tip.dataset.of !== key) tip.innerHTML = tipOf(p);
        tip.dataset.of = key;
        tip.hidden = false;
        const { offsetWidth: w, offsetHeight: h } = tip;
        tip.style.left = `${Math.max(8, Math.min(e.clientX + 14, innerWidth - w - 8))}px`;
        tip.style.top = `${e.clientY + 16 + h > innerHeight ? e.clientY - h - 12 : e.clientY + 16}px`;
    });
    map.addEventListener('pointerleave', hideTip);

    // ---------- For the page ----------

    function measure() {
        size = { w: map.clientWidth, h: map.clientHeight };
    }
    new ResizeObserver(() => {
        measure();
        if (!size.w || !size.h) return hideTip();
        if (stale) draw();
        else if (framed && (fitted.w !== size.w || fitted.h !== size.h)) fitAll(true);
    }).observe(map);

    function elementOf(key: Key | undefined): HTMLElement | null {
        const p = key && places.get(key);
        if (!p) return null;
        return p.theorem ? drawTheorem(p).el : (drawn.get(key)?.face ?? null);
    }
    function reveal(keys: Key[], near = READABLE) {
        if (stale) {
            later = keys;
            return;
        }
        let ks = [...new Set(keys.map((k) => standsFor(places, k)))].filter((k) => !!k);
        if (!ks.length) return;
        // One module in several packages: with the names of the packages.
        if (ks.length > 1) ks = [...new Set(ks.map((k) => places.get(k)?.up ?? k))];
        framed = false;
        const to = () => frame(ks, ks.length > 1 ? SEVERAL : near, { gently: true });
        // What comes up over the map is there only after this: on a phone any pop-up, elsewhere the panel at the right.
        if (narrow.matches || document.querySelector('#mapside')?.childElementCount) requestAnimationFrame(to);
        else to();
    }
    return {
        draw,
        elementOf,
        reveal,
        refit() {
            framed = true;
            if (!stale) fitAll();
        },
        wheel,
        get lastWheel() {
            return lastWheel;
        },
    };
}
