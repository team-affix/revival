import { expect, test, theorem } from './fixtures';

test('everything is in the window, by readable names, after a resize too', async ({ page }) => {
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
    // A draft opened beside others is gone to: two clicks on nothing show all of it.
    await page.locator('#map').dblclick({ position: { x: 5, y: 5 } });
    await expect.poll(look).toEqual({ out: 0, readable: true });
    await page.setViewportSize({ width: 1150, height: 800 });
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
