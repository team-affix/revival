import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { clickTheorem, expect, fresh, menu, openFolder, rightClick, sampleInHome } from './fixtures';

// What is typed in a form for a theorem or a module: put away and found again, and saved to a file that changed.

/** Opens a copy of the sample my-beliefs, on its own: its Beliefs.ul. */
async function openBeliefs(page: Page): Promise<string> {
    const dir = sampleInHome('my-beliefs');
    await openFolder(page, dir);
    await expect(page.locator('#maplist .ml-row.cur')).toHaveText(/my-beliefs\s*6/);
    return path.join(dir, 'Beliefs.ul');
}
const edit = async (page: Page) => {
    await clickTheorem(page, 'honesty_matters');
    await page.locator('#side [data-act="edit"]').click();
};
const change = (file: string, from: string, to: string) => {
    const was = fs.readFileSync(file, 'utf8');
    expect(was).toContain(from);
    fs.writeFileSync(file, was.replace(from, to));
};

fresh('only Cancel throws away what was typed', async ({ page }) => {
    await openBeliefs(page);
    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await page.fill('#f-name', 'half_written');
    await page.locator('#side .x').click();
    await rightClick(page, 'm:my-beliefs::Beliefs');
    await expect(page.locator('#menu [data-act="create-theorem"]')).toContainText('one is unfinished');
    await expect(page.locator('#menu [data-act="create-module"]')).not.toContainText('unfinished');
    await page.keyboard.press('Escape');
    // Other forms in between, and an edit of its own.
    await edit(page);
    await page.fill('#f-desc', 'Half an edit.');
    await menu(page, 'p:my-beliefs', 'create-module');
    await page.fill('#m-name', 'Half');
    await page.locator('#side .x').click();
    await page.locator('#side [data-act="edit"]').click(); // it is still selected
    await expect(page.locator('#f-desc')).toHaveValue('Half an edit.');
    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await expect(page.locator('#f-name')).toHaveValue('half_written');
    await page.locator('#side .actions [data-act="cancel"]').click();
    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await expect(page.locator('#f-name')).toHaveValue('');
    await menu(page, 'p:my-beliefs', 'create-module');
    await expect(page.locator('#m-name')).toHaveValue('Half');
});

fresh('says so when a theorem changed on disk too, keeps what was typed, and can use it instead', async ({ page }) => {
    const file = await openBeliefs(page);
    await edit(page);
    await page.fill('#f-prop', '\\Y. lies Y => mine Y');
    await expect(page.locator('#f-status')).toHaveClass(/ok/);
    change(file, '\\X. lies X => harms X', '\\X. lies X => theirs X');
    await expect(page.locator('#f-status')).toContainText('theirs X');
    await expect(page.locator('#f-prop')).toHaveValue('\\Y. lies Y => mine Y');
    await expect(page.locator('#f-add')).toBeDisabled();
    await page.locator('#side [data-act="mine"]').click();
    await page.locator('#f-add').click();
    await expect.poll(() => fs.readFileSync(file, 'utf8')).toContain('honesty_matters : \\Y. lies Y => mine Y;');
});

fresh('an edit of a theorem that has gone can be added as a new one', async ({ page }) => {
    const file = await openBeliefs(page);
    await edit(page);
    await page.fill('#f-prop', 'mine now');
    await page.locator('#side .x').click();
    const left = fs.readFileSync(file, 'utf8').split('\n');
    fs.writeFileSync(file, left.filter((l) => !l.includes('honesty_matters')).join('\n')); // and what uses it
    await expect(page.locator('#maplist .ml-row.cur')).toHaveText(/my-beliefs\s*4/);
    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await expect(page.locator('#f-status')).toContainText('no longer in the file');
    await page.locator('#side [data-act="mine"]').click();
    await page.locator('#f-add').click();
    await expect.poll(() => fs.readFileSync(file, 'utf8')).toContain('honesty_matters : mine now;');
});

fresh("a form's message and buttons are always in the window", async ({ page }) => {
    await openBeliefs(page);
    for (const size of [
        { width: 1000, height: 420 },
        { width: 390, height: 700 },
    ]) {
        await page.setViewportSize(size);
        await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
        await page.fill('#f-name', 'x');
        await page.fill('#f-prop', 'nothing_of (');
        await expect(page.locator('#f-status')).not.toBeEmpty();
        for (const top of [0, 10000]) {
            await page.locator('#side').evaluate((el, y) => (el.scrollTop = y), top);
            for (const at of ['#f-status', '#f-add']) await expect(page.locator(at)).toBeInViewport({ ratio: 1 });
        }
        await page.locator('#side .actions [data-act="cancel"]').click();
    }
});
