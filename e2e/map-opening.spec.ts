import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import {
    chooseArea,
    current,
    drafts,
    expect,
    fresh as test,
    goTo,
    HOME,
    inHome,
    menu,
    openFolder,
    rightClick,
    sampleInHome,
    setPanel,
} from './fixtures';

/** Starts Revival again, with an IPFS node that has nothing: with no drafts, there is nothing for the map. */
async function nothing(page: Page) {
    await page.route('**/@revival/node', (r) =>
        r.fulfill({ json: { api: 'http://127.0.0.1:5001', version: '1.2.3', packages: [] } }),
    );
    await page.reload();
    await expect(page.locator('#start')).toBeVisible();
}

test('starts with nothing there, saying what Revival is for and what there is to go on with', async ({ page }) => {
    await nothing(page);
    await expect(page.locator('#mapview')).toBeVisible();
    await expect(page.locator('#maplist')).toBeVisible();
    await expect(page.locator('#map .map-box:visible')).toHaveCount(0);
    await expect(page.locator('#start .start-what')).toBeVisible();
    await expect(page.locator('#start [data-act="new-pkg"]')).toBeVisible();
    await expect(page.locator('#maphead')).toBeHidden();
    await expect(page.locator('#start [data-act="pick-open"]')).toBeVisible();
    await rightClick(page, null);
    await expect(page.locator('#menu button')).toHaveText(['New draft', 'Open a draft folder…', 'Open the samples']);
});

test('the first screen opens the samples', async ({ page }) => {
    await nothing(page);
    await page.locator('#start [data-act="open-samples"]').click();
    await expect(page.locator('#map .map-th').first()).toBeVisible();
    await expect(page.locator('#start')).toBeHidden();
});

test('the drafts in the drafts folder are on the map, and one that is broken says why', async ({ page }) => {
    const mine = sampleInHome('my-beliefs');
    const area = path.dirname(mine);
    fs.mkdirSync(path.join(area, 'broken'));
    fs.writeFileSync(path.join(area, 'broken', 'dpm.json'), '{');
    // The drafts folder is chosen in New draft's form.
    await menu(page, null, 'new-pkg');
    await chooseArea(page, area);
    await page.locator('#form [data-act="cancel"]').first().click();
    await expect(drafts(page)).toHaveText([/broken/, /my-beliefs\s*6/]);
    // And the next time Revival starts. What is wrong is said there.
    await page.reload();
    await expect(drafts(page)).toHaveText([/broken/, /my-beliefs\s*6/]);
    await expect(page.locator('#start')).toBeHidden();
    await drafts(page).first().locator('> .ml-go').click();
    await expect(page.locator('#pside')).toContainText('dpm.json');
    await page.locator('#pside [data-act="open-draft"]').click();
    await expect(page.locator('#o-status.bad')).toContainText('dpm.json');
});

test('a new draft goes on to its first module, and what was typed is kept', async ({ page }) => {
    const area = inHome('drafts');
    await menu(page, null, 'new-pkg');
    await page.fill('#k-name', 'first-thoughts');
    await chooseArea(page, area);
    await page.locator('#k-add').click();
    await expect(page.locator('#form h2')).toHaveText('Create module under first-thoughts');
    // The draft's name shows the draft. What was typed is kept, and is there again.
    await page.fill('#m-name', 'Notes');
    await setPanel(page);
    await expect(page.locator('#pside [data-act="pack"]')).toBeVisible();
    await menu(page, 'p:first-thoughts', 'create-module');
    await expect(page.locator('#m-name')).toHaveValue('Notes');
    // And so does it with nothing typed.
    await page.fill('#m-name', '');
    await setPanel(page);
    await expect(page.locator('#pside [data-act="pack"]')).toBeVisible();
});

test('opens a package folder, chosen with the folder picker, with what it depends on', async ({ page }) => {
    const mine = sampleInHome('my-beliefs');
    await openFolder(page, mine);
    await expect(drafts(page)).toHaveText([/my-beliefs\s*6/]);
    await expect(page.locator('#map .a-package.draft')).toHaveCount(1);
    // Another, beside it. The picker starts where it was last.
    await menu(page, null, 'pick-open');
    await expect(page.locator('#picker')).toHaveAttribute('data-path', mine);
    await page.locator('#picker .actions [data-pick="cancel"]').click();
    await openFolder(page, sampleInHome('kant-vs-mill'));
    await expect(drafts(page)).toHaveText([/my-beliefs\s*6/, /kant-vs-mill\s*3/]);
    // The same folder again is the one already open.
    await openFolder(page, mine);
    await expect(drafts(page)).toHaveCount(2);
    await expect(current(page)).toContainText('my-beliefs');
});

test('the folder picker opens only draft folders, and says why one will not open', async ({ page }) => {
    const dir = inHome('mixed');
    fs.mkdirSync(path.join(dir, 'notes'));
    fs.cpSync(path.resolve('samples/sets/my-beliefs'), path.join(dir, 'my-beliefs'), { recursive: true });
    // A package folder whose dependencies aren't installed.
    fs.mkdirSync(path.join(dir, 'broken'));
    fs.writeFileSync(
        path.join(dir, 'broken', 'dpm.json'),
        '{"deps":["bafybeic2kkhn4gj5t7g3dguq6yiekwur46mkfiezag5nersbwxtirrxbhe"]}',
    );
    await menu(page, null, 'pick-open');
    const picker = page.locator('#picker');
    await expect(picker).toHaveAttribute('data-path', HOME);
    await goTo(page, dir);
    await expect(picker.locator('.picker-list button')).toHaveText(['brokendraft', 'my-beliefsdraft', 'notes']);
    await expect(picker.locator('[data-pick="choose"]')).toBeDisabled();
    await expect(picker.locator('.status')).toContainText('Choose a draft folder: they are marked draft.');
    await picker.locator('[data-name="my-beliefs"]').click();
    await expect(picker.locator('[data-pick="choose"]')).toBeEnabled();
    // Up again, by the path at the top, and into the broken one.
    await picker.locator(`.crumbs [data-go="${dir}"]`).click();
    await picker.locator('[data-name="broken"]').click();
    await picker.locator('[data-pick="choose"]').click();
    await expect(page.locator(':is(#start-status, #results)')).toContainText("run 'dpm install'");
    await expect(drafts(page)).toHaveCount(0);
    // Escape closes the picker, choosing nothing.
    await menu(page, null, 'pick-open');
    await expect(picker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
});

test('the drafts folder is chosen with the folder picker, which can make a new folder', async ({ page }) => {
    const dir = inHome('area');
    await menu(page, null, 'new-pkg');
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
    await menu(page, null, 'new-pkg');
    await expect(page.locator('#x-area')).toHaveText(made);
    // A package folder can't be the drafts folder.
    await chooseArea(page, dir);
    fs.writeFileSync(path.join(made, 'dpm.json'), '{"deps":[]}');
    await page.locator('[data-act="pick-area"]').click();
    await page.locator('#picker [data-name="my-drafts"]').click();
    await expect(page.locator('#picker [data-pick="choose"]')).toBeDisabled();
});

test('closing the last draft takes it off the map, and it can be opened again', async ({ page }) => {
    const dir = sampleInHome('my-beliefs');
    await openFolder(page, dir);
    await setPanel(page);
    await page.locator('#pside [data-act="close-ws"]').click();
    await expect(page.locator('#map .a-package.draft')).toHaveCount(0);
    await openFolder(page, dir);
    await expect(drafts(page)).toHaveText([/my-beliefs\s*6/]);
});

test('shows a change made on disk, in a folder that is open', async ({ page }) => {
    const dir = sampleInHome('my-beliefs');
    await openFolder(page, dir);
    await expect(drafts(page)).toHaveText([/my-beliefs\s*6/]);
    fs.appendFileSync(path.join(dir, 'Beliefs.ul'), '\nsaved_in_an_editor : \\X. lies X => wrong X;\n');
    await expect(drafts(page)).toHaveText([/my-beliefs\s*7/]);
});

test('search finds a draft that is not on the map by its name, and opens it', async ({ page }) => {
    const [mine, other] = [sampleInHome('my-beliefs'), sampleInHome('kant-vs-mill')];
    await openFolder(page, other);
    await expect(drafts(page)).toHaveCount(1);
    await openFolder(page, mine);
    await expect(drafts(page)).toHaveCount(2);
    await setPanel(page);
    await page.locator('#pside [data-act="close-ws"]').click();
    await expect(drafts(page)).toHaveText([/kant-vs-mill\s*3/]);
    await page.fill('#q', 'my-bel');
    await page.keyboard.press('Enter');
    await expect(drafts(page)).toHaveText([/kant-vs-mill\s*3/, /my-beliefs\s*6/]);
    // With a draft on the map there is no first screen: why another won't open is said under the search.
    await setPanel(page);
    await page.locator('#pside [data-act="close-ws"]').click();
    fs.rmSync(mine, { recursive: true });
    await page.fill('#q', 'my-bel');
    await page.locator('#results [data-act="open-draft"]').click();
    await expect(page.locator('#results .bad')).toContainText(mine);
});

test('the folder picker is in the window however many folders there are', async ({ page }) => {
    const dir = inHome('many');
    for (let i = 0; i < 70; i++) fs.mkdirSync(path.join(dir, `folder-${i}`));
    await menu(page, null, 'pick-open');
    await goTo(page, dir);
    await expect(page.locator('#picker .picker-list button')).toHaveCount(70);
    for (const size of [
        { width: 1440, height: 1000 },
        { width: 390, height: 500 },
    ]) {
        await page.setViewportSize(size);
        await expect(page.locator('#picker .picker')).toBeInViewport({ ratio: 1 });
        await expect(page.locator('#picker [data-pick="cancel"]').last()).toBeInViewport({ ratio: 1 });
    }
});
