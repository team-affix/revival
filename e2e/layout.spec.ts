import { expect, test } from './fixtures';

test('fits the window without scrolling sideways', async ({ page }) => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('puts the side panel where it fits', async ({ page }) => {
    const side = await page.locator('#side').boundingBox();
    const stage = await page.locator('#stage').boundingBox();
    const narrow = page.viewportSize()!.width <= 720;
    // Wide windows: beside the graph. Narrow ones: under it.
    if (narrow) expect(side!.y).toBeGreaterThanOrEqual(stage!.y + stage!.height - 1);
    else expect(side!.x).toBeGreaterThanOrEqual(stage!.x + stage!.width - 1);
});

test('widens the side panel, and puts it back', async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 720, 'On a phone the panel is under the graph, full width.');
    const width = async () => (await page.locator('#side').boundingBox())!.width;
    const before = await width();
    await page.locator('#beliefs .widen').click();
    expect(await width()).toBeGreaterThan(before + 100);
    await page.locator('#beliefs .widen').click();
    expect(await width()).toBe(before);
});
