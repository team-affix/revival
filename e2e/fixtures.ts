import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';

/** Revival as it starts with no drafts: the packages of the test's IPFS node are on the map. Each test fails if the page throws. */
export const fresh = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto('/');
        await expect(page.locator('#start, #map .a-package').filter({ visible: true }).first()).toBeVisible();
        await use(page);
        expect(errors, 'errors in the page').toEqual([]);
    },
});
/** Whether the window is a phone's, which shows the tree or the map, one at a time. */
export const phone = (page: Page) => page.viewportSize()!.width <= 720;
/** Shows the left column: on a phone it is a tab. */
export async function showList(page: Page) {
    if (phone(page)) await page.locator('#tabs [data-tab="tree"]').click();
}
/**
 * Right-clicks a package, a module or a theorem, by its key, in the left column or else on the map: or empty space (null).
 * Sent straight to it: a pop-up may be over it, or on a phone the other tab.
 */
export const rightClick = (page: Page, key: string | null) =>
    page
        .locator(key ? `:is(#maplist, #map) [data-box="${key}"]` : '#maplist')
        .first()
        .dispatchEvent('contextmenu');
/** Does what the menu of it says. */
export async function menu(page: Page, key: string | null, act: string) {
    await rightClick(page, key);
    await page.locator(`#menu [data-act="${act}"]`).click();
}
export async function openSamples(page: Page) {
    await menu(page, null, 'open-samples');
    await expect(page.locator('#map .map-th').first()).toBeVisible();
}
/** Each test starts with the samples open, and nothing else. */
export const test = fresh.extend({
    page: async ({ page }, use) => {
        await openSamples(page);
        await use(page);
    },
});

export { expect };

/** A theorem on the map, by name (the first, when several packages have one of that name). */
export const theorem = (page: Page, name: string) => page.locator(`#map .map-th[data-box$=".${name}"]`).first();
export const clickTheorem = (page: Page, name: string) => theorem(page, name).click({ force: true });

/** The home folder of the Revival the tests run on (e2e/serve.mjs): where the folder picker starts. */
export const HOME = path.join(os.tmpdir(), 'revival-e2e-home');
/** A new, empty folder in that home, for one test. */
export const inHome = (prefix: string) => fs.mkdtempSync(path.join(HOME, `${prefix}-`));
/** A copy of a sample folder, in a new folder in that home: its path. */
export function sampleInHome(name: string): string {
    const dir = path.join(inHome('samples'), name);
    fs.cpSync(path.resolve('samples/sets', name), dir, { recursive: true });
    return dir;
}

/** In the folder picker, which is open: goes from home to `dir`, a click at a time, as a person would. */
export async function goTo(page: Page, dir: string) {
    const picker = page.locator('#picker');
    await picker.locator('.crumbs .home').click();
    await expect(picker).toHaveAttribute('data-path', HOME);
    let at = HOME;
    for (const part of path.relative(HOME, dir).split(path.sep).filter(Boolean)) {
        await picker.locator(`.picker-list [data-name="${part}"]`).click();
        at = path.join(at, part);
        await expect(picker).toHaveAttribute('data-path', at);
    }
}
/** In the folder picker: goes to `dir` and chooses it. */
export async function pick(page: Page, dir: string) {
    await goTo(page, dir);
    await page.locator('#picker [data-pick="choose"]').click();
    await expect(page.locator('#picker')).toHaveCount(0);
}
/** Opens a package folder the one way there is: a right-click on empty space, Open a draft folder…, and the folder picker. */
export async function openFolder(page: Page, dir: string) {
    await menu(page, null, 'pick-open');
    await pick(page, dir);
}
/** Chooses the drafts folder, in a form that asks for it. */
export async function chooseArea(page: Page, dir: string) {
    await page.locator('[data-act="pick-area"]').click();
    await pick(page, dir);
    await expect(page.locator('#x-area')).toHaveText(dir);
}

/** The drafts, in the tree. */
export const drafts = (page: Page) => page.locator('#maplist .ml-p', { has: page.locator('> .ml-go > .is-draft') });
/** Finds a module in the tree by its name, or a package by what it is called, and clicks it. */
export async function clickInTree(page: Page, called: string, what: 'm' | 'p' = 'm') {
    await showList(page);
    await page.locator('#maplist .ml-filter').fill(called);
    const row = page.locator(`#maplist .ml-${what} > .ml-go${what === 'm' ? `[data-box$="::${called}"]` : ''}`).first();
    await row.click();
    // A phone shows the map now, not the tree.
    if (!phone(page)) await page.locator('#maplist .ml-filter').fill('');
}
/** The draft being worked in, in the tree. */
export const current = (page: Page) => page.locator('#maplist .ml-row.cur');
/** Shows its pop-up: a click on its name. */
export const setPanel = (page: Page) => current(page).locator('> .ml-go').click();
/** Opens More in a panel (#side, #pside or #mside), if it isn't open already. */
export async function more(page: Page, panel: string) {
    const d = page.locator(`${panel} details.more`);
    if ((await d.getAttribute('open')) === null) await d.locator('summary').click();
    await expect(d).toHaveAttribute('open', '');
}
