import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, fresh as test } from './fixtures';

const mine = path.resolve('samples/sets/my-beliefs');
const open = async (page: import('@playwright/test').Page, dir: string) => {
    await page.fill('#o-path', dir);
    await page.locator('.open-path button[type="submit"]').click();
};

test('starts with nothing open, and nothing to show but a way to open a folder', async ({ page }) => {
    await expect(page.locator('#pkg')).toContainText('No folder open');
    await expect(page.locator('#beliefs')).toBeHidden();
    await expect(page.locator('.views')).toBeHidden();
    await expect(page.locator('#new-btn')).toBeHidden();
    await expect(page.locator('#welcome .open-path')).toBeVisible();
});

test('opens a package folder by its path, with what it depends on', async ({ page }) => {
    await open(page, mine);
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/]);
    await expect(page.locator('#stage .hull.box')).toHaveCount(1);
    // Another, beside it, from the panel.
    await page.locator('[data-act="open-ws"]').click();
    await open(page, path.resolve('samples/sets/kant-vs-mill'));
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/, /kant-vs-mill\s*10/]);
    // The same folder again is the one already open.
    await page.locator('[data-act="open-ws"]').click();
    await open(page, mine);
    await expect(page.locator('#scopes .ws')).toHaveCount(2);
    await expect(page.locator('#scopes .ws.cur')).toContainText('my-beliefs');
});

test('says why a folder will not open', async ({ page }) => {
    await open(page, path.join(os.tmpdir(), 'revival-not-a-folder'));
    await expect(page.locator('.open-path .status.bad')).toContainText('There is no folder at');
    await open(page, '   ');
    await expect(page.locator('.open-path .status.bad')).toContainText('Give the path');
    await expect(page.locator('#welcome')).toBeVisible();
});

test('closing the last belief set goes back to the start, where it can be opened again', async ({ page }) => {
    await open(page, mine);
    await page.locator('[data-act="close-ws"]').first().click();
    await expect(page.locator('#welcome')).toBeVisible();
    await page.locator('#welcome [data-act="open-pkg"]', { hasText: 'my-beliefs' }).click();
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
