// The one page as a whole: every pop-up on the map, and what can be done from each.
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { alone, clickInTree, expect, fresh, menu, openDrafts, pick, short, draftInHome } from './fixtures';

/** The map, with nothing open. */
const test = fresh.extend({
    page: async ({ page }, use) => {
        await page.goto('/');
        await expect(page.locator('#maplist')).toBeVisible();
        await use(page);
    },
});
async function openFolder(page: Page, dir: string) {
    await menu(page, null, 'pick-open');
    await pick(page, dir);
    await expect(box(page, `p:${path.basename(dir)}`)).toBeVisible();
}
/** What stands for a package, a module or a theorem on the map, by its key. */
const box = (page: Page, key: string) => page.locator(`#map [data-act="box-pick"][data-box="${key}"]`);
const click = (page: Page, key: string) => box(page, key).click({ force: true });
const more = async (page: Page, side: string) => {
    const d = page.locator(`${side} details.more`);
    if ((await d.getAttribute('open')) === null) await d.locator('> summary').click();
};
const row = (page: Page, text: string) => page.locator('#mapside .vs > li', { hasText: text });

async function everywhere(page: Page, name: string) {
    await clickInTree(page, name);
    await page.locator('#mside [data-act="everywhere"]').click();
}

alone('compares one module in every package that holds it, and opens them all', async ({ page, own }) => {
    await own.putDependencies();
    const ONE = await own.pack({ 'Ethics/Core.ul': 'lying_is_wrong : a;\nkilling_is_wrong : b;\n' });
    const TWO = await own.pack({ 'Ethics/Core.ul': 'lying_is_wrong : false => a;\nkindness : c;\n' });
    await page.reload();
    const dir = draftInHome('my-beliefs');
    fs.mkdirSync(path.join(dir, 'Ethics'));
    await openFolder(page, dir);
    await everywhere(page, 'Ethics.Core');
    const side = page.locator('#mapside');
    await expect(side).toContainText('Module, in 3 packages');
    // What the draft uses is what the others are compared with.
    await expect(side).toContainText('The others are compared with …nf6hlzq4, which your drafts use.');
    await expect(row(page, '…nf6hlzq4')).toContainText('1 theorem: wrong_excludes_permitted');
    await expect(row(page, short(ONE))).toContainText('adds killing_is_wrong, lying_is_wrong');
    await expect(row(page, short(ONE))).toContainText('lacks wrong_excludes_permitted');
    await side.getByRole('button', { name: 'Open all 3 on the map' }).click();
    await expect(box(page, `t:${ONE}::Ethics.Core.killing_is_wrong`)).toBeVisible();
    await expect(box(page, `t:${TWO}::Ethics.Core.kindness`)).toBeVisible();
    await expect(side.getByRole('button', { name: /on the map/ })).toHaveCount(0);
    // From one holder to its own module, and back to them all.
    await side.getByRole('button', { name: short(ONE) }).click();
    await expect(side).toBeHidden();
    await expect(page.locator('#mside h2')).toHaveText('Ethics.Core');
    await page.locator('#mside').getByRole('button', { name: '2 other packages hold a module of this name' }).click();
    await expect(side).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(side).toBeHidden();
});

// ---------- A theorem's pop-up ----------

test('shows a theorem as Unilog has it, laid out under More, and goes on to what it names', async ({ page }) => {
    await openDrafts(page);
    await click(page, 't:my-beliefs::Beliefs.lie_is_wrong');
    const side = page.locator('#side');
    await expect(side.locator('.badge')).toHaveText('∴ Inference');
    await expect(side.locator('.fields h3')).toHaveText(['Proposition', 'Proof', 'Name']);
    await expect(side.locator('.fields .formal code')).toHaveText([
        'wrong answering_the_murderer',
        'lying_is_wrong lie_to_murderer',
        'lie_is_wrong',
    ]);
    await more(page, '#side');
    await expect(side.locator('.steps')).toContainText('so wrong answering_the_murderer');
    // What it rests on is in a closed box: going there opens that.
    await side.locator('.st-ref', { hasText: 'lying_is_wrong' }).click();
    await expect(side.locator('.badge')).toHaveText('Axiom');
    await expect(side.locator('.pretty')).toContainText('for every X');
    await expect(page.locator('#map [data-box^="t:"][data-box$="::Ethics.Kant.lying_is_wrong"]')).toBeVisible();
    // Then its module, its package, and out.
    await side.locator('.where .chip', { hasText: 'Ethics.Kant' }).click();
    await expect(page.locator('#mside h2')).toHaveText('Ethics.Kant');
    await expect(side).toBeHidden();
    await page.locator('#mside [data-act="pkg-of"]').first().click();
    await expect(page.locator('#pside h2')).toHaveText('…srk5uqru');
    await expect(page.locator('#mside')).toBeHidden();
    await page.locator('#pside .x').click();
    await expect(page.locator('#pside')).toBeHidden();
});

test('edits a theorem, and a copy of one in another package, in the draft asked for', async ({ page }) => {
    await openDrafts(page);
    await click(page, 't:my-beliefs::Beliefs.honesty_matters');
    await page.locator('#side [data-act="edit"]').click();
    await page.fill('#f-desc', 'Edited on the map.');
    await page.locator('#f-add').click();
    await expect(page.locator('#side .badge')).toHaveText('Axiom');
    await more(page, '#side');
    await expect(page.locator('#side')).toContainText('Edited on the map.');
    // All that it says leaves no room beside it for the other draft: it is closed first.
    await page.locator('#side .x').click();
    // kant-vs-mill's own, copied to my-beliefs.
    await click(page, 't:kant-vs-mill::Debate.Clash.clash');
    await expect(page.locator('#side .badge')).toHaveText('⊥ Contradiction');
    const words = 'Import as proof by contradiction to my-beliefs';
    await page.locator('[data-act="refute"]', { hasText: words }).click();
    await expect(page.locator('#side h2')).toHaveText(words);
    await expect(page.locator('#f-name')).toHaveValue('clash_refuted');
    await expect(page.locator('#f-status')).toContainText('rests on no axioms');
    await page.locator('#f-add').click();
    await expect(page.locator('#map [data-box^="t:my-beliefs::"][data-box$=".clash_refuted"]')).toBeVisible();
    await expect(page.locator('#side')).toContainText('not all of them can be true');
});

test('writes a new theorem, taking names for its proof from the map', async ({ page }) => {
    await openDrafts(page);
    await clickInTree(page, 'Ethics.Kant');
    await page.locator('#mside').getByRole('button', { name: 'Expand' }).click();
    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await page.fill('#f-name', 'kant_says_lie_is_wrong');
    await page.locator('#f-proof').focus();
    await page.locator('#map [data-box$="::Ethics.Kant.lying_is_wrong"]').first().dispatchEvent('click');
    await expect(page.locator('#f-proof')).toHaveValue(/lying_is_wrong/);
    await page.fill('#f-proof', 'lying_is_wrong lie_to_murderer');
    await expect(page.locator('#f-status')).toContainText('rests on 2 axioms');
    await page.locator('#f-add').click();
    await expect(page.locator('#side .badge')).toHaveText('∴ Inference');
    await expect(page.locator('#map [data-box$=".kant_says_lie_is_wrong"]')).toBeVisible();
});

test('shift and a click picks several theorems, each with its pop-up', async ({ page }) => {
    await openDrafts(page);
    await click(page, 't:my-beliefs::Beliefs.harm_is_wrong');
    const other = box(page, 't:my-beliefs::Beliefs.lie_is_wrong');
    await other.focus();
    await page.keyboard.press('Shift+Enter');
    const pops = page.locator('#side:visible, .also-pop:visible');
    await expect(pops).toHaveCount(2);
    await page.locator('.also-pop .x').click();
    await expect(pops).toHaveCount(1);
    await expect(page.locator('#side .fields .formal code').last()).toHaveText('lie_is_wrong');
});

// ---------- A module's pop-up ----------

test('deletes a module that nothing imports, once asked twice', async ({ page }) => {
    const dir = draftInHome('my-beliefs');
    fs.writeFileSync(path.join(dir, 'Spare.ul'), 'import Trolley;\nspare : a;\n');
    await openFolder(page, dir);
    const side = page.locator('#mside');
    await click(page, 'm:my-beliefs::Trolley');
    await more(page, '#mside');
    await expect(side).toContainText('Spare still imports it');
    await expect(side.getByRole('button', { name: 'Delete module' })).toBeDisabled();
    await side.locator('.chip', { hasText: 'Spare' }).click();
    await side.getByRole('button', { name: 'Delete module' }).click();
    await expect(side).toContainText('Deletes Spare.ul and its 1 theorem');
    expect(fs.existsSync(path.join(dir, 'Spare.ul'))).toBe(true);
    await side.getByRole('button', { name: 'Click again to delete' }).click();
    await expect(box(page, 'm:my-beliefs::Spare')).toHaveCount(0);
    await expect(side).toBeHidden();
    expect(fs.existsSync(path.join(dir, 'Spare.ul'))).toBe(false);
});

test('opens and closes a module from its pop-up, and adds a theorem to it in its own draft', async ({ page }) => {
    const second = draftInHome('kant-vs-mill');
    fs.writeFileSync(path.join(second, 'Alone.ul'), 'alone : a;\n');
    await openFolder(page, second);
    await openFolder(page, draftInHome('my-beliefs')); // now the one being worked in
    await expect(page.locator('#maplist .ml-row.cur')).toContainText('my-beliefs');
    await click(page, 'm:kant-vs-mill::Alone');
    const side = page.locator('#mside');
    const alone = box(page, 't:kant-vs-mill::Alone.alone');
    await expect(alone).toBeVisible();
    await side.getByRole('button', { name: 'Collapse' }).click();
    await expect(alone).toHaveCount(0);
    await side.getByRole('button', { name: 'Expand' }).click();
    await expect(alone).toBeVisible();
    await side.getByRole('button', { name: 'Create theorem under this' }).click();
    await expect(page.locator('#side h2')).toHaveText('Create theorem under Alone');
    await expect(page.locator('#f-module')).toContainText('Alone.ul');
});

alone('what a module lacks leads to choosing what its draft depends on', async ({ page, own }) => {
    await own.putDependencies();
    await own.pack({ 'Base.ul': 'base : a;\n' });
    await page.reload();
    const dir = draftInHome('my-beliefs');
    fs.writeFileSync(path.join(dir, 'Spare.ul'), 'import Base;\nspare : a;\n');
    await openFolder(page, dir);
    // What it depends on is fetched: before that, the map moves under the pointer.
    await expect(page.locator('#map .a-package:not(.draft):not(.away)')).toHaveCount(5);
    await expect(page.locator('#map .a-package.away')).toHaveCount(0);
    await click(page, 'm:my-beliefs::Spare');
    await page.locator('#mside').getByRole('button', { name: 'Change what it depends on' }).click();
    await expect(page.locator('#side')).toContainText('What my-beliefs depends on');
    await expect(page.locator('#d-save')).toBeVisible();
});

test("says when the unilog command looks for a draft's modules elsewhere", async ({ page }) => {
    const dir = draftInHome('my-beliefs');
    await openFolder(page, dir);
    await expect(page.locator('#mwarn')).toBeHidden();
    const at = path.join(dir, 'unilog.json');
    const config = JSON.parse(fs.readFileSync(at, 'utf8')) as object;
    fs.writeFileSync(at, JSON.stringify({ ...config, roots: ['lib'] }));
    await page.reload();
    await openFolder(page, dir);
    await expect(page.locator('#mwarn')).toContainText("the unilog command doesn't find Beliefs");
});

// ---------- What isn't here ----------

const base = { 'Base.ul': 'base : a;\n' };
const uses = { 'Uses.ul': 'import Base;\nuses = base;\nmore : b;\n' };

alone(
    "says what a module needs when that can't be had, never as if it were empty, and tries again",
    async ({ page, own }) => {
        const ONE = await own.pack(base);
        const TWO = await own.pack(uses, [ONE]);
        own.remove(ONE);
        await page.reload();
        await clickInTree(page, 'Uses');
        const side = page.locator('#mside');
        await expect(side).toContainText(`${short(ONE)} unavailable: could not be located`);
        await expect(side).not.toHaveText(/\b0\b|no theorems/i);
        await own.pack(base, [], false);
        await side.getByRole('button', { name: 'Try again' }).click();
        await expect(side).toContainText('1 axiom and 1 inference');
        await page.locator('#mside').getByRole('button', { name: 'Expand' }).click();
        await expect(box(page, `t:${TWO}::Uses.uses`)).toBeVisible();
    },
);

alone("compares what can be read, and says which package can't be", async ({ page, own }) => {
    const GONE = await own.pack({ 'Gone.ul': 'gone : a;\n' });
    const ONE = await own.pack({ 'Shared.ul': 'one : a;\n' });
    const TWO = await own.pack({ 'Shared.ul': 'import Gone;\none : a;\n' }, [GONE]);
    own.remove(GONE);
    await page.reload();
    await everywhere(page, 'Shared');
    await expect(row(page, short(ONE))).toContainText('1 theorem: one');
    await expect(row(page, short(TWO))).toContainText(`${short(GONE)} unavailable`);
    await expect(row(page, short(TWO))).not.toContainText('The same theorems');
    await expect(page.locator('#mapside')).not.toContainText('compared with');
});

test('on a phone, every pop-up is a sheet inside the window', async ({ page }) => {
    await openDrafts(page);
    await page.setViewportSize({ width: 390, height: 750 });
    for (const [key, side] of [
        ['t:my-beliefs::Beliefs.lie_is_wrong', '#side'],
        ['m:my-beliefs::Beliefs', '#mside'],
        ['p:my-beliefs', '#pside'],
    ] as const) {
        await box(page, key).dispatchEvent('click');
        await expect(page.locator(side)).toBeVisible();
        const b = (await page.locator(side).boundingBox())!;
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(390);
        expect(b.y + b.height).toBeLessThanOrEqual(751);
        expect(await page.locator(side).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
        await page.keyboard.press('Escape');
        await expect(page.locator(side)).toBeHidden();
    }
});
