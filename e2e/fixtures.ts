import { test as base, expect, type Page } from '@playwright/test';

/** Revival as it starts: the usual window, with nothing open. Each test fails if the page throws. */
export const fresh = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto('/');
        await expect(page.locator('#pkg')).toContainText('No folder open');
        await use(page);
        expect(errors, 'errors in the page').toEqual([]);
    },
});

/** Opens the sample folders: + Open or create, then Open the samples. */
export async function openSamples(page: Page) {
    await page.locator('#scopes [data-act="open-ws"]').click();
    await page.locator('#side [data-act="open-samples"]').click();
    await expect(page.locator('#stage .node').first()).toBeVisible();
}

/** Each test starts with the samples open, and nothing else. */
export const test = fresh.extend({
    page: async ({ page }, use) => {
        await openSamples(page);
        await use(page);
    },
});
export { expect };

/** Clicks a theorem in the graph, by name (the first, when several open sets hold it). */
export const clickTheorem = (page: Page, name: string) =>
    page
        .locator('#stage .node')
        .filter({ has: page.locator('text.label', { hasText: new RegExp(`^${name}$`) }) })
        .first()
        .locator('.body')
        .click({ force: true });
