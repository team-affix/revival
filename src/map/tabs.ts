// A phone's two tabs, in #tabs: the tree and the map, one at a time. Elsewhere they are out of sight, as both are there.
import { $ } from '../ui/html';
import type { Tab } from './types';

const TABS: [Tab, string][] = [
    ['tree', 'Tree'],
    ['map', 'Map'],
];

export function drawTabs(at: Tab): void {
    const el = $('tabs');
    if (!el.childElementCount)
        el.innerHTML = TABS.map(
            ([tab, says]) => `<button type="button" data-act="map-tab" data-tab="${tab}">${says}</button>`,
        ).join('');
    for (const b of el.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tab === at));
}
