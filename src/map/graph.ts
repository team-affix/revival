// The map: packages, the modules in them and the theorems in those, as boxes in boxes.
import { $, esc } from '../ui/html';
import type { Graph, Key, MapContext } from './types';

/** For now, a list of what is on it: theorems-ui draws the map. */
export function createMapGraph({ data, state }: MapContext): Graph {
    const elementOf = (key: Key) => document.querySelector(`#map [data-box="${CSS.escape(key)}"]`);
    const row = (key: Key, open: boolean | null, says: string) =>
        `<li>${open === null ? '' : `<button type="button" data-act="box-toggle" data-box="${esc(key)}" aria-expanded="${open}">${open ? '▾' : '▸'}</button> `}` +
        `<button type="button" data-act="box-pick" data-box="${esc(key)}">${esc(says)}</button>`;
    return {
        draw() {
            const lit = data.lit();
            $('map').innerHTML = `<ul>${data
                .packages()
                .map(
                    (p) =>
                        row(p.key, p.open, `${p.nickname ?? p.title} (${p.count})`) +
                        (p.open
                            ? `<ul>${p.modules.map((m) => `${row(m.key, m.open, `${m.name} (${m.count})`)}<ul>${m.theorems.map((t) => row(t.key, null, t.name)).join('')}</ul>`).join('')}</ul>`
                            : ''),
                )
                .join('')}</ul>`;
            for (const el of $('map').querySelectorAll<HTMLElement>('[data-box]'))
                el.style.opacity = !lit || lit.has(el.dataset.box as Key) ? '' : '0.4';
            if (state.picked?.k === 'one') elementOf(state.picked.key)?.setAttribute('aria-current', 'true');
        },
        elementOf: (key) => document.querySelector(`#map [data-act="box-pick"][data-box="${CSS.escape(key)}"]`),
        reveal: (keys) => keys[0] && elementOf(keys[0])?.scrollIntoView({ block: 'nearest' }),
        refit: () => undefined,
        wheel: () => undefined,
        lastWheel: -Infinity,
    };
}
