import fs from 'node:fs';
import path from 'node:path';
import { HOME, chooseArea, expect, goTo, inHome, openFolder, sampleInHome, setPanel, fresh as test } from './fixtures';

test('starts in the usual window, empty, with one way to open or create: + Open or create', async ({ page }) => {
    await expect(page.locator('#beliefs')).toBeVisible();
    await expect(page.locator('.views')).toBeVisible();
    await expect(page.locator('#stage .node')).toHaveCount(0);
    await expect(page.locator('#new-btn')).toBeDisabled();
    await expect(page.locator('[data-act="pick-open"]')).toHaveCount(0);
    await page.locator('#scopes [data-act="open-ws"]').click();
    await expect(page.locator('#side [data-act="pick-open"]')).toBeVisible();
    // Nowhere to type a path.
    await expect(page.locator('#side input')).toHaveCount(0);
    // The other views work with nothing open too.
    await page.locator('#v-packages').click();
    await expect(page.locator('#packages')).toHaveClass(/bare/);
});

test('opens a package folder, chosen with the folder picker, with what it depends on', async ({ page }) => {
    const mine = sampleInHome('my-beliefs');
    await openFolder(page, mine);
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/]);
    await expect(page.locator('#stage .hull.box')).toHaveCount(1);
    // Another, beside it. The picker starts where it was last.
    await page.locator('#scopes [data-act="open-ws"]').click();
    await page.locator('#side [data-act="pick-open"]').click();
    await expect(page.locator('#picker')).toHaveAttribute('data-path', mine);
    await page.locator('#picker .actions [data-pick="cancel"]').click();
    await openFolder(page, sampleInHome('kant-vs-mill'));
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/, /kant-vs-mill\s*10/]);
    // The same folder again is the one already open.
    await openFolder(page, mine);
    await expect(page.locator('#scopes .ws')).toHaveCount(2);
    await expect(page.locator('#scopes .ws.cur')).toContainText('my-beliefs');
});

test('the folder picker opens only package folders, and says why one will not open', async ({ page }) => {
    const dir = inHome('mixed');
    fs.mkdirSync(path.join(dir, 'notes'));
    fs.cpSync(path.resolve('samples/sets/my-beliefs'), path.join(dir, 'my-beliefs'), { recursive: true });
    // A package folder whose dependencies aren't installed.
    fs.mkdirSync(path.join(dir, 'broken'));
    fs.writeFileSync(
        path.join(dir, 'broken', 'dpm.json'),
        '{"deps":["bafybeic2kkhn4gj5t7g3dguq6yiekwur46mkfiezag5nersbwxtirrxbhe"]}',
    );
    await page.locator('#scopes [data-act="open-ws"]').click();
    await page.locator('#side [data-act="pick-open"]').click();
    const picker = page.locator('#picker');
    await expect(picker).toHaveAttribute('data-path', HOME);
    await goTo(page, dir);
    await expect(picker.locator('.picker-list button')).toHaveText(['brokenpackage', 'my-beliefspackage', 'notes']);
    await expect(picker.locator('[data-pick="choose"]')).toBeDisabled();
    await expect(picker.locator('.status')).toContainText('Choose a package folder');
    await picker.locator('[data-name="my-beliefs"]').click();
    await expect(picker.locator('[data-pick="choose"]')).toBeEnabled();
    // Up again, by the path at the top, and into the broken one.
    await picker.locator(`.crumbs [data-go="${dir}"]`).click();
    await picker.locator('[data-name="broken"]').click();
    await picker.locator('[data-pick="choose"]').click();
    await expect(page.locator('#o-status.bad')).toContainText("run 'dpm install'");
    await expect(page.locator('#scopes .ws')).toHaveCount(0);
    // Escape closes the picker, choosing nothing.
    await page.locator('#side [data-act="pick-open"]').click();
    await expect(picker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
});

test('the drafts folder is chosen with the folder picker, which can make a new folder', async ({ page }) => {
    const dir = inHome('area');
    await page.locator('#scopes [data-act="open-ws"]').click();
    await page.locator('#side [data-act="new-pkg"]').click();
    await expect(page.locator('#x-area')).toHaveText('Not chosen yet');
    await page.fill('#k-name', 'notes');
    await expect(page.locator('#k-status')).toContainText('Choose a drafts folder');
    await page.locator('[data-act="pick-area"]').click();
    await goTo(page, dir);
    await page.locator('#picker [data-pick="new"]').click();
    await page.locator('#picker .new-folder input').fill('my-drafts');
    await page.locator('#picker .new-folder button').click();
    const made = path.join(dir, 'my-drafts');
    await expect(page.locator('#picker')).toHaveAttribute('data-path', made);
    expect(fs.statSync(made).isDirectory()).toBe(true);
    await page.locator('#picker [data-pick="choose"]').click();
    await expect(page.locator('#x-area')).toHaveText(made);
    await expect(page.locator('#k-status')).toContainText(`Ready: ${made}/notes`);
    // The browser remembers it.
    await page.reload();
    await page.locator('#scopes [data-act="open-ws"]').click();
    await page.locator('#side [data-act="new-pkg"]').click();
    await expect(page.locator('#x-area')).toHaveText(made);
    // A package folder can't be the drafts folder.
    await chooseArea(page, dir);
    fs.writeFileSync(path.join(made, 'dpm.json'), '{"deps":[]}');
    await page.locator('[data-act="pick-area"]').click();
    await page.locator('#picker [data-name="my-drafts"]').click();
    await expect(page.locator('#picker [data-pick="choose"]')).toBeDisabled();
});

test('closing the last belief set leaves the window empty, and it can be opened again', async ({ page }) => {
    await openFolder(page, sampleInHome('my-beliefs'));
    await setPanel(page);
    await page.locator('#side [data-act="close-ws"]').click();
    await expect(page.locator('#stage .node')).toHaveCount(0);
    await page.locator('#scopes [data-act="open-ws"]').click();
    await page.locator('#side [data-act="open-pkg"]', { hasText: 'my-beliefs' }).click();
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/]);
});

test('shows a change made on disk, in a folder that is open', async ({ page }) => {
    const dir = sampleInHome('my-beliefs');
    await openFolder(page, dir);
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/]);
    fs.appendFileSync(path.join(dir, 'Heron7f3a', 'Beliefs.ul'), '\nsaved_in_an_editor : \\X. lies X => wrong X;\n');
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*37/]);
});
