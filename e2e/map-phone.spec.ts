// A phone's two tabs, and what shows on each.
import { expect, fresh, openSamples } from './fixtures';

const test = fresh.extend({
    page: async ({ page }, use) => {
        await openSamples(page);
        await use(page);
    },
});

test('a narrow window shows one tab at a time, and never scrolls sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 750 });
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#maplist')).toBeHidden();
    await page.locator('#tabs [data-tab="tree"]').click();
    await expect(page.locator('#maplist')).toBeVisible();
    await expect(page.locator('#new-btn')).toBeVisible();
    await expect(page.locator('#map')).toBeHidden();
    await expect(page.locator('#tabs [data-tab="tree"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // What is gone to is on the map, even from the tree.
    await page.locator('#q').fill('harm_is_wrong');
    await page.locator('#results [data-key$="harm_is_wrong"]').first().click();
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#side')).toBeVisible();
});

test('a phone shows a form opened from the list', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 750 });
    await page.locator('#tabs [data-tab="tree"]').click();
    await page.locator('#new-btn').click();
    await expect(page.locator('#f-name')).toBeVisible();
    await expect(page.locator('#f-name')).toBeInViewport();
    await page.locator('#side [data-act="cancel"]').first().click();
    await expect(page.locator('#maplist')).toBeVisible();
});

test('on a phone, the pop-up of what is picked is not over the list', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 750 });
    await page.locator('#tabs [data-tab="tree"]').click();
    await page.locator('#maplist [data-act="box-go"][data-box="p:kant-vs-mill"]').click();
    await expect(page.locator('#pside')).toBeVisible();
    await page.locator('#tabs [data-tab="tree"]').click();
    await expect(page.locator('#pside')).toBeHidden();
    // The panel to open a draft is not a form, but is opened from there.
    await page.locator('#maplist [data-act="open-ws"]').click();
    await expect(page.locator('#side [data-act="pick-open"]')).toBeInViewport();
    await page.locator('#side [data-act="cancel"]').first().click();
    await page.locator('#tabs [data-tab="map"]').click();
    await expect(page.locator('#pside')).toBeVisible();
});

test('on a phone, a theorem added from the list is shown on the map', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 750 });
    await page.locator('#tabs [data-tab="tree"]').click();
    await page.locator('#new-btn').click();
    await page.locator('#f-name').fill('added_here');
    await page.locator('#f-prop').fill('added here');
    await page.locator('#f-add').click();
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#side')).toContainText('added_here');
});
