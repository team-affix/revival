// Going from one thing to another on the map while a form is open.
import { expect, fresh as test, menu, openSamples } from './fixtures';

test('going to a module or a draft puts the form away, and what was typed is there again', async ({ page }) => {
    await openSamples(page);
    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await page.fill('#f-name', 'half_written');
    // Straight to the button: the form may be over it.
    await page.locator('#maplist .ml-filter').fill('Ethics.Core');
    await page.locator('#maplist [data-box$="::Ethics.Core"]').first().dispatchEvent('click');
    await expect(page.locator('#form')).toHaveCount(0);
    await expect(page.locator('#mside')).toContainText('Ethics.Core');

    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await expect(page.locator('#f-name')).toHaveValue('half_written');
    await page.locator('#maplist .ml-filter').fill('');
    await page.locator('#maplist [data-box="p:kant-vs-mill"]').first().dispatchEvent('click');
    await expect(page.locator('#form')).toHaveCount(0);
    await expect(page.locator('#pside')).toContainText('kant-vs-mill');
});
