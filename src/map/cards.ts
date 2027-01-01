// The same boxes as on the map, as cards.
import { $, esc } from '../ui/html';
import type { Drawn, MapContext } from './types';

/** For now, the theorems of the open boxes: ui-lead draws the cards. */
export function createMapCards({ data }: MapContext): Drawn {
    return {
        draw() {
            $('mapcards').innerHTML = data
                .packages()
                .flatMap((p) => p.modules)
                .flatMap((m) => m.theorems)
                .map(
                    (t) => `<button type="button" data-act="box-pick" data-box="${esc(t.key)}">${esc(t.name)}</button>`,
                )
                .join(' ');
        },
        elementOf: (key) => document.querySelector(`#mapcards [data-box="${CSS.escape(key)}"]`),
        reveal: (keys) =>
            keys[0] &&
            document
                .querySelector(`#mapcards [data-box="${CSS.escape(keys[0])}"]`)
                ?.scrollIntoView({ block: 'nearest' }),
    };
}
