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
            await expect(page.locator(`#${stage} .node`).first()).toBeVisible();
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
