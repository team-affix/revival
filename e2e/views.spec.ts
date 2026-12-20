import type { Locator, Page } from '@playwright/test';
import { clickTheorem, expect, test } from './fixtures';

/** Where a graph is panned and zoomed to: its viewport's transform, once it has stopped moving. */
async function viewOf(page: Page, stage: string): Promise<string> {
    const view = page.locator(`#${stage} g.viewport`);
    let last = '';
    await expect
        .poll(async () => {
            const now = (await view.getAttribute('transform')) ?? '';
            const same = now === last;
            last = now;
            return same;
        })
        .toBe(true);
    return last;
}

/** Zooms a graph in, with the wheel, over the middle of it. */
async function zoomIn(page: Page, stage: Locator) {
    const b = (await stage.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -200);
}

test('each view stays where it was panned and zoomed to, when another view is shown and it comes back', async ({
    page,
}) => {
    await viewOf(page, 'stage');
    await zoomIn(page, page.locator('#stage'));
    const theorems = await viewOf(page, 'stage');
    await page.locator('#v-modules').click();
    await expect(page.locator('#mstage .node').first()).toBeVisible();
    await viewOf(page, 'mstage');
    await zoomIn(page, page.locator('#mstage'));
    const modules = await viewOf(page, 'mstage');
    await page.locator('#v-packages').click();
    await expect(page.locator('#pstage .node').first()).toBeVisible();
    await page.locator('#v-beliefs').click();
    expect(await viewOf(page, 'stage')).toBe(theorems);
    await page.locator('#v-modules').click();
    expect(await viewOf(page, 'mstage')).toBe(modules);
});

test('the graph stays where it was after the cards are shown', async ({ page }) => {
    await viewOf(page, 'stage');
    await zoomIn(page, page.locator('#stage'));
    const before = await viewOf(page, 'stage');
    await page.locator('[data-mode="cards"]').click();
    await expect(page.locator('.card').first()).toBeVisible();
    await page.locator('[data-mode="graph"]').click();
    expect(await viewOf(page, 'stage')).toBe(before);
});

test('showing other theorems frames them afresh', async ({ page }) => {
    await viewOf(page, 'stage');
    await zoomIn(page, page.locator('#stage'));
    const zoomed = await viewOf(page, 'stage');
    await page.locator('#scopes details.deps summary').click();
    await page.locator('#scopes button', { hasText: 'Logic.Quantifiers' }).click();
    expect(await viewOf(page, 'stage')).not.toBe(zoomed);
    await clickTheorem(page, 'everyone_loves_someone');
    await expect(page.locator('#side .badge')).toHaveText('Axiom');
});
