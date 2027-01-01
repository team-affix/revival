import type { Page } from '@playwright/test';
import { clickTheorem, expect, more, test } from './fixtures';

/** How far a graph is zoomed in: the scale of its viewport. */
const zoomOf = async (page: Page, stage: string) =>
    Number(/scale\(([\d.]+)\)/.exec((await page.locator(`#${stage} g.viewport`).getAttribute('transform')) ?? '')![1]);
/** The middle of an element on screen. */
const middle = async (page: Page, sel: string) => {
    const b = (await page.locator(sel).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
};
/** A wheel gesture: several quick turns, as a mouse wheel or a trackpad sends them. */
const turns = async (page: Page, n: number, dy: number) => {
    for (let i = 0; i < n; i++) await page.mouse.wheel(0, dy);
};

test('a zoom that started on the graph goes on when the pointer passes over a pop-up', async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 720, 'On a phone the pop-up is a sheet along the bottom.');
    await clickTheorem(page, 'lie_is_wrong');
    await expect(page.locator('#side')).toBeVisible();
    const pop = (await page.locator('#side').boundingBox())!;
    // Zooming out on the graph, just left of the pop-up…
    await page.mouse.move(pop.x - 30, pop.y + pop.height / 2);
    await turns(page, 3, 100);
    const outside = await zoomOf(page, 'stage');
    // …and on over the pop-up, in the same gesture.
    await page.mouse.move(pop.x + pop.width / 2, pop.y + pop.height / 2);
    await turns(page, 3, 100);
    expect(await zoomOf(page, 'stage')).toBeLessThan(outside);
    await expect(page.locator('#side')).toBeVisible();
});

test('a wheel that starts over a pop-up zooms the graph under it, unless the pop-up has more to show', async ({
    page,
}) => {
    test.skip(page.viewportSize()!.width <= 720, 'On a phone the pop-up is a sheet along the bottom.');
    await page.setViewportSize({ width: 1280, height: 560 });
    // The graph is fitted to the window again: the click waits until the theorem is still.
    await page
        .locator('#stage .node')
        .filter({ has: page.locator('text.label', { hasText: /^lie_is_wrong$/ }) })
        .first()
        .locator('.body')
        .click();
    await expect(page.locator('#side')).toBeVisible();
    const [x, y] = await middle(page, '#side');
    await page.mouse.move(x, y);
    // Nothing to scroll in it: the graph zooms.
    let before = await zoomOf(page, 'stage');
    await turns(page, 2, -100);
    expect(await zoomOf(page, 'stage')).toBeGreaterThan(before);
    // With More open, it has more to show than fits: a new wheel over it scrolls it, and the graph stays.
    await more(page, '#side');
    const side = page.locator('#side');
    expect(await side.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await page.waitForTimeout(600); // the zoom before is over
    before = await zoomOf(page, 'stage');
    await page.mouse.move(...(await middle(page, '#side')));
    await turns(page, 2, 100);
    await expect.poll(() => side.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await zoomOf(page, 'stage')).toBe(before);
    // A pinch (ctrl and the wheel) zooms all the same.
    await page.keyboard.down('Control');
    await turns(page, 2, -50);
    await page.keyboard.up('Control');
    expect(await zoomOf(page, 'stage')).toBeGreaterThan(before);
});

test("the wheel over a package's pop-up zooms the packages graph", async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 720, 'On a phone the pop-up is a sheet along the bottom.');
    await page.locator('#v-packages').click();
    await page.locator('#pstage .node .body').first().click({ force: true });
    await expect(page.locator('#pside')).toBeVisible();
    await page.mouse.move(...(await middle(page, '#pside')));
    const before = await zoomOf(page, 'pstage');
    await turns(page, 3, -100);
    expect(await zoomOf(page, 'pstage')).toBeGreaterThan(before);
});
