// A phone's three tabs, in #tabs: the list, the map and the cards, one at a time. Elsewhere they are out of sight, as
// the list is always there, and the map's head has the other two.
import { $ } from '../ui/html';
import type { Tab } from './types';

const TABS: [Tab, string][] = [
    ['list', 'List'],
    ['map', 'Map'],
    ['cards', 'Cards'],
];

export function drawTabs(at: Tab): void {
    const el = $('tabs');
    if (!el.childElementCount)
        el.innerHTML = TABS.map(
            ([tab, says]) => `<button type="button" data-act="map-tab" data-tab="${tab}">${says}</button>`,
        ).join('');
    for (const b of el.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tab === at));
}
