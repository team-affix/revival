// What pinned packages and drafts depend on comes from a real IPFS node by itself, and goes when the node lacks it.
import fs from 'node:fs';
import path from 'node:path';
import {
    draftInHome,
    expect,
    inHome,
    menu,
    openFolder,
    ownRevival,
    setPanel,
    test as base,
    type Own,
} from './fixtures';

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

test('a draft says what it depends on is unavailable, never that it does not check, while no node answers', async ({
    page,
    own,
}) => {
    await own.putDependencies();
    await own.stopNode();
    const dir = draftInHome('my-beliefs');
    await page.goto(own.url);
    await openFolder(page, dir);
    const why = /…\w{8}(, …\w{8}| and …\w{8}| and \d+ more)* unavailable: no IPFS node answers/;
    const says = async () => `${await page.content()} ${(await page.locator('#banner').textContent()) ?? ''}`;
    const draft = page.locator('#map .a-package[data-key="p:my-beliefs"]');
    await expect(page.locator('#banner')).toContainText(why);
    await expect(page.locator('#maplist .ml-row.cur .ml-bad')).toHaveAttribute('title', why);
    await expect(draft.locator('> .map-note')).toContainText(why);
    await setPanel(page);
    await expect(page.locator('#pside .note.bad').first()).toContainText(why);
    await page.locator('#pside [data-act="pack"]').click();
    await expect(page.locator('#pack-status')).toContainText(why);
    expect(await says()).not.toMatch(/doesn't check|not found/i);
    await draft.locator('> .map-head .map-toggle').click(); // closed: only what is under its name is left
    await expect(draft).toContainText('unavailable');
    expect(await says()).not.toMatch(/doesn't check|not found/i);
    // What is really wrong in it is still said.
    fs.writeFileSync(path.join(dir, 'Stray.ul'), 'Shopping list\n');
    await expect(page.locator('#banner')).toContainText('Stray.ul');
    fs.rmSync(path.join(dir, 'Stray.ul'));
    await own.startNode();
    await expect(page.locator('#banner')).toBeHidden({ timeout: 10_000 });
    await expect(page.locator('#maplist .ml-row.cur .ml-bad')).toHaveCount(0);
});

test('a draft says that a module is not found when it lacks no package', async ({ page, own }) => {
    const dir = path.join(inHome('draft'), 'mine');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'dpm.json'), '{"deps": []}');
    fs.writeFileSync(path.join(dir, 'Mine.ul'), 'import Low;\nm = Low.real;\n');
    await page.goto(own.url);
    await openFolder(page, dir);
    await expect(page.locator('#banner')).toContainText('Module Low not found');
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
