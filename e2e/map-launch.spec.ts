import fs from 'node:fs';
import path from 'node:path';
import { type Page, test } from '@playwright/test';
import { chooseArea, drafts, expect, inHome, sampleInHome, showList } from './fixtures';

/** Starts Revival with this drafts folder, chosen before, and these drafts opened before. */
async function launch(page: Page, area: string, before: string[] = []) {
    await page.goto('/');
    await page.evaluate(
        ([folder, paths]) => {
            localStorage.setItem('revival.drafts', folder as string);
            localStorage.setItem('revival.opened', JSON.stringify((paths as string[]).map((p) => ({ path: p }))));
        },
        [area, before],
    );
    await page.reload();
    await expect(page.locator('#map .a-package.draft').first()).toBeVisible();
}
/** A drafts folder with copies of these samples in it. */
function area(...names: string[]) {
    const dir = inHome('area');
    for (const n of names) fs.cpSync(path.resolve('samples/sets', n), path.join(dir, n), { recursive: true });
    return dir;
}
const box = (page: Page, name: string) => page.locator(`#map .a-package[data-key="p:${name}"]`);

test('opens on the map, with every draft and package closed, and only reads', async ({ page }) => {
    const dir = area('my-beliefs', 'kant-vs-mill');
    const elsewhere = sampleInHome('my-beliefs');
    const asked = new Set<string>();
    page.on('request', (r) => {
        const { pathname } = new URL(r.url());
        if (pathname.startsWith('/@revival/')) asked.add(pathname.slice('/@revival/'.length));
    });
    await launch(page, dir, [elsewhere]);
    await expect(page.locator('#map .a-package.draft')).toHaveCount(3);
    await expect(page.locator('#map .a-package:not(.draft)').first()).toBeVisible();
    await expect(page.locator('#map .map-box.open')).toHaveCount(0);
    await expect(page.locator('#start')).toBeHidden();
    await page.waitForTimeout(500);
    expect([...asked].filter((a) => !['open', 'drafts', 'node', 'ping', 'events'].includes(a))).toEqual([]);
});

test('one draft alone is opened', async ({ page }) => {
    await launch(page, area('my-beliefs'));
    await expect(box(page, 'my-beliefs')).toHaveClass(/open/);
    await expect(page.locator('#map .map-th').first()).toBeVisible();
});

test('+ New theorem asks which draft, starting from the last one used, and keeps what was typed', async ({ page }) => {
    await launch(page, area('my-beliefs', 'kant-vs-mill'));
    await showList(page);
    await drafts(page).filter({ hasText: 'my-beliefs' }).locator('.ml-go').click();
    await page.reload();
    await expect(box(page, 'my-beliefs')).toHaveClass(/current/);
    await page.locator('#new-btn').click();
    await expect(page.locator('#f-draft')).toHaveValue('my-beliefs');
    await page.fill('#f-name', 'notes');
    await page.fill('#f-desc', 'Written before choosing.');
    await page.locator('#f-draft').selectOption('kant-vs-mill');
    await expect(page.locator('#form h2')).toHaveText('New theorem in kant-vs-mill');
    await expect(page.locator('#f-name')).toHaveValue('notes');
    await expect(page.locator('#f-desc')).toHaveValue('Written before choosing.');
});

test('a closed draft stays off the map after a restart, with its files, and can come back', async ({ page }) => {
    const dir = area('my-beliefs', 'kant-vs-mill');
    await launch(page, dir);
    await showList(page);
    await drafts(page).filter({ hasText: 'my-beliefs' }).locator('.ml-go').click();
    await page.locator('#pside [data-act="close-ws"]').click();
    await expect(box(page, 'my-beliefs')).toHaveCount(0);
    await page.reload();
    await expect(box(page, 'kant-vs-mill')).toBeVisible();
    await expect(box(page, 'my-beliefs')).toHaveCount(0);
    expect(fs.existsSync(path.join(dir, 'my-beliefs', 'dpm.json'))).toBe(true);
    await showList(page);
    await page.locator('#maplist [data-act="open-ws"]').click();
    await page.locator('#side [data-act="open-draft"]', { hasText: 'my-beliefs' }).click();
    await expect(box(page, 'my-beliefs')).toHaveCount(1);
    await page.reload();
    await expect(box(page, 'my-beliefs')).toBeVisible();
});

test('a draft whose folder is missing says so, and the rest works', async ({ page }) => {
    const dir = area('my-beliefs');
    const gone = path.join(dir, 'moved-away');
    await launch(page, dir, [gone]);
    await expect(box(page, 'moved-away')).toContainText("Its folder can't be read");
    await box(page, 'moved-away').locator('.map-face').first().click();
    await expect(page.locator('#pside')).toContainText(gone);
    await expect(page.locator('#pside [data-act="pack"]')).toHaveCount(0);
    // Nothing is written there: the other draft is the only one to write in.
    await page.locator('#pside [data-act="pkg-close"]').click();
    await page.locator('#new-btn').click();
    await expect(page.locator('#form h2')).toHaveText('New theorem in my-beliefs');
    await expect(page.locator('#f-draft')).toHaveCount(0);
    await page.locator('#form [data-act="cancel"]').first().click();
    // Once the folder is back, it opens.
    fs.cpSync(path.resolve('samples/sets/kant-vs-mill'), gone, { recursive: true });
    await box(page, 'moved-away').locator('.map-face').first().click();
    await page.locator('#pside [data-act="open-draft"]').click();
    await expect(box(page, 'moved-away')).toHaveClass(/open/);
});

test('the drafts show with no node, and do not move when its packages join', async ({ page }) => {
    let answer!: () => void;
    const held = new Promise<void>((done) => (answer = done));
    await page.route('**/@revival/node', async (r) => {
        await held;
        await r.continue();
    });
    await launch(page, area('my-beliefs', 'kant-vs-mill'));
    const at = () => Promise.all(['my-beliefs', 'kant-vs-mill'].map((n) => box(page, n).boundingBox()));
    await page.waitForTimeout(400);
    const before = await at();
    answer();
    await expect(page.locator('#map .a-package:not(.draft)').nth(1)).toBeAttached();
    await page.waitForTimeout(600);
    expect(await at()).toEqual(before);
});

test('whether every package shows is remembered', async ({ page }) => {
    await launch(page, area('my-beliefs', 'kant-vs-mill'));
    const all = page.locator('#maphead [data-act="show-all"]');
    await expect(all).toHaveAttribute('aria-checked', 'true');
    await all.click();
    await page.reload();
    await expect(box(page, 'my-beliefs')).toBeVisible();
    await expect(all).toHaveAttribute('aria-checked', 'false');
});

test('choosing a drafts folder puts its drafts on the map', async ({ page }) => {
    await launch(page, area('my-beliefs'));
    await showList(page);
    await page.locator('#maplist [data-act="open-ws"]').click();
    await page.locator('#side [data-act="new-pkg"]').click();
    await chooseArea(page, area('kant-vs-mill'));
    await expect(page.locator('#map .a-package.draft')).toHaveCount(2);
});
