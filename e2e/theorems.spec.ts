import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clickTheorem, expect, more, openSamples, setPanel, test } from './fixtures';

test('opens both sample belief sets side by side', async ({ page }) => {
    await expect(page.locator('#scopes .ws')).toHaveText([/my-beliefs\s*36/, /kant-vs-mill\s*10/]);
    await expect(page.locator('#stage .hull.box')).toHaveCount(2);
    // Nothing shows beside the graph until something is clicked.
    await expect(page.locator('#side')).toBeHidden();
    await setPanel(page);
    await expect(page.locator('#side h2')).toHaveText('my-beliefs');
    await page.locator('#side [data-act="close"]').click();
    await expect(page.locator('#side')).toBeHidden();
});

test('shows a theorem as Unilog has it, and under More laid out, with its proof step by step', async ({ page }) => {
    await clickTheorem(page, 'lie_is_wrong');
    const side = page.locator('#side');
    await expect(side.locator('.badge')).toHaveText('∴ Inference');
    // First its proposition, its proof and its name, in Unilog's own syntax.
    await expect(side.locator('.fields h3')).toHaveText(['Proposition', 'Proof', 'Name']);
    await expect(side.locator('.fields .formal code')).toHaveText([
        'wrong answering_the_murderer',
        'lying_is_wrong lie_to_murderer',
        'lie_is_wrong',
    ]);
    // Drawn as typed: no font ligature turns => into one arrow.
    expect(
        await side
            .locator('.fields .formal code')
            .first()
            .evaluate((el) => getComputedStyle(el).fontVariantLigatures),
    ).toBe('none');
    // Laid out, and the proof step by step, a click away: More.
    await expect(side.locator('.steps')).toBeHidden();
    await more(page, '#side');
    await expect(side.locator('.steps')).toContainText(
        'if lies answering_the_murderer, then wrong answering_the_murderer',
    );
    await expect(side.locator('.steps')).toContainText('so wrong answering_the_murderer');
    await side.locator('.st-ref', { hasText: 'lying_is_wrong' }).click();
    await expect(side.locator('.pretty')).toContainText('for every X');
    await expect(side.locator('.badge')).toHaveText('Axiom');
});

test('keeps a refutation of a contradiction in another set, resting on nothing', async ({ page }) => {
    await page.locator('#scopes .ws', { hasText: 'kant-vs-mill' }).click();
    await page.locator('#side .links button', { hasText: 'clash' }).click();
    await more(page, '#side');
    await expect(page.locator('#side .badge')).toHaveText('⊥ Contradiction');
    await expect(page.locator('#side .premises li')).toHaveCount(5);
    await page.locator('[data-act="refute"]', { hasText: 'my-beliefs' }).click();
    await expect(page.locator('#f-name')).toHaveValue('clash_refuted');
    await expect(page.locator('#f-status')).toContainText('rests on no axioms');
    await page.locator('#f-add').click();
    await expect(page.locator('#side .pretty .pv-rule').first()).toContainText('so not all of them can be true');
    await expect(page.locator('#side')).toContainText('Rests on 0 axioms');
});

test('writes a new theorem, checked as it is typed', async ({ page }) => {
    await page.locator('#new-btn').click();
    await page.fill('#f-name', 'kant_says_lie_is_wrong');
    await page.fill('#f-proof', 'lying_is_wro');
    await expect(page.locator('#f-status')).toHaveClass(/bad/);
    await page.fill('#f-proof', 'lying_is_wrong lie_to_murderer');
    await expect(page.locator('#f-status')).toContainText('rests on 2 axioms');
    await page.locator('[data-fill]').click();
    await expect(page.locator('#f-prop')).toHaveValue('wrong answering_the_murderer');
    await page.locator('#f-add').click();
    await expect(page.locator('#side .badge')).toHaveText('∴ Inference');
    await expect(page.locator('#scopes .ws').first()).toContainText('37');
});

test('adds a module, shown before it has theorems', async ({ page }) => {
    await page.locator('[data-act="new-module"]').click();
    await page.fill('#m-name', 'Stances');
    await page.locator('#m-add').click();
    await expect(page.locator('#scopes')).toContainText('Stances');
    await expect(page.locator('#stage .node.empty')).toHaveCount(1);
});

test('searches by name, symbol and pattern', async ({ page }) => {
    await page.fill('#q', 'wrong X');
    await expect(page.locator('#results')).toContainText('Matches this pattern');
    await page.fill('#q', 'lies');
    await expect(page.locator('#results')).toContainText('Using the symbol lies');
});

test('shows quantifiers by their own name', async ({ page }) => {
    await page.locator('#scopes details.deps summary').click();
    await page.locator('#scopes button', { hasText: 'Logic.Quantifiers' }).click();
    await clickTheorem(page, 'everyone_loves_someone');
    await expect(page.locator('#side .fields .formal code').first()).toHaveText('\\X. exists \\Y. loves X Y');
    await more(page, '#side');
    await expect(page.locator('#side .pretty')).toHaveText(/for every X\s*exists Y\s*loves X Y/);
});

test('writes every change to the folder on disk, and shows what is on disk', async ({ page }) => {
    // The samples open as a fresh copy: changing them never changes Revival's own.
    await setPanel(page);
    await more(page, '#side');
    const folder = (await page.locator('#side .facts dd code').first().textContent())!;
    expect(folder.startsWith(os.tmpdir())).toBe(true);
    await page.locator('[data-act="new-module"]').click();
    await page.fill('#m-name', 'Kept');
    await page.locator('#m-add').click();
    await expect(page.locator('#scopes')).toContainText('Kept');
    expect(fs.existsSync(path.join(folder, 'Kept.ul'))).toBe(true);

    await page.locator('#new-btn').click();
    await page.fill('#f-name', 'kept_on_disk');
    await page.fill('#f-prop', 'kept everything');
    await page.locator('#f-add').click();
    await expect(page.locator('#side .badge')).toContainText('Axiom');
    expect(fs.readFileSync(path.join(folder, 'Kept.ul'), 'utf8')).toContain('kept_on_disk');

    // Gone from disk, gone from Revival.
    fs.rmSync(path.join(folder, 'Kept.ul'));
    await expect(page.locator('#scopes')).not.toContainText('Kept');
    await page.reload();
    await openSamples(page);
    await expect(page.locator('#scopes')).not.toContainText('Kept');
});
