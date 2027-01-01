// The left column: the drafts, and every module by its name, in every package.
import { $, esc } from '../ui/html';
import type { MapContext, Part } from './types';

/** For now, the names: packages-ui draws the column. */
export function createMapList({ data }: MapContext): Part {
    return {
        draw() {
            $('maplist').innerHTML = `<h3>Modules, in every package</h3>${data
                .modules()
                .map(
                    (m) =>
                        `<button type="button" data-act="everywhere" data-module="${esc(m.name)}">${esc(m.name)} <span>${m.holders.length}</span></button>`,
                )
                .join('')}`;
        },
    };
}
