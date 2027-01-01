import type { Page } from '@playwright/test';
import { clickTheorem, expect, fresh, openSamples, test } from './fixtures';

// The tree in the left column, and a package's or a draft's pop-up there.
const names = [
    'Ethics.Core',
    'Ethics.Kant',
    'Ethics.MurdererAtTheDoor',
    'Logic.Prelude',
    'Topic.Animals',
    'Topic.Climate',
];
const cidOf = (i: number) => `bafybei${'a'.repeat(44)}${String(i).padStart(4, 'z')}7x2i`;
const short = (i: number) => `…${cidOf(i).slice(-8)}`;
/** Forty packages, each module held by several. */
const PACKAGES = Array.from({ length: 40 }, (_, i) => ({
    cid: cidOf(i),
    deps: [],
    pinned: i % 5 > 0,
    files: { [`${names[i % 6]!.replace('.', '/')}.ul`]: `about_${i} : \\X. p${i} X;\n` },
}));

/** The samples open, and forty packages in the node. */
async function openMap(page: Page) {
    const api = 'http://127.0.0.1:5001';
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api, version: '1.2.3' } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: { api, version: '1.2.3', packages: PACKAGES } }));
    await page.goto('/');
    await openSamples(page);
}
const row = (page: Page, key: string) => page.locator(`#maplist .ml-go[data-box="${key}"]`);
const climate = `m:${cidOf(11)}::Topic.Climate`;
const side = '#pside';

fresh('has every package, and a click shows its pop-up and what is in it', async ({ page }) => {
    await openMap(page);
    // Drafts are first, then the packages, which are there at once.
    await expect(page.locator('#maplist .ml-go').first()).toHaveAttribute('data-box', 'p:my-beliefs');
    for (const p of PACKAGES) await expect(row(page, `p:${p.cid}`)).toHaveCount(1);
    await row(page, `p:${cidOf(11)}`).click();
    await expect(page.locator(`${side} h2`)).toHaveText(short(11));
    await row(page, climate).click();
    await expect(page.locator('#mside h2')).toContainText('Topic.Climate');
    const theorem = row(page, `t:${cidOf(11)}::Topic.Climate.about_11`);
    await theorem.click();
    await expect(page.locator('#side .fields .formal code').first()).toHaveText('\\X. p11 X');
    await expect(page.locator('#maplist .ml-row.on > .ml-go')).toHaveText('about_11');
    // Nothing moved, and nothing is cut off at the side.
    const list = page.locator('#maplist');
    expect(await list.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await expect(theorem).toBeInViewport();
});

test('unfolds to what is clicked on the map, and marks it', async ({ page }) => {
    const key = 't:my-beliefs::Trolley.killing_is_wrong';
    await expect(row(page, key)).toHaveCount(0);
    await clickTheorem(page, 'killing_is_wrong');
    await expect(row(page, key)).toHaveAttribute('aria-selected', 'true');
    await expect(row(page, key)).toBeInViewport();
});

fresh('works with the keys alone: filter, move, unfold, fold', async ({ page }) => {
    await openMap(page);
    const filter = page.locator('#maplist').getByRole('searchbox');
    const on = page.locator(':focus');
    await filter.fill('about_11');
    await page.keyboard.press('ArrowDown');
    await expect(on).toHaveAttribute('data-box', `p:${cidOf(11)}`);
    await page.keyboard.press('ArrowRight');
    await expect(on).toHaveAttribute('data-box', climate);
    await page.keyboard.press('ArrowRight');
    await expect(on).toHaveText('about_11');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(on).toHaveAttribute('data-box', climate);
    await expect(on).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowUp');
    await expect(filter).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(filter).toHaveValue('');
    await expect(page.locator('#maplist .ml-go').first()).toHaveAttribute('data-box', 'p:my-beliefs');
});

fresh('names a package by its nickname, and finds it by that and by its CID', async ({ page }) => {
    await openMap(page);
    const filter = page.locator('#maplist .ml-filter');
    await filter.fill(short(6));
    await page.locator('#maplist .ml-p > .ml-go').click();
    await expect(page.locator(`${side} h2`)).toHaveText(short(6));
    await expect(page.locator(`${side} .badge`)).toHaveText('Pinned');
    await page.locator(`${side} summary`).click();
    await page.locator(`${side} [data-act="nickname"]`).click();
    await page.fill('#n-name', 'core, corrected');
    await page.keyboard.press('Enter');
    await expect(page.locator(`${side} .pkg-nick`)).toHaveText('core, corrected');
    await filter.fill('corrected');
    await expect(page.locator('#maplist .ml-p > .ml-go')).toContainText('core, corrected');
});

fresh("a draft's pop-up on the map has all that can be done with a draft", async ({ page }) => {
    await openMap(page);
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

    await draft.click();
    await pop.locator('[data-act="close-ws"]').click();
    await expect(page.locator('#maplist .ml-go', { hasText: 'my-beliefs' })).toHaveCount(0);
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
