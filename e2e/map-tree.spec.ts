import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { shortCid as short } from '../src/model/packages';
import { clickTheorem, drafts, draftInHome, expect, fresh, openFolder, test } from './fixtures';

// The tree in the left column, and a package's or a draft's pop-up there. The packages are the test node's own.
const ETHICS_CORE = 'bafybeidcttlt7ghkvgqopjjvf6hgxbbrzctpv76jxgk73bf33xnf6hlzq4'; // not pinned: KANT depends on it
const KANT = 'bafybeifdml4i7knwfjiwn54t4gcxkaxmj5dazr3etsqj6yd56asrk5uqru';
const kant = `m:${KANT}::Ethics.Kant`;
/** No node has it. */
const NOWHERE = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';

const row = (page: Page, key: string) => page.locator(`#maplist .ml-go[data-box="${key}"]`);
const arrow = (page: Page, key: string) => page.locator(`#maplist .ml-fold[data-fold="${key}"]`);
const expanded = (page: Page, key: string) => expect(row(page, key)).toHaveAttribute('aria-expanded', 'true');
const collapsed = (page: Page, key: string) => expect(row(page, key)).toHaveAttribute('aria-expanded', 'false');
const onMap = (page: Page, key: string) => page.locator(`#map .map-toggle[data-box="${key}"]`);
const side = '#pside';

fresh('a click on a row selects it, here and on the map, and expands nothing', async ({ page }) => {
    await row(page, `p:${KANT}`).click();
    await expect(page.locator(`${side} h2`)).toHaveText(short(KANT));
    await expect(row(page, `p:${KANT}`)).toHaveAttribute('aria-selected', 'true');
    await collapsed(page, `p:${KANT}`);
    await expect(onMap(page, `p:${KANT}`)).toHaveAttribute('aria-expanded', 'false');
});

fresh('an arrow expands, here and on the map, and selects nothing', async ({ page }) => {
    await arrow(page, `p:${KANT}`).click();
    await expanded(page, `p:${KANT}`);
    await expect(onMap(page, `p:${KANT}`)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#maplist [aria-selected="true"]')).toHaveCount(0);
    await expect(page.locator(side)).toBeHidden();
    // And the other way: collapsed on the map, it is collapsed here.
    await onMap(page, `p:${KANT}`).dispatchEvent('click');
    await collapsed(page, `p:${KANT}`);
});

fresh('a theorem picked in the tree shows its pop-up, and nothing moves', async ({ page }) => {
    await arrow(page, `p:${KANT}`).click();
    await row(page, kant).click();
    await expect(page.locator('#mside h2')).toContainText('Ethics.Kant');
    await expanded(page, kant); // a package's only module expands with it
    const theorem = row(page, `t:${KANT}::Ethics.Kant.lying_is_wrong`);
    await theorem.click();
    await expect(page.locator('#side')).toContainText('lying_is_wrong');
    await expect(page.locator('#maplist .ml-row.on > .ml-go')).toHaveText('lying_is_wrong');
    // Nothing is cut off at the side.
    expect(await page.locator('#maplist').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await expect(theorem).toBeInViewport();
});

fresh('the filter leaves the map, and what is expanded, as they were', async ({ page }) => {
    await arrow(page, `p:${ETHICS_CORE}`).click();
    const filter = page.locator('#maplist .ml-filter');
    await filter.fill('lying_is_wrong');
    await expanded(page, kant);
    await expect(onMap(page, `p:${KANT}`)).toHaveAttribute('aria-expanded', 'false');
    await filter.fill('');
    await collapsed(page, `p:${KANT}`);
    await expanded(page, `p:${ETHICS_CORE}`);
});

fresh('Collapse all collapses everything, here and on the map', async ({ page }) => {
    const all = page.getByRole('button', { name: 'Collapse all' });
    await expect(all).toBeDisabled();
    await arrow(page, `p:${KANT}`).click();
    await arrow(page, `p:${ETHICS_CORE}`).click();
    await all.click();
    await expect(page.locator('#maplist .ml-row.open')).toHaveCount(0);
    await expect(page.locator('#map .map-toggle[aria-expanded="true"]')).toHaveCount(0);
    await expect(all).toBeDisabled();
});

fresh('says what is not pinned, and what is unavailable, and who depends on it', async ({ page }) => {
    await expect(row(page, `p:${ETHICS_CORE}`).getByRole('img')).toHaveAccessibleName('Not pinned');
    await expect(row(page, `p:${KANT}`).getByRole('img')).toHaveCount(0);

    const dir = draftInHome('my-beliefs');
    const file = path.join(dir, 'dpm.json');
    const dpm = JSON.parse(fs.readFileSync(file, 'utf8')) as { deps: string[] };
    fs.writeFileSync(file, JSON.stringify({ deps: [...dpm.deps, NOWHERE] }));
    await openFolder(page, dir);
    const gone = row(page, `p:${NOWHERE}`);
    await expect(gone).toContainText('Unavailable: could not be located');
    await expect(gone.getByRole('img')).toHaveAccessibleName('Not pinned');
    await expect(arrow(page, `p:${NOWHERE}`)).toHaveCount(0);
    await gone.click();
    const pop = page.locator(side);
    await expect(pop.locator('h2')).toHaveText(short(NOWHERE));
    await expect(pop.getByRole('button', { name: 'Try again' })).toBeVisible();
    // The draft that depends on it still shows, and says which one it is.
    await pop.locator('.chip', { hasText: 'my-beliefs' }).click();
    await expect(pop.locator('h2')).toHaveText('my-beliefs');
    await expect(pop).toContainText(`${short(NOWHERE)} unavailable: could not be located. Try again`);
    await expect(drafts(page).getByRole('img')).toHaveAccessibleName(
        `${short(NOWHERE)} unavailable: could not be located`,
    );
});

test('expands to what is selected elsewhere, and marks it', async ({ page }) => {
    const key = 't:my-beliefs::Trolley.killing_is_wrong';
    const selected = async () => {
        await expect(row(page, key)).toHaveAttribute('aria-selected', 'true');
        await expect(row(page, key)).toBeInViewport();
    };
    await clickTheorem(page, 'killing_is_wrong');
    await selected();
    await page.getByRole('button', { name: 'Collapse all' }).click();
    await expect(row(page, key)).toHaveCount(0);
    await page.keyboard.type('killing_is_wrong');
    await page.locator('#results button').first().click();
    await selected();
});

fresh('works with the keys alone: filter, move, expand, collapse', async ({ page }) => {
    const filter = page.locator('#maplist').getByRole('searchbox');
    const on = page.locator(':focus');
    await filter.fill('lying_is_wrong');
    await page.keyboard.press('ArrowDown');
    await expect(on).toHaveAttribute('data-box', `p:${KANT}`);
    await page.keyboard.press('ArrowRight');
    await expect(on).toHaveAttribute('data-box', kant);
    await page.keyboard.press('ArrowRight');
    await expect(on).toHaveText('lying_is_wrong');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(on).toHaveAttribute('data-box', kant);
    await expect(on).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowUp');
    await expect(filter).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(filter).toHaveValue('');
    await collapsed(page, `p:${KANT}`);
});

test("a draft's pop-up on the map has all that can be done with a draft", async ({ page }) => {
    const draft = page.locator('#maplist .ml-row.cur > .ml-go');
    await draft.click();
    const pop = page.locator(side);
    await expect(pop.locator('h2')).toHaveText('my-beliefs');
    await expect(pop.locator('[data-act="pack"]')).toBeVisible();

    await pop.locator('[data-act="deps"]').click();
    await expect(page.locator('#side #deps')).toBeVisible();
    await expect(pop).toBeHidden(); // the form is there instead of it
    await page.locator('#side [data-act="cancel"]').first().click();

    await draft.click();
    await pop.locator('[data-act="create-module"]').click();
    await expect(page.locator('#m-name')).toBeVisible();
    await expect(pop).toBeHidden();
    await page.locator('#side [data-act="cancel"]').first().click();
});

test('a finger held on a row opens its menu, and lifting it clicks nothing', async ({ page }) => {
    const module = row(page, 'm:my-beliefs::Beliefs');
    await module.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 60, clientY: 150 });
    await expect(page.locator('#menu')).toContainText('Create theorem under this');
    await module.dispatchEvent('pointerup', { pointerType: 'touch' });
    await module.dispatchEvent('click');
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#mside')).toBeHidden();
});
