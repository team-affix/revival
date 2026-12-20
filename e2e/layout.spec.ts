import { expect, openSamples, setPanel, test } from './fixtures';

test('fits the window without scrolling sideways', async ({ page }) => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('puts the side panel where it fits', async ({ page }) => {
    await setPanel(page);
    const side = await page.locator('#side').boundingBox();
    const stage = await page.locator('#stage').boundingBox();
    const narrow = page.viewportSize()!.width <= 720;
    // Wide windows: beside the graph. Narrow ones: under it.
    if (narrow) expect(side!.y).toBeGreaterThanOrEqual(stage!.y + stage!.height - 1);
    else expect(side!.x).toBeGreaterThanOrEqual(stage!.x + stage!.width - 1);
});

test('widens the side panel, and puts it back', async ({ page }) => {
    await setPanel(page);
    test.skip(page.viewportSize()!.width <= 720, 'On a phone the panel is under the graph, full width.');
    const width = async () => (await page.locator('#side').boundingBox())!.width;
    const before = await width();
    await page.locator('#beliefs .widen').click();
    expect(await width()).toBeGreaterThan(before + 100);
    await page.locator('#beliefs .widen').click();
    expect(await width()).toBe(before);
});

test('drags the side panel wider and narrower', async ({ page }) => {
    await setPanel(page);
    test.skip(page.viewportSize()!.width <= 720, 'On a phone the panel is under the graph, full width.');
    const width = async () => (await page.locator('#side').boundingBox())!.width;
    const drag = async (by: number) => {
        const g = (await page.locator('#beliefs .grip').boundingBox())!;
        const y = g.y + 20; // above the button
        await page.mouse.move(g.x + g.width / 2, y);
        await page.mouse.down();
        await page.mouse.move(g.x + g.width / 2 + by, y, { steps: 8 });
        await page.mouse.up();
    };
    const before = await width();
    await drag(-150);
    expect(await width()).toBeCloseTo(before + 150, -1);
    await drag(60);
    expect(await width()).toBeCloseTo(before + 90, -1);
    // Kept across a reload: the one thing Revival keeps.
    await page.reload();
    await openSamples(page);
    await setPanel(page);
    expect(await width()).toBeCloseTo(before + 90, -1);
    // Double-click puts it back.
    await page.locator('#beliefs .grip').dblclick({ position: { x: 6, y: 20 } });
    expect(await width()).toBe(before);
});

test('drags the side panel by its button, which still widens it when clicked', async ({ page }) => {
    await setPanel(page);
    test.skip(page.viewportSize()!.width <= 720, 'On a phone the panel is under the graph, full width.');
    const width = async () => (await page.locator('#side').boundingBox())!.width;
    const button = page.locator('#beliefs .widen');
    const before = await width();
    const b = (await button.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 - 100, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
    expect(await width()).toBeCloseTo(before + 100, -1);
    // The drag was not also a click. Clicks still work: the panel is wide now, so one puts it back, and the next
    // widens it to half the window.
    await button.click();
    expect(await width()).toBe(before);
    await button.click();
    expect(await width()).toBeGreaterThan(before + 150);
});

test('resizes the side panel from the keyboard', async ({ page }) => {
    await setPanel(page);
    test.skip(page.viewportSize()!.width <= 720, 'On a phone the panel is under the graph, full width.');
    const width = async () => (await page.locator('#side').boundingBox())!.width;
    const before = await width();
    await page.locator('#beliefs .grip').focus();
    await page.keyboard.press('ArrowLeft');
    expect(await width()).toBe(before + 40);
    await page.keyboard.press('ArrowRight');
    expect(await width()).toBe(before);
});
