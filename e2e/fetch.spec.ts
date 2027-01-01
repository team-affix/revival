// What pinned packages and drafts depend on comes from a real IPFS node by itself, and goes when the node lacks it.
import fs from 'node:fs';
import path from 'node:path';
import { expect, inHome, openFolder, ownRevival, test as base, type Own } from './fixtures';

const test = base.extend<{ own: Own }>({
    page: async ({ browser }, use) => {
        const page = await browser.newPage(); // not the one the other tests start on
        await use(page);
        await page.close();
    },
    // eslint-disable-next-line no-empty-pattern -- Playwright wants a pattern here.
    own: async ({}, use) => {
        const own = await ownRevival();
        await use(own);
        await own.stop();
    },
});

test('a dependency removed from the node goes from there to unavailable, by itself', async ({ page, own }) => {
    test.setTimeout(90_000);
    const low = await own.pack({ 'Low.ul': 'l : good ex;\n' }, [], false);
    const high = await own.pack({ 'High.ul': 'import Low;\nh : good why;\n' }, [low]);
    await page.goto(own.url);
    const row = (cid: string) => page.locator(`#maplist [data-box="p:${cid}"]`).first();
    await expect(row(high)).toBeVisible();
    await expect(row(low)).toBeVisible();
    const box = page.locator(`#map [data-box="p:${high}"]`).first();
    await expect(box).toBeVisible();
    own.remove(low);
    // Revival asks the node again every few seconds: nothing is clicked.
    await expect.poll(() => page.content(), { timeout: 10_000 }).toContain('could not be located');
    await expect(row(high)).toBeVisible();
});

test('a draft shows what its dependencies are in the node, whatever its deps/ holds', async ({ page, own }) => {
    const low = await own.pack({ 'Low.ul': 'real : good ex;\n' }, [], false);
    const dir = path.join(inHome('draft'), 'mine');
    fs.mkdirSync(path.join(dir, 'deps', low), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dpm.json'), JSON.stringify({ deps: [low] }));
    fs.writeFileSync(path.join(dir, 'Mine.ul'), 'import Low;\nm = Low.real;\n');
    fs.writeFileSync(path.join(dir, 'deps', low, 'dpm.json'), '{"deps":[]}');
    fs.writeFileSync(path.join(dir, 'deps', low, 'Low.ul'), 'altered : good ex;\n');
    await page.goto(own.url);
    await openFolder(page, dir);
    await expect(page.locator('#map [data-box="t:mine::Mine.m"]').first()).toBeVisible();
    fs.rmSync(path.join(dir, 'deps'), { recursive: true });
    await page.reload();
    await expect(page.locator(`#maplist [data-box="p:${low}"]`).first()).toBeVisible();
    await expect(page.locator('#maplist')).not.toContainText('altered');
    expect(own.ipfs('pin', 'ls', '--type=recursive', '-q')).not.toContain(low);
});
