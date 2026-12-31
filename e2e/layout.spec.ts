import type { Page } from '@playwright/test';
import { clickTheorem, expect, test } from './fixtures';

const phone = (page: Page) => page.viewportSize()!.width <= 720;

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

/** Where a theorem is on screen, once the graph has stopped moving. */
async function settled(page: Page, name: string): Promise<number[]> {
    const node = page
        .locator('#stage .node')
        .filter({ has: page.locator('text.label', { hasText: new RegExp(`^${name}$`) }) });
    let last: number[] = [];
    await expect
        .poll(async () => {
            // The theorem's own mark: its name may show, or change sides, when it is clicked.
            const b = (await node.first().locator('.body').boundingBox())!;
            const now = [Math.round(b.x), Math.round(b.y)];
            const same = now.join() === last.join();
            last = now;
            return same;
        })
        .toBe(true);
    return last;
}

test('clicking a theorem leaves the graph where it is', async ({ page }) => {
    const [x0 = 0, y0 = 0] = await settled(page, 'lie_is_wrong');
    await clickTheorem(page, 'lie_is_wrong');
    await expect(page.locator('#side .badge')).toHaveText('∴ Inference');
    await page.waitForTimeout(800);
    const [x = 0, y = 0] = await settled(page, 'lie_is_wrong');
    expect(Math.abs(x - x0)).toBeLessThanOrEqual(3);
    expect(Math.abs(y - y0)).toBeLessThanOrEqual(3);
});

test('the pop-up follows what it is about when the graph moves', async ({ page }) => {
    test.skip(phone(page), 'On a phone the pop-up is a sheet along the bottom.');
    // All of the graph, so that there is room beside the theorem on a narrow window too.
    await page.locator('#stage').dblclick({ position: { x: 5, y: 5 } });
    await settled(page, 'lie_is_wrong');
    await clickTheorem(page, 'lie_is_wrong');
    const pop = page.locator('#side');
    await expect(pop).toBeVisible();
    await settled(page, 'lie_is_wrong');
    const before = (await pop.boundingBox())!;
    const node = (await page.locator('#stage .node.sel').first().boundingBox())!;
    // Pan the graph by dragging it, from just above the theorem. Upwards: a tall pop-up has no room to go down.
    await page.mouse.move(node.x + node.width / 2, node.y - 40);
    await page.mouse.down();
    await page.mouse.move(node.x + node.width / 2 - 60, node.y - 80, { steps: 8 });
    await page.mouse.up();
    await expect
        .poll(async () => {
            const after = (await pop.boundingBox())!;
            // Within a pixel: the pop-up is placed on whole pixels.
            return Math.abs(after.x - before.x + 60) <= 1 && Math.abs(after.y - before.y + 40) <= 1;
        })
        .toBe(true);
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

test('the header, the left column and the footer start at the same left edge', async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 860, 'On narrower windows the left column is a row.');
    await page.setViewportSize({ width: 1900, height: 1000 }); // wide, where they would drift apart
    const left = async (what: string) => (await page.locator(what).first().boundingBox())!.x;
    const column = await left('#scopes button.ws .dot');
    expect(Math.abs((await left('.brand .mark')) + 2 - column)).toBeLessThanOrEqual(1);
    expect(Math.abs((await left('#link')) - column)).toBeLessThanOrEqual(1);
});

test('the left column is the same on every page, and goes to what is clicked in it', async ({ page }) => {
    const set = page.locator('#scopes .ws', { hasText: 'kant-vs-mill' });
    await page.locator('#v-packages').click();
    await set.click();
    await expect(page.locator('#beliefs')).toBeVisible();
    await expect(set).toHaveClass(/cur/);
    await page.locator('#v-modules').click();
    await page.locator('#scopes [data-scope="module"]', { hasText: 'Debate.Clash' }).click();
    await expect(page.locator('#modules')).toBeVisible();
    await expect(page.locator('#mside h2')).toHaveText('Debate.Clash');
});

test('the arrow keys go through what a search finds; Enter goes into its pop-up, and Escape back out', async ({
    page,
}) => {
    const found = page.locator('#results button');
    await page.locator('#q').click();
    await page.fill('#q', 'lie');
    await page.keyboard.press('ArrowDown');
    await expect(found.nth(0)).toHaveClass(/at/);
    await page.keyboard.press('ArrowDown');
    await expect(found.nth(1)).toHaveClass(/at/);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(found.last()).toHaveClass(/at/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const key = (await found.nth(1).getAttribute('data-key'))!;
    await page.keyboard.press('Enter');
    await expect(page.locator('#side')).toBeFocused();
    await expect(page.locator('#side')).toContainText(key.split('.').pop()!);
    await page.keyboard.press('Escape');
    await expect(page.locator('#side')).toBeHidden();
    await expect(page.locator('#q')).toBeFocused();
    // From the graph too.
    const node = page.locator('#stage .node').first();
    await node.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#side')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(node).toBeFocused();
});

test('the pop-up covers less of what a theorem rests on, given room on both sides', async ({ page }) => {
    test.skip(phone(page), 'On a phone the pop-up is a sheet along the bottom.');
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.locator('#stage').dblclick({ position: { x: 5, y: 5 } });
    await settled(page, 'lie_is_wrong');
    await clickTheorem(page, 'lie_is_wrong');
    await expect(page.locator('#side')).toBeVisible();
    const [covered, other] = await page.evaluate(() => {
        const p = document.querySelector('#side')!.getBoundingClientRect();
        const n = document.querySelector('#stage .node.sel .body')!.getBoundingClientRect();
        const mirrored = p.left > n.left ? n.left - 14 - p.width : n.right + 14;
        const at = (left: number) =>
            Array.from(document.querySelectorAll('#stage .node.hl .body')).filter((e) => {
                const b = e.getBoundingClientRect();
                const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
                return x > left && x < left + p.width && y > p.top && y < p.bottom;
            }).length;
        return [at(p.left), at(mirrored)];
    });
    expect(covered).toBeLessThan(other!);
});
