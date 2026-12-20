import { clickTheorem, expect, test } from './fixtures';

const phone = (page: import('@playwright/test').Page) => page.viewportSize()!.width <= 720;

test('fits the window without scrolling sideways', async ({ page }) => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('shows what is clicked in a pop-up beside it, inside the window', async ({ page }) => {
    await expect(page.locator('#side')).toBeHidden();
    await clickTheorem(page, 'lie_is_wrong');
    const pop = page.locator('#side');
    await expect(pop.locator('.badge')).toHaveText('∴ Inference');
    const p = (await pop.boundingBox())!;
    const view = page.viewportSize()!;
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(view.width + 1);
    expect(p.y + p.height).toBeLessThanOrEqual(view.height + 1);
    if (phone(page)) {
        // On a phone: a sheet along the bottom, the screen's width.
        expect(p.width).toBeGreaterThan(view.width - 2);
        expect(p.y + p.height).toBeGreaterThan(view.height - 2);
        return;
    }
    // Beside the theorem: next to its right or left side, and level with it.
    const node = (await page.locator('#stage .node.sel').first().boundingBox())!;
    const gap = Math.min(Math.abs(p.x - (node.x + node.width)), Math.abs(p.x + p.width - node.x));
    expect(gap).toBeLessThan(40);
    expect(p.y).toBeLessThanOrEqual(node.y + node.height);
    expect(p.y + p.height).toBeGreaterThanOrEqual(node.y);
});

test('the pop-up follows what it is about when the graph moves', async ({ page }) => {
    test.skip(phone(page), 'On a phone the pop-up is a sheet along the bottom.');
    await clickTheorem(page, 'lie_is_wrong');
    const pop = page.locator('#side');
    await expect(pop).toBeVisible();
    const before = (await pop.boundingBox())!;
    const node = (await page.locator('#stage .node.sel').first().boundingBox())!;
    // Pan the graph by dragging its background, from just above the theorem.
    await page.mouse.move(node.x + node.width / 2, node.y - 40);
    await page.mouse.down();
    await page.mouse.move(node.x + node.width / 2 - 60, node.y + 20, { steps: 8 });
    await page.mouse.up();
    await expect
        .poll(async () => {
            const after = (await pop.boundingBox())!;
            return [Math.round(after.x - before.x), Math.round(after.y - before.y)];
        })
        .toEqual([-60, 60]);
});

test('opens a form beside the button that opened it', async ({ page }) => {
    test.skip(phone(page), 'On a phone the pop-up is a sheet along the bottom.');
    const button = page.locator('#scopes [data-act="open-ws"]');
    await button.click();
    const b = (await button.boundingBox())!;
    const p = (await page.locator('#side').boundingBox())!;
    expect(p.x).toBeGreaterThan(b.x + b.width);
    expect(p.x - (b.x + b.width)).toBeLessThan(40);
});

test('Escape puts the pop-up away, and so does a click on the background', async ({ page }) => {
    await clickTheorem(page, 'lie_is_wrong');
    await expect(page.locator('#side')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#side')).toBeHidden();
    await clickTheorem(page, 'lie_is_wrong');
    await expect(page.locator('#side')).toBeVisible();
    await page.locator('#stage').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#side')).toBeHidden();
});
