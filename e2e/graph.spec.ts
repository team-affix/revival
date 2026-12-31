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
