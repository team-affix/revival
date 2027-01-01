import fs from 'node:fs';
import path from 'node:path';
import { type Page, test } from '@playwright/test';
import { alone, chooseArea, expect, inHome, menu, rightClick, draftInHome, showList } from './fixtures';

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
/** A drafts folder with copies of these drafts in it. */
function area(...names: string[]) {
    const dir = inHome('area');
    for (const n of names) fs.cpSync(path.resolve('test/fixtures/drafts', n), path.join(dir, n), { recursive: true });
    return dir;
}
const box = (page: Page, name: string) => page.locator(`#map .a-package[data-key="p:${name}"]`);

test('opens on the map, with every draft and package closed, and only reads', async ({ page }) => {
    const dir = area('my-beliefs', 'kant-vs-mill');
    const elsewhere = draftInHome('my-beliefs');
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
    expect([...asked].filter((a) => !['open', 'drafts', 'node', 'ping', 'events', 'get'].includes(a))).toEqual([]);
});

test('one draft alone is opened', async ({ page }) => {
    await launch(page, area('my-beliefs'));
    await expect(box(page, 'my-beliefs')).toHaveClass(/open/);
    await expect(page.locator('#map .map-th').first()).toBeVisible();
});

test('a draft shows while its folder is there, and says why it does not load', async ({ page }) => {
    const dir = area('my-beliefs', 'kant-vs-mill');
    const gone = path.join(dir, 'moved-away');
    const manifest = path.join(dir, 'kant-vs-mill', 'dpm.json');
    const good = fs.readFileSync(manifest, 'utf8');
    fs.writeFileSync(manifest, '{');
    await launch(page, dir, [gone]);
    const broken = box(page, 'kant-vs-mill');
    await expect(broken).toBeVisible();
    await expect(box(page, 'moved-away')).toHaveCount(0);
    await broken.locator('.map-face').first().click();
    const pop = page.locator('#pside');
    await expect(pop.locator('.note.bad')).toContainText('dpm.json');
    await expect(pop).toContainText(path.join(dir, 'kant-vs-mill'));
    await expect(pop.locator('[data-act="pack"]')).toHaveCount(0);
    // Nothing is created there.
    await rightClick(page, 'p:kant-vs-mill');
    await expect(page.locator('#menu button')).toHaveText(['Try again']);
    await page.keyboard.press('Escape');
    // Mended, it opens; and one that was gone is there again once its folder is.
    fs.writeFileSync(manifest, good);
    await broken.locator('.map-face').first().click();
    await pop.locator('[data-act="open-draft"]').click();
    await expect(broken).toHaveClass(/open/);
    fs.cpSync(path.resolve('test/fixtures/drafts/my-beliefs'), gone, { recursive: true });
    await page.reload();
    await expect(box(page, 'moved-away')).toBeVisible();
});

test('a draft closed in an earlier Revival shows again', async ({ page }) => {
    const dir = draftInHome('my-beliefs');
    await page.goto('/');
    await page.evaluate((p) => localStorage.setItem('revival.opened', JSON.stringify([{ path: p, off: true }])), dir);
    await page.reload();
    await expect(box(page, 'my-beliefs')).toBeVisible();
});

alone('the drafts show with no node, and do not move when its packages join', async ({ page, own }) => {
    await own.putDependencies();
    const other = await own.pack({ 'Base.ul': 'base : a;\n' });
    await own.stopNode();
    await launch(page, area('my-beliefs', 'kant-vs-mill'));
    // On the map: without the node there is a banner above it, and under each draft that it doesn't check.
    const at = async () => {
        const map = (await page.locator('#map').boundingBox())!;
        const places = [];
        for (const name of ['my-beliefs', 'kant-vs-mill']) {
            const b = (await box(page, name).boundingBox())!;
            places.push([Math.round(b.x + b.width / 2 - map.x), Math.round(b.y - map.y)]);
        }
        return places;
    };
    await page.waitForTimeout(400);
    const before = await at();
    await own.startNode();
    await expect(box(page, other)).toBeAttached({ timeout: 8000 });
    await page.waitForTimeout(600);
    expect(await at()).toEqual(before);
});

test('choosing a drafts folder puts its drafts on the map', async ({ page }) => {
    await launch(page, area('my-beliefs'));
    await showList(page);
    await menu(page, null, 'new-pkg');
    await chooseArea(page, area('kant-vs-mill'));
    await expect(page.locator('#map .a-package.draft')).toHaveCount(2);
});
