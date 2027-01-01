import os from 'node:os';
import { expect, menu, more, setPanel, test, theorem } from './fixtures';

test('a theorem is checked as it is typed, and its proposition filled in from its proof', async ({ page }) => {
    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await page.fill('#f-name', 'kant_says_lie_is_wrong');
    await page.fill('#f-proof', 'lying_is_wro');
    await expect(page.locator('#f-status')).toHaveClass(/bad/);
    await page.fill('#f-proof', 'lying_is_wrong lie_to_murderer');
    await expect(page.locator('#f-status')).toContainText('rests on 2 axioms');
    await page.locator('[data-fill]').click();
    await expect(page.locator('#f-prop')).toHaveValue('wrong answering_the_murderer');
});

test('a search for a pattern finds quantified theorems, shown by their own names', async ({ page }) => {
    await page.fill('#q', 'wrong X');
    await expect(page.locator('#results')).toContainText('Matches this pattern');
    await page.fill('#q', 'everyone_loves_someone');
    await page.locator('#results button[data-key]').first().click();
    await expect(theorem(page, 'everyone_loves_someone')).toHaveClass(/\bsel\b/);
    const code = page.locator('#side .fields .formal code').first();
    await expect(code).toHaveText('\\X. exists \\Y. loves X Y');
    // Drawn as typed: no font ligature turns => into one arrow.
    await expect(code).toHaveCSS('font-variant-ligatures', 'none');
    await more(page, '#side');
    await expect(page.locator('#side .pretty')).toHaveText(/for every X\s*exists Y\s*loves X Y/);
});

test('a refutation says that not all of what the contradiction rests on can be true', async ({ page }) => {
    await theorem(page, 'clash').click();
    await more(page, '#side');
    await expect(page.locator('#side .premises li')).toHaveCount(5);
    await page.locator('[data-act="refute"]', { hasText: 'my-beliefs' }).click();
    await page.locator('#f-add').click();
    await expect(page.locator('#side .pretty .pv-rule').first()).toContainText('so not all of them can be true');
    await expect(page.locator('#side')).toContainText('Rests on 0 axioms');
});

test("the samples open as a copy: changing them never changes Revival's own", async ({ page }) => {
    await setPanel(page);
    await expect(page.locator('#pside h2')).toHaveText('my-beliefs');
    await more(page, '#pside');
    await expect(page.locator('#pside .facts dd code').first()).toContainText(os.tmpdir());
});
