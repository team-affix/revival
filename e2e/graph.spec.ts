import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const VIEWS = [
    ['beliefs', 'stage'],
    ['modules', 'mstage'],
    ['packages', 'pstage'],
] as const;

/** The names a graph shows: what each says, and where it is on screen. */
const namesShown = (page: Page, stage: string) =>
    page.locator(`#${stage}`).evaluate((svg) =>
        Array.from(svg.querySelectorAll('.hull-label, .node .label'))
            .filter((t) => !t.classList.contains('crowded'))
            .map((t) => {
                const { left, top, right, bottom, height } = t.getBoundingClientRect();
                return { text: t.textContent ?? '', left, top, right, bottom, height };
            }),
    );

test('names are a readable size in every view, and none covers another', async ({ page }) => {
    for (const [view, stage] of VIEWS) {
        await page.locator(`#v-${view}`).click();
        await expect(page.locator(`#${stage} .node`).first()).toBeVisible();
        const names = await namesShown(page, stage);
        expect(names.length, view).toBeGreaterThan(5);
        for (const n of names) expect(n.height, `${n.text} in ${view}`).toBeGreaterThan(11);
        const covered = names.flatMap((a, i) =>
            names
                .slice(i + 1)
                .filter(
                    (b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 3 && b.top < a.bottom - 3,
                )
                .map((b) => `${a.text} and ${b.text}`),
        );
        expect(covered, view).toEqual([]);
    }
});

test("theorems' names appear as there is room for them", async ({ page }) => {
    await page.locator('#stage').dblclick({ position: { x: 5, y: 5 } });
    await page.waitForTimeout(600);
    const some = page.locator('#stage .node .label:not(.crowded)');
    const all = await page.locator('#stage .node .label').count();
    const far = await some.count();
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(all);
    const b = (await page.locator('#stage').boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -200);
    await expect.poll(() => some.count()).toBeGreaterThan(far + 5);
});

test('everything is in the window, on a phone too, and a draft always has its name', async ({ page }) => {
    for (const size of [
        { width: 1000, height: 800 },
        { width: 390, height: 844 },
    ]) {
        await page.setViewportSize(size);
        for (const [view, stage] of VIEWS) {
            await page.locator(`#v-${view}`).click();
            // On a phone the Packages page is a list, with no graph.
            if (view === 'packages' && size.width < 720) continue;
            await expect(page.locator(`#${stage} .node`).first()).toBeVisible();
            await page.locator(`#${stage}`).dblclick({ position: { x: 5, y: 5 } });
            const out = () =>
                page.locator(`#${stage}`).evaluate((svg) => {
                    const w = svg.getBoundingClientRect();
                    return Array.from(svg.querySelectorAll('.hull > *, .node .body, text:not(.crowded)'))
                        .filter((e) => {
                            const r = e.getBoundingClientRect();
                            return (
                                r.width &&
                                (r.left < w.left - 1 ||
                                    r.right > w.right + 1 ||
                                    r.top < w.top - 1 ||
                                    r.bottom > w.bottom + 1)
                            );
                        })
                        .map((e) => e.textContent || e.getAttribute('class'));
                });
            await expect.poll(out, `${view} at ${size.width}`).toEqual([]);
        }
        await page.locator('#v-beliefs').click();
        for (const name of ['my-beliefs', 'kant-vs-mill'])
            await expect(page.locator('#stage .box-label', { hasText: name })).not.toHaveClass(/crowded/);
    }
});

test('opens on the draft being worked in, and a search lands with its package in view', async ({ page }) => {
    /** How much of the window's height or width the nearest box fills: nothing if it isn't all in it. */
    const fills = (box: string) =>
        page.locator('#stage').evaluate((svg, sel) => {
            const w = svg.getBoundingClientRect();
            const r = svg.querySelector(sel)!.getBoundingClientRect();
            const inside = r.left >= w.left && r.right <= w.right && r.top >= w.top && r.bottom <= w.bottom;
            return inside ? Math.max(r.width / w.width, r.height / w.height) : 0;
        }, box);
    await expect.poll(() => fills('.hull.box.cur')).toBeGreaterThan(0.6);
    await page.locator('#q').fill('saving_lives_permitted');
    await page.locator('#results button[data-key]').first().click();
    await expect(page.locator('#side .in-words')).toBeVisible();
    // Ethics.Mill is one small package: its theorem is in the middle, and its box is all in view.
    await expect
        .poll(() =>
            page.locator('#stage').evaluate((svg) => {
                const w = svg.getBoundingClientRect();
                const b = svg.querySelector('.node.sel .body')!.getBoundingClientRect();
                return Math.hypot(b.x + b.width / 2 - w.x - w.width / 2, b.y + b.height / 2 - w.y - w.height / 2);
            }),
        )
        .toBeLessThan(60);
});

test('a graph is in the window from the moment its page is shown', async ({ page }) => {
    /** Shows a page, and says at once, before the browser does anything else, what of its graph is outside. */
    const outside = (view: string, stage: string) =>
        page.evaluate(
            ([view, stage]) => {
                document.getElementById(`v-${view}`)!.click();
                const svg = document.getElementById(stage!)!;
                const w = svg.getBoundingClientRect();
                // Theorems shows the draft being worked in; the others show everything.
                const what = Array.from(svg.querySelectorAll(view === 'beliefs' ? '.hull.box.cur' : '.node .body'));
                if (!what.length) return ['nothing drawn'];
                return what
                    .map((e) => e.getBoundingClientRect())
                    .filter((r) => r.left < w.left || r.right > w.right || r.top < w.top || r.bottom > w.bottom)
                    .map((r) => `${Math.round(r.x - w.x)},${Math.round(r.y - w.y)}`);
            },
            [view, stage],
        );
    await expect(page.locator('#stage .hull.box.cur')).toBeVisible();
    const order = [VIEWS[1], VIEWS[2], VIEWS[0]];
    for (const [view, stage] of order) expect(await outside(view, stage), `${view}, first shown`).toEqual([]);
    // The window changes size while the other pages are hidden.
    for (const [i, [view, stage]] of order.entries()) {
        await page.setViewportSize({ width: 1250 - 150 * i, height: 850 - 120 * i });
        expect(await outside(view, stage), `${view}, after a resize`).toEqual([]);
    }
});
