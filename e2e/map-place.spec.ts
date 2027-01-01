// Where things go on the map: the panel about a module in every package stays clear of its boxes, a draft opened beside
// others is gone to, and the search goes by nicknames too.
import type { Page } from '@playwright/test';
import { clickInTree, expect, fresh, pick, sampleInHome } from './fixtures';

// Of no real package: the samples need the real ones.
const ONE = `bafybei${'a'.repeat(44)}sharedb1`;
const TWO = `bafybei${'a'.repeat(44)}sharedb2`;

/** The map, with a node that has two packages with a Topic.Shared each. */
const test = fresh.extend({
    page: async ({ page }, use) => {
        const node = { api: 'http://127.0.0.1:5001', version: '1.2.3' };
        const packages = [
            { cid: ONE, deps: [], pinned: true, files: { 'Topic/Shared.ul': 'first : a;\n' } },
            { cid: TWO, deps: [], pinned: true, files: { 'Topic/Shared.ul': 'second : b;\n' } },
        ];
        await page.route('**/@revival/ping', (r) => r.fulfill({ json: node }));
        await page.route('**/@revival/node', (r) => r.fulfill({ json: { ...node, packages } }));
        await page.goto('/');
        await expect(page.locator('#maplist [data-act="open-ws"]')).toBeVisible();
        await use(page);
    },
});
async function openFolder(page: Page, dir: string) {
    await page.locator('#maplist [data-act="open-ws"]').click();
    await page.locator('#side [data-act="pick-open"]').click();
    await pick(page, dir);
}
const face = (page: Page, key: string) => page.locator(`#map [data-act="box-pick"][data-box="${key}"]`);

for (const [width, height, where] of [
    [1280, 800, 'right'],
    [780, 900, 'bottom'],
] as const)
    test(`the panel about a module everywhere is at the ${where}, off the boxes it is about (${width} wide)`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height });
        await openFolder(page, sampleInHome('my-beliefs'));
        await clickInTree(page, 'Topic.Shared');
        await page.locator('#mside [data-act="everywhere"]').click();
        const panel = page.locator('#mapside');
        await expect(panel).toBeVisible();
        await expect
            .poll(async () => {
                const map = (await page.locator('#map').boundingBox())!;
                const p = (await panel.boundingBox())!;
                const clear = [];
                for (const cid of [ONE, TWO]) {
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

test('a draft opened beside others is gone to', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 500 }); // too low for both drafts
    await openFolder(page, sampleInHome('my-beliefs'));
    await openFolder(page, sampleInHome('kant-vs-mill'));
    await expect
        .poll(async () => {
            const map = (await page.locator('#map').boundingBox())!;
            const b = (await face(page, 'p:kant-vs-mill').boundingBox())!;
            const clash = (await face(page, 't:kant-vs-mill::Debate.Clash.clash').boundingBox())!;
            return b.y >= map.y && clash.y + clash.height <= map.y + map.height;
        })
        .toBe(true);
});

test('the search finds a package by its nickname, and says it', async ({ page }) => {
    await page.evaluate((k) => localStorage.setItem('revival.nicknames', k), JSON.stringify({ [TWO]: 'on sharing' }));
    await page.reload();
    await page.locator('#q').fill('sharing');
    const found = page.locator(`#results [data-act="pkg-of"][data-pkg="${TWO}"]`);
    await expect(found).toContainText('on sharing');
    await found.click();
    await expect(page.locator('#pside')).toContainText('on sharing');
    await expect(face(page, `p:${TWO}`)).toBeVisible();
});
