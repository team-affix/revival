// The fixtures of fixtures.ts, by the same names, for the one page: with ?map at the end of the address.
import type { Page } from '@playwright/test';
import { expect, fresh as base, pick } from './fixtures';

export { chooseArea, expect, goTo, HOME, inHome, more, sampleInHome } from './fixtures';

/** The map as it starts, with nothing open. */
export const fresh = base.extend({
    page: async ({ page }, use) => {
        await page.goto('/?map');
        await expect(page.locator('#start')).toBeVisible();
        await use(page);
    },
});
/** Whether the window is a phone's, which shows one of the list, the map and the cards at a time. */
export const phone = (page: Page) => page.viewportSize()!.width <= 720;
/** Shows the left column: on a phone it is a tab. */
export async function showList(page: Page) {
    if (phone(page)) await page.locator('#tabs [data-tab="list"]').click();
}
export async function openSamples(page: Page) {
    await showList(page);
    await page.locator('#maplist [data-act="open-ws"]').click();
    await page.locator('#side [data-act="open-samples"]').click();
    if (phone(page)) await page.locator('#tabs [data-tab="map"]').click();
    await expect(page.locator('#map .map-th').first()).toBeVisible();
}
/** Each test starts with the samples open, and nothing else. */
export const test = fresh.extend({
    page: async ({ page }, use) => {
        await openSamples(page);
        await use(page);
    },
});

/** A theorem on the map, by name (the first, when several packages have one of that name). */
export const theorem = (page: Page, name: string) => page.locator(`#map .map-th[data-box$=".${name}"]`).first();
export const clickTheorem = (page: Page, name: string) => theorem(page, name).click({ force: true });

/** Opens a package folder: + Open or create, Open a draft folder…, and the folder picker. */
export async function openFolder(page: Page, dir: string) {
    if (!(await page.locator('#side [data-act="pick-open"]').isVisible()))
        await page.locator('#maplist [data-act="open-ws"]').click();
    await page.locator('#side [data-act="pick-open"]').click();
    await pick(page, dir);
}
/** The open drafts, in the left column. */
export const drafts = (page: Page) =>
    page.locator('#maplist section', { has: page.locator('h3', { hasText: /^Drafts$/ }) }).locator('.ml-row');
/** The draft being worked in, in the left column. */
export const current = (page: Page) => page.locator('#maplist .ml-row.cur');
/** Shows its pop-up: a click on its name. */
export const setPanel = (page: Page) => current(page).locator('> .ml-go').click();
