import { test as base, expect, type Page } from '@playwright/test';

/** Each test starts from the sample, with nothing kept from an earlier one. */
export const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto('/');
        await page.evaluate(() => localStorage.clear());
        await page.reload();
        await expect(page.locator('#stage .node').first()).toBeVisible();
        await use(page);
        expect(errors, 'errors in the page').toEqual([]);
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
