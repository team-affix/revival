// The map: packages, the modules in them and the theorems in those, as boxes inside boxes that open where they are.
// Where things go is layout.ts's; what is open and picked is page.ts's. Panning and zooming never open anything.
import { esc, $ } from '../ui/html';
import { reading } from '../ui/words';
import { readLine } from '../packages/words';
import { type Arrow, arrowsOf, hasNote, MapLayout, standsFor, titleHeight, type Place, type Rect } from './layout';
import type { Graph, Key, MapContext, PackageBox } from './types';

const still = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 720px)');
const coarse = matchMedia('(pointer: coarse)');

/** How long boxes and the view take to get where they go, in milliseconds. */
const MOVE = 320;
/** Of a large module, the theorems drawn at once, and then in each frame: none keeps the window waiting. */
const AT_ONCE = 400;
/** The mark of a theorem: where its arrows end. `y` is from the top of its place, and `name` from there to under its name. */
const MARK = { y: 14, r: 13, name: 30 };
/** Below this zoom names can't be read. */
const READABLE = 0.5;
const least = () => (narrow.matches ? 0.62 : READABLE);
const ease = (f: number) => 1 - (1 - Math.min(1, Math.max(0, f))) ** 3;
const plural = (n: number) => `${n} theorem${n === 1 ? '' : 's'}`;

/** A box, or a theorem, as it is drawn. */
interface Drawing {
    el: HTMLElement;
    /** What its title was drawn from: drawn again only when that changes. */
    said: string;
    /** What a click picks, and what has the keyboard. */
    face: HTMLElement;
    /** Only a box: where its title is, and what is in it. */
    head?: HTMLElement;
    inside?: HTMLElement;
}

export function createMapGraph({ app, state, data, act }: MapContext): Graph {
    const map = $('map');
    map.innerHTML = `<div class="map-world"><svg class="map-lines" aria-hidden="true">${['dim', '', 'hl']
        .map((c) => `<path class="map-line box ${c}"/><path class="map-line ${c}"/><path class="map-arrow ${c}"/>`)
        .join('')}</svg><div class="map-things"></div></div>
        <div class="legend map-legend" hidden><span><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-ax"/></svg>Axiom</span><span><svg viewBox="-10 -10 20 20"><circle r="7" class="lg-inf"/><text y="3.5">∴</text></svg>Inference</span><span><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-contra"/><text y="3.5">⊥</text></svg>Contradiction</span></div>
        <div class="map-select" hidden></div>`;
    const world = map.querySelector<HTMLElement>('.map-world')!;
    const things = map.querySelector<HTMLElement>('.map-things')!;
    const legend = map.querySelector<HTMLElement>('.map-legend')!;
    const band = map.querySelector<HTMLElement>('.map-select')!;
    const paths = [...map.querySelectorAll('path')].filter((p) => p.parentElement!.matches('.map-lines'));

    const layout = new MapLayout();
    /** Where everything is going, and where the boxes that are on their way are now. */
    let places = new Map<Key, Place>();
    let now = new Map<Key, Rect>();
    let links: Arrow[] = [];
    const drawn = new Map<Key, Drawing>();
    /** Theorems not drawn yet. */
    let waiting: Place[] = [];
    /** What stands out, while anything does. */
    let bright: ReadonlySet<Key> | null = null;
    let strong = new Set<Arrow>();

    // ---------- The view ----------

    const cam = { x: 0, y: 0, s: 1 };
    /** Nobody moved the view since it was framed: then it is framed again when the window changes. */
    let framed = true;
    /** The size it was framed for: the window can change while the cards are shown. */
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

    const look = () => {
        world.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.s})`;
    };
    function glide(to: typeof cam) {
        cancelAnimationFrame(gliding);
        const from = { ...cam };
        const start = performance.now();
        const step = (t: number) => {
            const f = still.matches ? 1 : ease((t - start) / MOVE);
            for (const k of ['x', 'y', 's'] as const) cam[k] = from[k] + (to[k] - from[k]) * f;
            look();
            if (f < 1) gliding = requestAnimationFrame(step);
        };
        step(start);
    }
    /**
     * Shows all of these, no larger than `most`; if they'd be smaller than `least`, from their top left. Or from there
     * however few they are, in the `corner`.
     */
    function frame(keys: Key[], least: number, { most = 1, gently = false, now: atOnce = false, corner = false } = {}) {
        const rs = keys.map((k) => places.get(k)).filter((r) => !!r);
        if (!rs.length || !size.w) return;
        const x = Math.min(...rs.map((r) => r.x)),
            y = Math.min(...rs.map((r) => r.y)),
            w = Math.max(...rs.map((r) => r.x + r.w)) - x,
            h = Math.max(...rs.map((r) => r.y + r.h)) - y;
        const H = clearHeight();
        const W = clearWidth();
        if (gently && cam.s >= Math.min(least, READABLE)) {
            const [left, top] = [x * cam.s + cam.x, y * cam.s + cam.y];
            if (left >= 0 && top >= 0 && left + w * cam.s <= W && top + h * cam.s <= H) return;
        }
        const fit = Math.min((W - 48) / w, (H - 48) / h);
        const s = Math.max(least, Math.min(most, fit));
        const at = (room: number, long: number, from: number) =>
            (long * s <= room - 32 && !corner ? (room - long * s) / 2 : 20) - from * s;
        const to = { s, x: at(W, w, x), y: at(H, h, y) };
        if (!atOnce) return glide(to);
        cancelAnimationFrame(gliding);
        Object.assign(cam, to);
        look();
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
    function fitAll(now = false) {
        framed = true;
        fitted = size;
        // Until the node answers there is room left beside the drafts, where its packages will be: nothing moves then.
        frame(allPackages(), least(), { now, corner: state.all && !app.session.node });
    }
    /** Somebody moved the view: it stays as they left it. */
    function taken() {
        cancelAnimationFrame(gliding);
        framed = false;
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
        const what = p.open ? 'Close' : 'Open';
        return `<button type="button" class="map-toggle" data-act="box-toggle" data-box="${esc(p.key)}" aria-expanded="${p.open}" aria-label="${what} ${esc(name)}" title="${p.open ? 'Close it' : 'Open it here'}">${p.open ? '▾' : '▸'}</button>`;
    }
    function packageHead(p: Place) {
        const { pkg, open } = p;
        const name = pkg.nickname ?? pkg.title;
        const isCid = !pkg.draft && !pkg.nickname;
        const modules = pkg.modules.map((m) => m.name).join(', ') || 'No modules yet';
        const sub = pkg.lost
            ? "Its folder can't be read"
            : pkg.problem
              ? "Doesn't check"
              : pkg.read.k !== 'ok'
                ? "Can't be read yet"
                : pkg.nickname
                  ? `${pkg.title} · ${modules}`
                  : modules;
        const count = pkg.lost || pkg.problem ? '!' : pkg.read.k === 'ok' ? pkg.count : '?';
        return (
            toggleHtml(p, name) +
            `<button type="button" class="map-face" data-act="box-pick" data-box="${esc(p.key)}">${open ? '' : `<span class="map-count">${count}</span>`}<span class="map-who"><b${isCid ? ' class="cid"' : ''}>${esc(name)}</b>${open ? (pkg.nickname ? `<small>${esc(pkg.title)}</small>` : '') : `<small>${esc(sub)}</small>`}</span></button>`
        );
    }
    function moduleHead(p: Place) {
        const m = p.module!;
        return (
            toggleHtml(p, m.name) +
            `<button type="button" class="map-face" data-act="box-pick" data-box="${esc(p.key)}">${p.open ? '' : `<span class="map-count">${m.count}</span>`}<span class="map-who"><b>${esc(m.name)}</b></span></button>`
        );
    }
    /** What an open box says besides what is in it. */
    function noteOf({ pkg, module, open }: Place): string {
        if (!open) return '';
        if (module) {
            if (module.theorems.length) return '';
            return module.count || pkg.read.k !== 'ok' ? "Its theorems can't be read yet." : 'No theorems yet.';
        }
        if (pkg.lost) return `Its folder can't be read. ${esc(pkg.lost)}`;
        if (pkg.problem) return `Doesn't check: ${esc(pkg.problem)}`;
        return hasNote(pkg)
            ? readLine(pkg.read, app.session.cidOf(pkg.pkg))
            : pkg.modules.length
              ? ''
              : 'No modules yet.';
    }
    const inBox = (p: Place): Rect => {
        const up = p.up && places.get(p.up);
        return up ? { ...p, x: p.x - up.x, y: p.y - up.y } : p;
    };
    const put = (el: HTMLElement, { x, y, w, h }: Rect) => {
        el.style.transform = `translate(${x}px,${y}px)`;
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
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
            d = { el, said: '', face: el, head: head!, inside: inside! };
            drawn.set(p.key, d);
            (p.up ? drawn.get(p.up)!.inside! : things).append(el);
        }
        const { el, head } = d;
        el.style.setProperty('--c', p.pkg.color);
        el.classList.toggle('open', p.open);
        el.classList.toggle('draft', p.pkg.draft);
        el.classList.toggle('current', p.pkg.current);
        el.classList.toggle('unread', p.pkg.read.k !== 'ok');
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
            d = { el, said: '', face: el };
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
        put(el, inBox(p));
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
        const was = now,
            before = places,
            first = !before.size;
        places = layout.place(data.packages(), state.open, coarse.matches || narrow.matches);
        links = arrowsOf(places);
        // What was opened or closed stays where it is on the screen, even if what was open before it pushes it away.
        const sized = [...places.values()].filter((p) => {
            const b = p.up ? undefined : before.get(p.key);
            return b && (b.w !== p.w || b.h !== p.h);
        });
        now = new Map([...was].filter(([k]) => places.has(k)));
        if (sized.length === 1) {
            const a = was.get(sized[0]!.key)!,
                b = sized[0]!;
            const [dx, dy] = [a.x - b.x, a.y - b.y];
            cam.x += dx * cam.s;
            cam.y += dy * cam.s;
            now = new Map([...now].map(([k, r]) => [k, { ...r, x: r.x - dx, y: r.y - dy }]));
        }
        for (const [key, d] of drawn)
            if (!places.has(key)) {
                d.el.remove();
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
            const far = (p: Place) => Math.hypot(p.x + p.w / 2 - cx, p.y - cy);
            waiting = waiting
                .map((p) => [far(p), p] as const)
                .sort((a, b) => a[0] - b[0])
                .map(([, p]) => p);
        }
        fill();
        legend.hidden = ![...places.values()].some((p) => p.theorem);
        for (const [key, d] of drawn) if (d.head) lightUp(key, d.el);
        if (first) {
            fitAll(true);
            settle(true);
        } else settle(false);
        // On a phone, what was picked comes out from under its pop-up.
        const key = state.picked?.k === 'one' ? state.picked.key : null;
        if (narrow.matches && key && key !== looked) later ??= [key];
        looked = key;
        if (later) {
            reveal(later);
            later = null;
        }
    }
    /** Brings every box to its place: at once, or for all to see. What is new comes out of the box it is in. */
    function settle(atOnce: boolean) {
        cancelAnimationFrame(moving);
        const boxes = [...places.values()].filter((p) => !p.theorem);
        const from = new Map<Key, Rect>();
        for (const p of boxes) {
            const a = now.get(p.key);
            const up = p.up && now.get(p.up);
            const goal = p.up && places.get(p.up);
            from.set(p.key, a ?? (up && goal ? { ...p, x: up.x + p.x - goal.x, y: up.y + p.y - goal.y } : p));
        }
        const going = boxes.filter((p) => {
            const a = from.get(p.key)!;
            return Math.abs(a.x - p.x) + Math.abs(a.y - p.y) + Math.abs(a.w - p.w) + Math.abs(a.h - p.h) > 0.5;
        });
        const at = (p: Place, f: number): Rect => {
            const a = from.get(p.key)!;
            const to = (k: keyof Rect) => a[k] + (p[k] - a[k]) * f;
            return f >= 1 ? { x: p.x, y: p.y, w: p.w, h: p.h } : { x: to('x'), y: to('y'), w: to('w'), h: to('h') };
        };
        const show = (ps: Place[], f: number) => {
            for (const p of ps) now.set(p.key, at(p, f));
            for (const p of ps) {
                const r = now.get(p.key)!,
                    up = p.up && now.get(p.up);
                put(drawn.get(p.key)!.el, up ? { ...r, x: r.x - up.x, y: r.y - up.y } : r);
            }
            drawLinks();
        };
        const animate = !atOnce && !still.matches && going.length > 0;
        world.classList.toggle('growing', animate);
        look();
        show(boxes, animate ? 0 : 1);
        if (!animate) return;
        const start = performance.now();
        const step = (t: number) => {
            const f = ease((t - start) / MOVE);
            show(f < 1 ? going : boxes, f);
            if (f < 1) moving = requestAnimationFrame(step);
            else world.classList.remove('growing');
        };
        moving = requestAnimationFrame(step);
    }

    // ---------- Arrows ----------

    /** All arrows of one look are one path: thousands of them move as one. */
    function drawLinks() {
        const ends = new Map<Key, { x: number; y: number; w: number; h: number; round: boolean }>();
        // Of a theorem, `w` is half its name's width.
        const end = (key: Key) => {
            let e = ends.get(key);
            if (e) return e;
            const p = places.get(key)!;
            if (p.theorem) {
                const up = now.get(p.up!)!,
                    goal = places.get(p.up!)!;
                const [x, y] = [up.x + p.x - goal.x, up.y + p.y - goal.y];
                e = {
                    x: x + p.w / 2,
                    y: y + MARK.y,
                    w: Math.min(p.w, p.theorem.name.length * 7 + 6) / 2,
                    h: MARK.r,
                    round: true,
                };
            } else {
                const r = now.get(key)!;
                e = { x: r.x + r.w / 2, y: r.y + r.h / 2, w: r.w / 2 + 2, h: r.h / 2 + 2, round: false };
            }
            ends.set(key, e);
            return e;
        };
        const out = paths.map(() => [] as string[]);
        const n = (x: number) => Math.round(x * 10) / 10;
        for (const l of links) {
            if (!places.has(l.from) || !places.has(l.to)) continue;
            const a = end(l.from),
                b = end(l.to);
            const [dx, dy] = [b.x - a.x, b.y - a.y];
            const long = Math.hypot(dx, dy) || 1;
            /** How much of the line is inside this end, leaving it by `dx` and `dy`. */
            const inside = (e: typeof a, dx: number, dy: number) => {
                if (!e.round) return Math.min(e.w / (Math.abs(dx) || 1e-6), e.h / (Math.abs(dy) || 1e-6));
                // Down from a mark, the name is in the way.
                const below = MARK.name / dy;
                return dy > MARK.name && Math.abs(dx * below) < e.w ? below : e.h / long;
            };
            const [f, g] = [inside(a, dx, dy), 1 - inside(b, -dx, -dy)];
            if (g <= f) continue; // they touch: nothing between them to draw
            const [x, y] = [a.x + dx * g, a.y + dy * g];
            const [ux, uy] = [dx / long, dy / long];
            const head = Math.min(8, (g - f) * long);
            const look = bright ? (strong.has(l) ? 2 : 0) : 1;
            const box = !a.round && !b.round;
            const [bx, by] = [x - ux * head, y - uy * head];
            out[look * 3 + (box ? 0 : 1)]!.push(`M${n(a.x + dx * f)} ${n(a.y + dy * f)}L${n(bx)} ${n(by)}`);
            out[look * 3 + 2]!.push(
                `M${n(x)} ${n(y)}L${n(bx - (uy * head) / 2)} ${n(by + (ux * head) / 2)}L${n(bx + (uy * head) / 2)} ${n(by - (ux * head) / 2)}z`,
            );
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
    function lightUp(key: Key, el: HTMLElement) {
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
    const fingers = new Map<number, { x: number; y: number }>();
    /** Where the pointer went down, until it has gone far enough to be a drag. */
    let down: { x: number; y: number; select: boolean } | null = null;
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
            down = { ...spot(e), select: e.shiftKey };
        }
        fingers.set(e.pointerId, spot(e));
    });
    map.addEventListener('pointermove', (e) => {
        const was = fingers.get(e.pointerId);
        if (!was || !down) return;
        const at = spot(e);
        if (!dragged) {
            if (Math.hypot(at.x - down.x, at.y - down.y) < 5) return;
            dragged = true;
            map.setPointerCapture(e.pointerId);
            map.classList.add(down.select ? 'selecting' : 'panning');
            hideTip();
        }
        if (down.select) {
            band.hidden = false;
            band.style.cssText = `left:${Math.min(at.x, down.x)}px;top:${Math.min(at.y, down.y)}px;width:${Math.abs(at.x - down.x)}px;height:${Math.abs(at.y - down.y)}px`;
            return;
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
    const up = (e: PointerEvent) => {
        if (!fingers.delete(e.pointerId) || fingers.size) return;
        map.classList.remove('panning', 'selecting');
        if (!band.hidden && down && e.type === 'pointerup') {
            const at = spot(e);
            const [x1, x2] = [at.x, down.x].sort((a, b) => a - b).map((x) => (x - cam.x) / cam.s);
            const [y1, y2] = [at.y, down.y].sort((a, b) => a - b).map((y) => (y - cam.y) / cam.s);
            const inIt = [...places.values()].filter((p) => {
                const [x, y] = [p.x + p.w / 2, p.y + MARK.y];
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
        setTimeout(() => (dragged = false));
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
            if ((e.target as Element).closest('.map-face')) act.toggle(key);
        } else if (!(e.target as Element).closest('button, a, .map-note')) fitAll();
    });

    // ---------- The keyboard ----------

    const focus = (key: Key | undefined) => elementOf(key)?.focus({ preventScroll: true });
    map.addEventListener('keydown', (e) => {
        const key = keyAt(e);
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
                else if (!p.open) act.toggle(p.key, true);
                else focus([...places.values()].find((q) => q.up === p.key)?.key);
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
        // Of an open box, its title.
        const r = { ...p, h: p.open ? titleHeight(coarse.matches) : p.h, w: Math.min(p.w, 300) };
        const [x, y] = [r.x * cam.s + cam.x, r.y * cam.s + cam.y];
        const into = (at: number, long: number, room: number) =>
            at < 8 ? 24 - at : at + long > room - 8 ? Math.max(24 - at, room - 24 - at - long) : 0;
        const [dx, dy] = [into(x, r.w * cam.s, size.w), into(y, r.h * cam.s, size.h)];
        if (dx || dy) glide({ s: cam.s, x: cam.x + dx, y: cam.y + dy });
    });

    // ---------- The tooltip ----------

    const tip = $('tip');
    const hideTip = () => (tip.hidden = true);
    function tipOf({ pkg, module, theorem }: Place): string {
        const where = (p: PackageBox) => esc(p.nickname ?? p.title);
        if (theorem) {
            const kind = theorem.contra ? 'Contradiction' : theorem.axiom ? 'Axiom' : '∴ Inference';
            const { form } = app.state;
            const writing = form?.mode === 'new' || form?.mode === 'edit';
            return `<b>${reading(theorem.prop)}</b>${theorem.desc ? `<p>${esc(theorem.desc)}</p>` : ''}<small>${kind} · ${esc(module!.name)}.${esc(theorem.name)} · in ${where(pkg)}</small>${writing ? '<em>Click to use it in the proof</em>' : ''}`;
        }
        if (module) return `<b>${esc(module.name)}</b><small>${plural(module.count)} · in ${where(pkg)}</small>`;
        const holds = pkg.modules.map((m) => m.name);
        const more = holds.length > 12 ? ` and ${holds.length - 12} more` : '';
        return `<b>${esc(pkg.nickname ?? (pkg.draft ? pkg.pkg : app.session.cidOf(pkg.pkg)))}</b><small>Holds ${esc(holds.slice(0, 12).join(', ') || 'no modules')}${more} · ${plural(pkg.count)}${pkg.draft ? ' · not published' : ''}</small>`;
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
    function reveal(keys: Key[]) {
        if (stale) {
            later = keys;
            return;
        }
        let ks = [...new Set(keys.map((k) => standsFor(places, k)))].filter((k) => !!k);
        if (!ks.length) return;
        // One module in several packages: with the names of the packages.
        if (ks.length > 1) ks = [...new Set(ks.map((k) => places.get(k)?.up ?? k))];
        framed = false;
        const to = () => frame(ks, ks.length > 1 ? least() : narrow.matches ? 0.62 : 0.8, { gently: true });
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
