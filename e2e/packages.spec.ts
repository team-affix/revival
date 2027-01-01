import fs from 'node:fs';
import { expect, fresh, more, test } from './fixtures';

test.skip(({ viewport }) => (viewport?.width ?? 0) <= 720, 'Checked on wide windows; map-page.spec checks phones.');

test('draws each package once, by the CID in dpm.json, and goes from one to its module', async ({ page }) => {
    const deps = ['my-beliefs', 'kant-vs-mill'].flatMap(
        (set) =>
            (JSON.parse(fs.readFileSync(`test/fixtures/drafts/${set}/dpm.json`, 'utf8')) as { deps: string[] }).deps,
    );
    // Both drafts depend on one of them: it is one box.
    expect(new Set(deps).size).toBeLessThan(deps.length);
    for (const cid of new Set(deps)) await expect(page.locator(`#map .a-package[data-key="p:${cid}"]`)).toHaveCount(1);
    await page.locator('#maplist .ml-row.cur > .ml-go').click();
    await more(page, '#pside');
    await page.locator('#pside .chip', { hasText: 'Beliefs' }).click();
    await expect(page.locator('#mside h2')).toHaveText('Beliefs');
});

fresh("says why a package in the node didn't load, and asks again", async ({ page }) => {
    // What the node says, and one package more that it was too slow to give.
    await page.route('**/@revival/node', async (r) => {
        const response = await r.fetch();
        const unread = [{ cid: `bafybei${'d'.repeat(52)}`, error: 'timed out' }];
        await r.fulfill({ response, json: { ...((await response.json()) as object), unread } });
    });
    await page.reload();
    const line = page.locator('#maplist .ml-unread');
    await expect(line).toHaveText('…dddddddd: timed out Try again');
    const again = page.waitForResponse('**/@revival/node');
    await line.getByRole('button').click();
    await again;
});
