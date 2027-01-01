import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, fresh, more, test } from './fixtures';

test.skip(({ viewport }) => (viewport?.width ?? 0) <= 720, 'Checked on wide windows; map-page.spec checks phones.');

test('draws each package once, by the CID in dpm.json, and goes from one to its module', async ({ page }) => {
    const deps = ['my-beliefs', 'kant-vs-mill'].flatMap(
        (set) => (JSON.parse(fs.readFileSync(`samples/sets/${set}/dpm.json`, 'utf8')) as { deps: string[] }).deps,
    );
    // Both drafts depend on one of them: it is one box.
    expect(new Set(deps).size).toBeLessThan(deps.length);
    for (const cid of new Set(deps)) await expect(page.locator(`#map .a-package[data-key="p:${cid}"]`)).toHaveCount(1);
    await page.locator('#maplist .ml-row.cur > .ml-go').click();
    await more(page, '#pside');
    await page.locator('#pside .chip', { hasText: 'Beliefs' }).click();
    await expect(page.locator('#mside h2')).toHaveText('Beliefs');
});

const many = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
        cid: `bafybei${'a'.repeat(44)}${String(i).padStart(8, 'z')}`,
        deps: [],
        pinned: i !== 1,
        files: { [`Topic/T${i > 1 ? i : 0}.ul`]: `about_${i} : \\X. p${i} X;\nshared : a;\n` },
    }));
/** The map with nothing open, these packages in the node, and so in the tree. */
async function nodeHas(page: Page, packages: object[], unread: object[] = []) {
    const api = 'http://127.0.0.1:5001';
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api, version: '1.2.3' } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: { api, version: '1.2.3', packages, unread } }));
    await page.reload();
}

fresh("says why a package in the node didn't load, and asks again", async ({ page }) => {
    await nodeHas(page, many(2), [{ cid: `bafybei${'d'.repeat(52)}`, error: 'timed out' }]);
    const line = page.locator('#maplist .ml-unread');
    await expect(line).toHaveText('…dddddddd: timed out Try again');
    const again = page.waitForRequest('**/@revival/node');
    await line.getByRole('button').click();
    await again;
});
