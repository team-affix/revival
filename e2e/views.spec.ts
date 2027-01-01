import type { Page } from '@playwright/test';
import { expect, test, theorem } from './fixtures';

/** Where the map is panned and zoomed to. */
const view = (page: Page) => page.locator('#map .map-world').evaluate((e: HTMLElement) => e.style.transform);

test('the map stays where it was after the cards are shown', async ({ page }) => {
    const b = (await page.locator('#map').boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    const first = await view(page);
    await page.mouse.wheel(0, -400);
    await expect.poll(() => view(page)).not.toBe(first);
    const zoomed = await view(page);
    await page.locator('#maphead [data-tab="cards"]').click();
    await expect(page.locator('#mapcards .card').first()).toBeVisible();
    await page.locator('#maphead [data-tab="map"]').click();
    await expect(page.locator('#map')).toBeVisible();
    expect(await view(page)).toBe(zoomed);
});

test('everything is in the window, by readable names, after a resize while the cards were shown too', async ({
    page,
}) => {
    const look = () =>
        page.locator('#map').evaluate((map) => {
            const w = map.getBoundingClientRect();
            const boxes = Array.from(map.querySelectorAll('.a-package'), (e) => e.getBoundingClientRect());
            const names = Array.from(map.querySelectorAll('.map-th span'), (e) => e.getBoundingClientRect().height);
            return {
                out: boxes.filter((r) => r.left < w.left || r.right > w.right || r.top < w.top || r.bottom > w.bottom)
                    .length,
                readable: names.length > 5 && Math.min(...names) > 7,
            };
        });
    await expect.poll(look).toEqual({ out: 0, readable: true });
    await page.locator('#maphead [data-tab="cards"]').click();
    await page.setViewportSize({ width: 1150, height: 800 });
    await page.locator('#maphead [data-tab="map"]').click();
    await expect.poll(look).toEqual({ out: 0, readable: true });
});

test('a search lands on its theorem, in an opened box, in the window', async ({ page }) => {
    await page.locator('#q').fill('saving_lives_permitted');
    await page.locator('#results button[data-key]').first().click();
    await expect(page.locator('#side .in-words')).toBeVisible();
    await expect(theorem(page, 'saving_lives_permitted')).toHaveClass(/\bsel\b/);
    // All of it: the browser's own sum can come to a hair under 1.
    await expect(theorem(page, 'saving_lives_permitted')).toBeInViewport({ ratio: 0.9999 });
});
