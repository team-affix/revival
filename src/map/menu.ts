// What a right-click shows: what can be done with what is there, in the tree or the graph. The tree and the graph say
// what was right-clicked and where (act.menu); each item is a button that says what it does with data-act, as everywhere.
import { esc } from '../ui/html';
import { type Key, type MapActions, type MapContext, parseKey } from './types';

interface Item {
    act: string;
    text: string;
    /** What it is about: the button's data-. */
    of?: Record<string, string>;
    /** A form for it was put away, and is brought back. */
    unfinished?: boolean;
    /** What it does is said in the pop-up of what was right-clicked, which is shown first. */
    shows?: boolean;
}

type Unfinished = (what: 'theorem' | 'module', pkg: string, under?: string) => boolean;

export function createMenu({ app, state, data, act }: MapContext, unfinished: Unfinished): MapActions['menu'] {
    const { session, nav, packages } = app;
    const { isLocal, local, titleOf } = session;
    // Where the menu was: a form opened from it stands beside that (src/shell/popups.ts).
    const point = document.createElement('i');
    point.id = 'menu-at';
    document.body.append(point);
    let menu: HTMLElement | null = null;
    let from: HTMLElement | null = null;
    let about: Key | null = null;
    let items: Item[] = [];
    let where = { x: 0, y: 0 };

    function itemsOf(key: Key | null): Item[] {
        if (!key)
            return [
                { act: 'new-pkg', text: 'New draft' },
                { act: 'pick-open', text: 'Open a draft folder…' },
                { act: 'open-samples', text: 'Open the samples' },
            ];
        const to = parseKey(key);
        const { pkg } = to;
        const draft = isLocal(pkg);
        const create = (what: 'theorem' | 'module', module?: string): Item => ({
            act: `create-${what}`,
            text: `Create ${what} under this`,
            of: { pkg, ...(module === undefined ? {} : { module }) },
            unfinished: unfinished(what, pkg, module),
        });
        if (to.k === 't')
            return draft
                ? [{ act: 'edit', text: 'Edit', shows: true }]
                : session.writable().map((ws) => ({
                      act: 'copy-in',
                      text: `Edit a copy in ${titleOf(ws)}`,
                      of: { ws },
                      shows: true,
                  }));
        if (to.k === 'm') {
            if (draft) return [create('theorem', to.name), create('module', to.name)];
            const open = state.open.has(key);
            const holders = data.modules().find((m) => m.name === to.name)?.holders.length ?? 0;
            return [
                { act: 'box-toggle', text: open ? 'Close it' : 'Open it', of: { box: key } },
                ...(holders > 1
                    ? [{ act: 'everywhere', text: `Compare it in ${holders} packages`, of: { module: to.name } }]
                    : []),
            ];
        }
        if (draft && local(pkg).lost !== undefined)
            return [
                { act: 'open-draft', text: 'Try again', of: { path: local(pkg).path }, shows: true },
                { act: 'close-ws', text: 'Close the draft', of: { ws: pkg } },
            ];
        if (draft) return [create('module')];
        const pinned = packages.keeping.has(pkg) ? undefined : packages.keptOf(pkg);
        return [
            { act: 'unpack', text: 'Start a draft from it', of: { pkg }, shows: true },
            { act: 'rebase', text: 'Rebase', of: { pkg }, shows: true },
            ...(pinned === undefined
                ? []
                : [
                      {
                          act: pinned ? 'stop-keeping' : 'keep',
                          text: pinned ? 'Unpin' : 'Pin',
                          of: { pkg },
                          shows: true,
                      },
                  ]),
        ];
    }
    /** What was right-clicked, as the menu names it. */
    function nameOf(key: Key): string {
        const to = parseKey(key);
        if (to.k !== 'p') return to.name;
        return data.packages().find((p) => p.key === key)?.nickname ?? titleOf(to.pkg);
    }

    function close(back = false) {
        if (!menu) return;
        menu.remove();
        menu = null;
        if (!back) return;
        // The tree and the graph may have been drawn again since.
        const there = from?.isConnected
            ? from
            : about && document.querySelector<HTMLElement>(`:is(#maplist, #map) [data-box="${CSS.escape(about)}"]`);
        if (there) there.focus({ preventScroll: true });
    }

    function place(el: HTMLElement, at: { x: number; y: number }) {
        const inside = (p: number, long: number, room: number) => Math.max(8, Math.min(p, room - long - 8));
        el.style.left = `${inside(at.x, el.offsetWidth, innerWidth)}px`;
        el.style.top = `${inside(at.y, el.offsetHeight, innerHeight)}px`;
    }
    function show(key: Key | null, at: { x: number; y: number }, element: HTMLElement) {
        close();
        items = itemsOf(key);
        if (!items.length) return;
        [about, from] = [key, element];
        const el = document.createElement('div');
        el.id = 'menu';
        el.setAttribute('role', 'menu');
        el.setAttribute('aria-label', key ? nameOf(key) : 'Drafts');
        el.innerHTML =
            (key ? `<p>${esc(nameOf(key))}</p>` : '') +
            items
                .map(
                    (i, n) =>
                        `<button type="button" role="menuitem" tabindex="-1" data-n="${n}" data-act="${i.act}"${Object.entries(
                            i.of ?? {},
                        )
                            .map(([k, v]) => ` data-${k}="${esc(v)}"`)
                            .join(
                                '',
                            )}>${esc(i.text)}${i.unfinished ? '<small>one is unfinished</small>' : ''}</button>`,
                )
                .join('');
        document.body.append(el);
        menu = el;
        place(el, at);
        where = at;
        point.style.left = `${at.x}px`;
        point.style.top = `${at.y}px`;
        el.addEventListener('click', (e) => {
            // Before the window does what the button says.
            const item = items[Number((e.target as Element).closest('button')?.dataset.n ?? NaN)];
            if (!item) return;
            close();
            if (item.shows && about) {
                nav.putFormAway();
                act.pick({ k: 'one', key: about });
            }
        });
        el.addEventListener('keydown', (e) => {
            const buttons = Array.from(el.querySelectorAll('button'));
            const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const to = {
                ArrowDown: (now + 1) % buttons.length,
                ArrowUp: (now - 1 + buttons.length) % buttons.length,
                Home: 0,
                End: buttons.length - 1,
            }[e.key];
            if (to !== undefined) buttons[to]!.focus();
            else if (e.key === 'Escape' || e.key === 'Tab') close(true);
            else return;
            e.preventDefault();
            e.stopPropagation();
        });
        el.addEventListener('contextmenu', (e) => e.preventDefault());
        el.querySelector('button')!.focus({ preventScroll: true });
    }
    document.addEventListener(
        'pointerdown',
        (e) => {
            if (!(e.target as Element).closest('#menu')) close();
        },
        true,
    );
    document.addEventListener('wheel', () => close(), { capture: true, passive: true });
    window.addEventListener('blur', () => close());
    window.addEventListener('resize', () => menu && place(menu, where));
    return show;
}
