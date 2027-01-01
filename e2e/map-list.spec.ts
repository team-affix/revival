import type { Page } from '@playwright/test';
import { expect, fresh } from './fixtures';

// The left column of the map, and a package's or a draft's pop-up there.
const names = [
    'Ethics.Core',
    'Ethics.Kant',
    'Ethics.MurdererAtTheDoor',
    'Logic.Prelude',
    'Topic.Animals',
    'Topic.Climate',
];
const cidOf = (i: number) => `bafybei${'a'.repeat(44)}${String(i).padStart(4, 'z')}7x2i`;
const short = (i: number) => `…${cidOf(i).slice(-8)}`;
/** Forty packages, each module held by several. */
const PACKAGES = Array.from({ length: 40 }, (_, i) => ({
    cid: cidOf(i),
    deps: [],
    kept: i % 5 > 0,
    files: { [`${names[i % 6]!.replace('.', '/')}.ul`]: `about_${i} : \\X. p${i} X;\n` },
}));

/** The map, with the samples open and forty packages in the node. */
async function openMap(page: Page) {
    const api = 'http://127.0.0.1:5001';
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api, version: '1.2.3' } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: { api, version: '1.2.3', packages: PACKAGES } }));
    await page.goto('/?map');
    await page.locator('#maplist [data-act="open-ws"]').click();
    await page.locator('#side [data-act="open-samples"]').click();
    await expect(page.locator('#maplist .ml-row.cur')).toBeVisible();
}
/** The row of a module, by its name. */
const moduleRow = (page: Page, name: string) =>
    page.locator('#maplist .ml-row', { has: page.locator(`> [data-module="${name}"]`) });
const side = '#pside';

fresh('unfolds a module to its packages, and stays as it was when drawn again', async ({ page }) => {
    await openMap(page);
    const climate = moduleRow(page, 'Topic.Climate');
    await climate.locator('> .ml-fold').click();
    await expect(climate.locator('.ml-holders .ml-row')).toHaveCount(6);
    const list = page.locator('#maplist');
    await climate.locator('.ml-holders button', { hasText: short(11) }).focus();
    const at = await list.evaluate((e) => e.scrollTop);
    await page.keyboard.press('Enter');
    // Its module's pop-up is shown, its row is marked, and the list hasn't moved.
    await expect(page.locator('#mside h2')).toContainText('Topic.Climate');
    await expect(page.locator('#maplist .ml-row.on > .ml-go')).toHaveText(short(11));
    await expect(climate.locator('.ml-holders .ml-row')).toHaveCount(6);
    expect(await list.evaluate((e) => e.scrollTop)).toBe(at);
    // Nothing is cut off at the side.
    expect(await list.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
});

fresh('works with the keys alone: filter, move, unfold, fold', async ({ page }) => {
    await openMap(page);
    const filter = page.locator('#maplist').getByRole('searchbox');
    const on = page.locator(':focus');
    await filter.fill('topic.climate');
    await expect(page.locator('#maplist h3').first()).toHaveText('Modules, in every package');
    await page.keyboard.press('ArrowDown');
    await expect(on).toContainText('in 6 packages');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#maplist .ml-holders .ml-row')).toHaveCount(6);
    await page.keyboard.press('ArrowDown');
    await expect(on).toHaveText(short(5));
    await page.keyboard.press('ArrowLeft');
    await expect(on).toContainText('in 6 packages');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#maplist .ml-holders')).toHaveCount(0);
    await page.keyboard.press('ArrowUp');
    await expect(filter).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(filter).toHaveValue('');
    await expect(page.locator('#maplist h3').first()).toHaveText('Drafts');
});

fresh('lists every package, finds one by its CID, and names it everywhere by its nickname', async ({ page }) => {
    await openMap(page);
    const all = page.locator('#maplist .ml-all');
    await expect(all).toHaveAttribute('aria-expanded', 'false');
    await all.click();
    const packages = page.locator('#maplist section', { has: page.locator('.ml-all') });
    expect(await packages.locator('.ml-row').count()).toBeGreaterThanOrEqual(40);
    await page.locator('#maplist .ml-filter').fill(short(6));
    await packages.locator('.ml-go').click();
    await expect(page.locator(`${side} h2`)).toHaveText(short(6));
    await expect(page.locator(`${side} .badge`)).toHaveText('Kept');
    await page.locator(`${side} summary`).click();
    await page.locator(`${side} [data-act="nickname"]`).click();
    await page.fill('#n-name', 'core, corrected');
    await page.keyboard.press('Enter');
    await expect(page.locator(`${side} .pkg-nick`)).toHaveText('core, corrected');
    await expect(packages.locator('.ml-name')).toContainText('core, corrected');
    await page.locator('#maplist .ml-filter').fill('corrected');
    await expect(page.locator('#maplist .ml-go', { hasText: 'core, corrected' })).toHaveCount(2); // under its module too
});

fresh("a draft's pop-up on the map has all that can be done with a draft", async ({ page }) => {
    await openMap(page);
    const draft = page.locator('#maplist .ml-row.cur > .ml-go');
    await draft.click();
    const pop = page.locator(side);
    await expect(pop.locator('h2')).toHaveText('my-beliefs');
    await expect(pop.locator('[data-act="pack"]')).toBeVisible();

    await pop.locator('[data-act="deps"]').click();
    await expect(page.locator('#side #deps')).toBeVisible();
    await expect(pop).toBeHidden(); // the form is there instead of it
    await page.locator('#side [data-act="cancel"]').first().click();

    await draft.click();
    await pop.locator('[data-act="new-module"]').click();
    await expect(page.locator('#m-name')).toBeVisible();
    await expect(pop).toBeHidden();
    await page.locator('#side [data-act="cancel"]').first().click();

    await draft.click();
    await pop.locator('[data-act="close-ws"]').click();
    await expect(page.locator('#maplist .ml-go', { hasText: 'my-beliefs' })).toHaveCount(0);
});
