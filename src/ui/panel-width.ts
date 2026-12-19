// The side panel's width. Drag its left edge (or use the arrow keys on it) to resize it; its button widens it to
// half the window, or puts it back. Kept in this browser, apart from the belief sets.
import { $ } from './html';

const KEY = 'revival-side-width';
const usual = () => (matchMedia('(max-width: 1100px)').matches ? 320 : 360);

export function panelWidth(): void {
    const widest = (view: HTMLElement) => {
        const scopes = $('scopes');
        const left =
            view.id === 'beliefs' && scopes.offsetWidth && scopes.offsetHeight > view.clientHeight / 2
                ? scopes.offsetWidth
                : 0;
        return Math.max(usual(), view.clientWidth - left - 300); // leave the graph at least 300px
    };
    let width: number | null = null; // null: the usual width
    try {
        width = JSON.parse(localStorage.getItem(KEY) || 'null') as number | null;
    } catch {
        // Nothing kept, or something unreadable: the usual width.
    }
    function set(w: number | null, keep = true) {
        const view = document.querySelector<HTMLElement>('.view:not([hidden])') || $<HTMLElement>('beliefs');
        width = w == null ? null : Math.round(Math.min(Math.max(w, 280), widest(view)));
        if (width == null || width === usual()) document.documentElement.style.removeProperty('--side-w');
        else document.documentElement.style.setProperty('--side-w', `${width}px`);
        const now = width ?? usual();
        for (const g of document.querySelectorAll<HTMLElement>('.grip')) {
            const wide = now > usual() + 40;
            g.classList.toggle('wide', wide);
            g.setAttribute('aria-valuenow', String(now));
            const b = g.querySelector<HTMLButtonElement>('.widen');
            if (b) b.title = b.ariaLabel = wide ? 'Put the panel back to its usual width' : 'Widen the panel';
        }
        if (keep)
            try {
                localStorage.setItem(KEY, JSON.stringify(width));
            } catch {
                // Not kept: it still applies until the page is closed.
            }
    }
    set(width, false);
    addEventListener('resize', () => set(width, false));
    for (const g of document.querySelectorAll<HTMLElement>('.grip')) {
        const view = g.parentElement as HTMLElement;
        const onWiden = (e: Event) => e.target instanceof Element && !!e.target.closest('.widen');
        g.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || onWiden(e)) return;
            e.preventDefault();
            const right = view.getBoundingClientRect().right;
            g.setPointerCapture(e.pointerId);
            g.classList.add('drag');
            document.body.classList.add('resizing');
            const move = (ev: PointerEvent) => set(right - ev.clientX, false);
            const up = () => {
                g.removeEventListener('pointermove', move);
                g.classList.remove('drag');
                document.body.classList.remove('resizing');
                set(width);
            };
            g.addEventListener('pointermove', move);
            g.addEventListener('pointerup', up, { once: true });
            g.addEventListener('pointercancel', up, { once: true });
        });
        g.addEventListener('dblclick', (e) => {
            if (!onWiden(e)) set(null);
        });
        g.addEventListener('keydown', (e) => {
            if (e.target !== g) return;
            const now = width ?? usual(),
                step = e.shiftKey ? 120 : 40;
            if (e.key === 'ArrowLeft') set(now + step);
            else if (e.key === 'ArrowRight') set(now - step);
            else if (e.key === 'Home') set(null);
            else if (e.key === 'End') set(Infinity);
            else return;
            e.preventDefault();
        });
        g.querySelector('.widen')?.addEventListener('click', () => {
            if (g.classList.contains('wide')) set(null);
            else set(Math.max(560, view.clientWidth * 0.5));
        });
    }
}
