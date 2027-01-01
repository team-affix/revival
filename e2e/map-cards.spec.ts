// The one page's cards, its three tabs on a phone, and going to what a search finds.
import { expect, fresh } from './fixtures';
import type { Page } from '@playwright/test';

const test = fresh.extend({
    page: async ({ page }, use) => {
        await page.goto('/?map');
        await page.locator('#start [data-act="open-samples"]').click();
        await expect(page.locator('#start')).toBeHidden();
        await use(page);
    },
});
const phone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 720;
const tab = (page: Page, to: string) =>
    page.locator(`${phone(page) ? '#tabs' : '#maphead'} [data-tab="${to}"]`).click();
/** One of my-beliefs' theorems. */
const card = (page: Page, name: string) =>
    page.locator(`#mapcards .card[data-box^="t:my-beliefs::"][data-box$=".${name}"]`);
const draft = '#mapcards .box-head:has([data-box="p:my-beliefs"])';

test('the cards show the boxes that are open, and open and close them', async ({ page }) => {
    await tab(page, 'cards');
    await expect(card(page, 'harm_is_wrong')).toContainText('Axiom');
    await page.locator(`${draft} .tog`).click();
    await expect(card(page, 'harm_is_wrong')).toHaveCount(0);
    await expect(page.locator(`${draft} .tog`)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(card(page, 'harm_is_wrong')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(card(page, 'harm_is_wrong')).toHaveCount(0);
});

test('the cards show only axioms, or only inferences', async ({ page }) => {
    await tab(page, 'cards');
    await page.locator('#mapcards [data-show="inference"]').click();
    await expect(card(page, 'lie_is_wrong')).toBeVisible();
    await expect(card(page, 'harm_is_wrong')).toHaveCount(0);
    await page.locator('#mapcards [data-show="axiom"]').click();
    await expect(card(page, 'harm_is_wrong')).toBeVisible();
    await expect(card(page, 'lie_is_wrong')).toHaveCount(0);
    // What is gone to shows, whatever the filter.
    await page.locator('#q').fill('lie_is_wrong');
    await page.locator('#results [data-key$="lie_is_wrong"]').first().click();
    await expect(card(page, 'lie_is_wrong')).toHaveClass(/sel/);
});

test('a picked card says what it rests on, and the rest fades', async ({ page }) => {
    await tab(page, 'cards');
    await card(page, 'lie_harms').click();
    await expect(page.locator('#side')).toContainText('Rests on');
    await expect(card(page, 'honesty_matters')).toHaveAttribute('data-rel', 'rests on');
    await expect(card(page, 'killing_is_wrong')).toHaveClass(/faded/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#mapcards .faded')).toHaveCount(0);
});

test('with the keyboard, a card gives its pop-up the keyboard, and gets it back', async ({ page }) => {
    await tab(page, 'cards');
    await card(page, 'harm_is_wrong').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#side')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card(page, 'harm_is_wrong')).toBeFocused();
});

test('shift and a click picks several cards', async ({ page }) => {
    test.skip(phone(page), 'a phone has no shift');
    await tab(page, 'cards');
    await card(page, 'harm_is_wrong').click();
    await card(page, 'killing_is_wrong').click({ modifiers: ['Shift'] });
    await expect(page.locator('#mapcards .card.sel')).toHaveCount(2);
});

test('a search finds a module, and goes to it', async ({ page }) => {
    await page.locator('#q').fill('ethics.kant');
    await page.locator('#results [data-act="box-go"]', { hasText: 'Ethics.Kant' }).click();
    await expect(page.locator('#mside')).toContainText('Ethics.Kant');
});

test('a narrow window shows one tab at a time, and never scrolls sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 750 });
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#maplist')).toBeHidden();
    await page.locator('#tabs [data-tab="list"]').click();
    await expect(page.locator('#maplist')).toBeVisible();
    await expect(page.locator('#new-btn')).toBeVisible();
    await expect(page.locator('#map')).toBeHidden();
    await page.locator('#tabs [data-tab="cards"]').click();
    await expect(page.locator('#mapcards')).toBeVisible();
    await expect(page.locator('#tabs [data-tab="cards"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // What is gone to is on the map, even from the list.
    await page.locator('#tabs [data-tab="list"]').click();
    await page.locator('#q').fill('harm_is_wrong');
    await page.locator('#results [data-key$="harm_is_wrong"]').first().click();
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#side')).toBeVisible();
});

test('shift and a click adds only a theorem of the set being worked in: another leaves the selection', async ({
    page,
}) => {
    await tab(page, 'cards');
    const clash = page.locator('#mapcards .card[data-box="t:kant-vs-mill::Debate.Clash.clash"]');
    const shift = { modifiers: ['Shift' as const] };
    await card(page, 'harm_is_wrong').click();
    // Straight to the button: a pop-up may be over it.
    await clash.dispatchEvent('click', { shiftKey: true, detail: 1 });
    await expect(page.locator('#mapcards .card.sel')).toHaveCount(1);
    await expect(card(page, 'harm_is_wrong')).toHaveClass(/sel/);
    await page.keyboard.press('Escape');
    await clash.click(shift); // with nothing picked, it is picked alone
    await expect(clash).toHaveClass(/sel/);
});

test('a phone shows a form opened from the list', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 750 });
    await page.locator('#tabs [data-tab="list"]').click();
    await page.locator('#new-btn').click();
    await expect(page.locator('#f-name')).toBeVisible();
    await expect(page.locator('#f-name')).toBeInViewport();
    await page.locator('#side [data-act="cancel"]').first().click();
    await expect(page.locator('#maplist')).toBeVisible();
});

test('on a phone, the pop-up of what is picked is not over the list', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 750 });
    await page.locator('#tabs [data-tab="list"]').click();
    await page.locator('#maplist [data-act="box-go"][data-box="p:kant-vs-mill"]').click();
    await expect(page.locator('#pside')).toBeVisible();
    await page.locator('#tabs [data-tab="list"]').click();
    await expect(page.locator('#pside')).toBeHidden();
    // The panel to open a draft is not a form, but is opened from there.
    await page.locator('#maplist [data-act="open-ws"]').click();
    await expect(page.locator('#side [data-act="pick-open"]')).toBeInViewport();
    await page.locator('#side [data-act="cancel"]').first().click();
    await page.locator('#tabs [data-tab="map"]').click();
    await expect(page.locator('#pside')).toBeVisible();
});

test('on a phone, a theorem added from the list is shown on the map', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 750 });
    await page.locator('#tabs [data-tab="list"]').click();
    await page.locator('#new-btn').click();
    await page.locator('#f-name').fill('added_here');
    await page.locator('#f-prop').fill('added here');
    await page.locator('#f-add').click();
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#side')).toContainText('added_here');
});
