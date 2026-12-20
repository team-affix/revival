import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, fresh as test } from './fixtures';

const mine = path.resolve('samples/sets/my-beliefs');
/** Opens a folder the one way there is: + Open or create, then its path. */
const open = async (page: import('@playwright/test').Page, dir: string) => {
    if (!(await page.locator('#o-path').isVisible())) await page.locator('#scopes [data-act="open-ws"]').click();
    await page.fill('#o-path', dir);
    await page.locator('.open-path button[type="submit"]').click();
};

test('starts in the usual window, empty, with one way to open or create: + Open or create', async ({ page }) => {
    await expect(page.locator('#beliefs')).toBeVisible();
    await expect(page.locator('.views')).toBeVisible();
    await expect(page.locator('#scope-title')).toHaveText('Nothing open');
    await expect(page.locator('#stage .node')).toHaveCount(0);
    await expect(page.locator('#new-btn')).toBeDisabled();
    await expect(page.locator('.open-path')).toHaveCount(0);
    await page.locator('#scopes [data-act="open-ws"]').click();
    await expect(page.locator('#side .open-path')).toBeVisible();
    // The other views work with nothing open too.
    await page.locator('#v-packages').click();
    await expect(page.locator('#pside h2')).toHaveText('Packages');
});

test('opens a package folder by its path, with what it depends on', async ({ page }) => {
    await open(page, mine);
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/]);
    await expect(page.locator('#stage .hull.box')).toHaveCount(1);
    // Another, beside it, from the panel.
    await open(page, path.resolve('samples/sets/kant-vs-mill'));
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/, /kant-vs-mill\s*10/]);
    // The same folder again is the one already open.
    await open(page, mine);
    await expect(page.locator('#scopes .ws')).toHaveCount(2);
    await expect(page.locator('#scopes .ws.cur')).toContainText('my-beliefs');
});

test('says why a folder will not open', async ({ page }) => {
    await open(page, path.join(os.tmpdir(), 'revival-not-a-folder'));
    await expect(page.locator('.open-path .status.bad')).toContainText('There is no folder at');
    await open(page, '   ');
    await expect(page.locator('.open-path .status.bad')).toContainText('Give the path');
    await expect(page.locator('#scopes .ws')).toHaveCount(0);
});

test('closing the last belief set leaves the window empty, and it can be opened again', async ({ page }) => {
    await open(page, mine);
    await page.locator('[data-act="close-ws"]').first().click();
    await expect(page.locator('#scope-title')).toHaveText('Nothing open');
    await expect(page.locator('#stage .node')).toHaveCount(0);
    await page.locator('#scopes [data-act="open-ws"]').click();
    await page.locator('#side [data-act="open-pkg"]', { hasText: 'my-beliefs' }).click();
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/]);
});

test('shows a change made on disk, in a folder that is open', async ({ page }) => {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'revival-')), 'my-beliefs');
    fs.cpSync(mine, dir, { recursive: true });
    try {
        await open(page, dir);
        await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/]);
        fs.appendFileSync(
            path.join(dir, 'Heron7f3a', 'Beliefs.ul'),
            '\nsaved_in_an_editor : \\X. lies X => wrong X;\n',
        );
        await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*37/]);
    } finally {
        fs.rmSync(path.dirname(dir), { recursive: true });
    }
});
