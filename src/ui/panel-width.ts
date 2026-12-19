// The side panel's width. Drag its left edge or the button on it (or use the arrow keys on it) to resize it; a click
// on the button widens it to half the window, or puts it back. Kept in this browser, apart from the belief sets.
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
        // A press anywhere on the grip, its button included, that moves a few pixels is a drag. One that does not
        // move is a click: on the button, it widens the panel or puts it back.
        let dragged = false;
        g.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            dragged = false;
            const right = view.getBoundingClientRect().right;
            const move = (ev: PointerEvent) => {
                if (ev.pointerId !== e.pointerId) return;
                if (!dragged) {
                    if (Math.abs(ev.clientX - e.clientX) < 4) return;
                    dragged = true;
                    // Capture the pointer only now: captured from the press, a click on the button would go to the
                    // grip. And follow it on the whole window, not only on the grip: if a browser does not capture
                    // it, or lets the capture go, the drag still follows the pointer and still ends when it is let go.
                    try {
                        g.setPointerCapture(e.pointerId);
                    } catch {
                        // No capture: the window's listeners are enough.
                    }
                    g.classList.add('drag');
                    document.body.classList.add('resizing');
                }
                set(right - ev.clientX, false);
            };
            const up = (ev: Event) => {
                if (ev instanceof PointerEvent && ev.pointerId !== e.pointerId) return;
                removeEventListener('pointermove', move);
                removeEventListener('pointerup', up);
                removeEventListener('pointercancel', up);
                removeEventListener('blur', up);
                if (!dragged) return;
                g.classList.remove('drag');
                document.body.classList.remove('resizing');
                set(width);
            };
            addEventListener('pointermove', move);
            addEventListener('pointerup', up);
            addEventListener('pointercancel', up);
            addEventListener('blur', up);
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
        g.querySelector('.widen')?.addEventListener('click', (e: Event) => {
            // The click that ends a drag started on the button is not a click on it. A click from the keyboard
            // (detail 0) always is.
            if (dragged && (e as MouseEvent).detail !== 0) {
                dragged = false;
                return;
            }
            if (g.classList.contains('wide')) set(null);
            else set(Math.max(560, view.clientWidth * 0.5));
        });
    }
}
