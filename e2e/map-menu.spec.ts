import fs from 'node:fs';
import path from 'node:path';
import { expect, fresh, menu, openFolder, rightClick, sampleInHome, test } from './fixtures';

// What a right-click shows, in the left column and on the map (src/map/menu.ts).

const items = '#menu [role="menuitem"]';
const CREATE = ['Create theorem under this', 'Create module under this'];

test('a right-click on a module creates a theorem or a module under it, on the map and in the left column', async ({
    page,
}) => {
    for (const where of ['#map', '#maplist']) {
        await page.locator(`${where} [data-box="m:my-beliefs::Beliefs"]`).first().dispatchEvent('contextmenu');
        await expect(page.locator(items)).toHaveText(CREATE);
        await page.keyboard.press('Escape');
        await expect(page.locator('#menu')).toHaveCount(0);
    }
    await rightClick(page, 'p:my-beliefs');
    await expect(page.locator(items)).toHaveText(['Create module under this']);
    await rightClick(page, 't:my-beliefs::Beliefs.harm_is_wrong');
    await expect(page.locator(items)).toHaveText(['Edit']);
    await page.locator(items).click();
    await expect(page.locator('#f-name')).toHaveValue('harm_is_wrong');
});

test('what is in a package has no Create in its menu', async ({ page }) => {
    await rightClick(page, 'm:my-beliefs::Beliefs');
    await expect(page.locator(items)).toHaveCount(2);
    const packed = page.locator(':is(#maplist, #map) [data-box^="p:bafy"]').first();
    await packed.dispatchEvent('contextmenu');
    await expect(page.locator('#menu [data-act="unpack"]')).toBeVisible();
    await expect(page.locator('#menu [data-act^="create-"]')).toHaveCount(0);
});

fresh('a module is created under another, and a theorem under that', async ({ page }) => {
    const dir = sampleInHome('my-beliefs');
    await openFolder(page, dir);
    await menu(page, 'm:my-beliefs::Beliefs', 'create-module');
    await expect(page.locator('#form h2')).toHaveText('Create module under Beliefs');
    await expect(page.locator('#form .under')).toHaveText('Beliefs.');
    await page.fill('#m-name', 'Core');
    await page.locator('#m-add').click();
    await expect.poll(() => fs.existsSync(path.join(dir, 'Beliefs', 'Core.ul'))).toBe(true);
    await menu(page, 'm:my-beliefs::Beliefs.Core', 'create-theorem');
    await expect(page.locator('#form h2')).toHaveText('Create theorem under Beliefs.Core');
    await page.fill('#f-name', 'first');
    await page.fill('#f-prop', 'a');
    await page.locator('#f-add').click();
    await expect.poll(() => fs.readFileSync(path.join(dir, 'Beliefs', 'Core.ul'), 'utf8')).toContain('first : a;');
});

test('the menu works with the keyboard, and goes when something else is pressed', async ({ page }) => {
    await rightClick(page, 'm:my-beliefs::Beliefs');
    await expect(page.locator(items).first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(items).nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#m-name')).toBeFocused();
    await rightClick(page, null);
    await expect(page.locator(items)).toHaveText(['New draft', 'Open a draft folder…', 'Open the samples']);
    await page.locator('#m-name').click();
    await expect(page.locator('#menu')).toHaveCount(0);
});
