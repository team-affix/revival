import fs from 'node:fs';
import { shortCid as short } from '../src/model/packages';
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
/** The map with nothing open, these packages in the node, and all of them in the left column. */
async function nodeHas(page: Page, packages: object[], unread: object[] = []) {
    const api = 'http://127.0.0.1:5001';
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api, version: '1.2.3' } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: { api, version: '1.2.3', packages, unread } }));
    await page.reload();
    await page.locator('#maplist .ml-all').click();
}
const row = (page: Page, cid: string) => page.locator(`#maplist .ml-go[data-box="p:${cid}"]`);

fresh('a nickname is there after a reload, in the list and on the map, as it was typed', async ({ page }) => {
    const { cid } = many(1)[0]!;
    await nodeHas(page, many(3));
    await row(page, cid).click();
    await more(page, '#pside');
    await page.locator('#pside [data-act="nickname"]').click();
    await page.fill('#n-name', 'my <core>');
    await page.keyboard.press('Enter');
    await expect(page.locator('#pside .pkg-nick')).toHaveText('my <core>');
    await page.reload();
    await page.locator('#maplist .ml-all').click();
    await expect(row(page, cid)).toContainText('my <core>');
    await expect(row(page, cid)).toContainText(short(cid));
    await row(page, cid).click();
    await expect(page.locator(`#map .a-package[data-key="p:${cid}"]`)).toContainText('my <core>');
});

fresh('says how a package differs from one holding the same modules', async ({ page }) => {
    await nodeHas(page, many(3));
    await row(page, many(2)[1]!.cid).click();
    await expect(page.locator('#pside .pkg-alike')).toHaveText(
        `Another package holds the same modules. This one adds about_1 to ${short(many(1)[0]!.cid)}; lacks about_0.`,
    );
});

fresh('while it gets what a package needs, it says so, and can be stopped', async ({ page }) => {
    const gone = `bafybei${'c'.repeat(52)}`;
    const { cid } = many(1)[0]!;
    let asked = 0;
    await page.route('**/@revival/get', async (r) => {
        // The first is never answered.
        if (asked++) await r.fulfill({ json: { packages: [], missing: [gone] } });
    });
    await nodeHas(page, [{ cid, deps: [gone], pinned: true, files: { 'A.ul': 'import Gone;\n\nx : a;\n' } }]);
    await row(page, cid).click();
    const why = page.locator('#pside .note.bad').first();
    await expect(why).toContainText('Getting what it needs: …cccccccc');
    await page.locator('#pside [data-act="pkg-cancel"]').click();
    await expect(why).toContainText("Can't be read yet: it needs …cccccccc.");
    await why.locator('button', { hasText: 'Get it' }).click();
    await expect(why).toContainText("which couldn't be found");
});

fresh("says how many of the node's packages couldn't be read, and asks again", async ({ page }) => {
    await nodeHas(page, many(2), [{ cid: `bafybei${'d'.repeat(52)}`, error: 'timed out' }]);
    const line = page.locator('#maplist .ml-unread');
    await expect(line).toHaveText("1 package in your node couldn't be read. Try again");
    const again = page.waitForRequest('**/@revival/node');
    await line.getByRole('button').click();
    await again;
});
