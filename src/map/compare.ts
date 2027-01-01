// What is said of one module's name in every package that has it, and how they differ.
import { esc } from '../ui/html';
import type { MapContext, Pop } from './types';

/** For now, where it is: modules-ui says the rest. */
export function createCompare({ data }: MapContext): Pop {
    return {
        html(name) {
            const holders = data.modules().find((m) => m.name === name)?.holders ?? [];
            return (
                `<div class="side-head"><h2>${esc(name)}</h2><button type="button" class="x" data-act="close" aria-label="Close">×</button></div>` +
                `<ul class="links">${holders.map((h) => `<li><button type="button" data-act="box-go" data-box="${esc(h.key)}">${esc(h.nickname ?? h.title)}</button></li>`).join('')}</ul>`
            );
        },
    };
}
