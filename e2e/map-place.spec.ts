// Where things go on the map: the panel about a module in every package stays clear of its boxes, a draft opened beside
// others is gone to.
import type { Page } from '@playwright/test';
import { alone, clickInTree, expect, menu, pick, draftInHome } from './fixtures';

/** The map, with a node that has two packages with a Topic.Shared each, and what the drafts depend on. */
const test = alone.extend<{ two: string[] }>({
    two: async ({ page, own }, use) => {
        await own.putDependencies();
        const two = [
            await own.pack({ 'Topic/Shared.ul': 'first : a;\n' }),
            await own.pack({ 'Topic/Shared.ul': 'second : b;\n' }),
        ];
        await page.reload();
        for (const cid of two) await expect(page.locator(`#maplist [data-box="p:${cid}"]`).first()).toBeVisible();
        await use(two);
    },
});
async function openFolder(page: Page, dir: string) {
    await menu(page, null, 'pick-open');
    await pick(page, dir);
}
const face = (page: Page, key: string) => page.locator(`#map [data-act="box-pick"][data-box="${key}"]`);

for (const [width, height, where] of [
    [1280, 800, 'right'],
    [780, 900, 'bottom'],
] as const)
    test(`the panel about a module everywhere is at the ${where}, off the boxes it is about (${width} wide)`, async ({
        page,
        two,
    }) => {
        await page.setViewportSize({ width, height });
        await openFolder(page, draftInHome('my-beliefs'));
        await clickInTree(page, 'Topic.Shared');
        await page.locator('#mside [data-act="everywhere"]').click();
        const panel = page.locator('#mapside');
        await expect(panel).toBeVisible();
        await expect
            .poll(async () => {
                const map = (await page.locator('#map').boundingBox())!;
                const p = (await panel.boundingBox())!;
                const clear = [];
                for (const cid of two) {
                    const b = (await face(page, `p:${cid}`).boundingBox())!;
                    clear.push(
                        b.x >= map.x &&
                            b.y >= map.y &&
                            (where === 'right' ? b.x + b.width <= p.x : b.y + b.height <= p.y),
                    );
                }
                return clear;
            })
            .toEqual([true, true]);
        const view = (await page.locator('#mapview').boundingBox())!;
        const p = (await panel.boundingBox())!;
        expect(view.x + view.width - p.x - p.width).toBeLessThan(12);
        if (where === 'bottom') expect(view.y + view.height - p.y - p.height).toBeLessThan(12);
    });

test('a draft opened beside others is gone to', async ({ page, two }) => {
    expect(two).toHaveLength(2);
    await page.setViewportSize({ width: 1000, height: 500 }); // too low for both drafts
    await openFolder(page, draftInHome('my-beliefs'));
    await openFolder(page, draftInHome('kant-vs-mill'));
    await expect
        .poll(async () => {
            const map = (await page.locator('#map').boundingBox())!;
            const b = (await face(page, 'p:kant-vs-mill').boundingBox())!;
            const clash = (await face(page, 't:kant-vs-mill::Debate.Clash.clash').boundingBox())!;
            return b.y >= map.y && clash.y + clash.height <= map.y + map.height;
        })
        .toBe(true);
});
