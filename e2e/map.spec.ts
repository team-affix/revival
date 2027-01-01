// The one page as a whole: every pop-up on the map, and what can be done from each.
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { NodePackage, NodeStatus } from '../src/model/packages';
import { clickInTree, expect, fresh, menu, openDrafts, pick, draftInHome } from './fixtures';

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

// Real CIDs, for packages that are made up here.
const ONE = 'bafybeicrykc6zhov5yohr5hdyvb2jsiip46gk3xeuilluqf6ek3pwbxwiy';
const TWO = 'bafybeife2zbnfe6u7wwbobedcg7xzrhbtov7fjxmgkvqpkxjwiipzrtxga';
const GONE = 'bafybeidcttlt7ghkvgqopjjvf6hgxbbrzctpv76jxgk73bf33xnf6hlzq4';
/** Loads the map with a node that has just these packages. */
async function nodeWith(page: Page, packages: Omit<NodePackage, 'pinned'>[]) {
    const pinned = packages.map((p) => ({ ...p, pinned: true }));
    const node: NodeStatus = { api: 'http://127.0.0.1:5001', version: '1.2.3', packages: pinned };
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api: node.api, version: node.version } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: node }));
    await page.route('**/@revival/get', (r) => r.fulfill({ json: { packages: [], missing: [GONE] } }));
    await page.reload();
}
/** What my-beliefs depends on, in test/fixtures/packages. */
function itsDependencies() {
    const all = 'test/fixtures/packages';
    return fs.readdirSync(all).flatMap((cid) => {
        if (cid === ONE || cid === TWO) return [];
        const dir = path.join(all, cid);
        const { deps } = JSON.parse(fs.readFileSync(path.join(dir, 'dpm.json'), 'utf8')) as { deps: string[] };
        const names = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith('.ul'));
        return [
            { cid, deps, files: Object.fromEntries(names.map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')])) },
        ];
    });
}
async function everywhere(page: Page, name: string) {
    await clickInTree(page, name);
    await page.locator('#mside [data-act="everywhere"]').click();
}

test('compares one module in every package that holds it, and opens them all', async ({ page }) => {
    await nodeWith(page, [
        ...itsDependencies(),
        { cid: ONE, deps: [], files: { 'Ethics/Core.ul': 'lying_is_wrong : a;\nkilling_is_wrong : b;\n' } },
        { cid: TWO, deps: [], files: { 'Ethics/Core.ul': 'lying_is_wrong : false => a;\nkindness : c;\n' } },
    ]);
    const dir = draftInHome('my-beliefs');
    fs.mkdirSync(path.join(dir, 'Ethics'));
    await openFolder(page, dir);
    await everywhere(page, 'Ethics.Core');
    const side = page.locator('#mapside');
    await expect(side).toContainText('Module, in 3 packages');
    // What the draft uses is what the others are compared with.
    await expect(side).toContainText('The others are compared with …nf6hlzq4, which your drafts use.');
    await expect(row(page, '…nf6hlzq4')).toContainText('1 theorem: wrong_excludes_permitted');
    await expect(row(page, '…3pwbxwiy')).toContainText('adds killing_is_wrong, lying_is_wrong');
    await expect(row(page, '…3pwbxwiy')).toContainText('lacks wrong_excludes_permitted');
    await side.getByRole('button', { name: 'Open all 3 on the map' }).click();
    await expect(box(page, `t:${ONE}::Ethics.Core.killing_is_wrong`)).toBeVisible();
    await expect(box(page, `t:${TWO}::Ethics.Core.kindness`)).toBeVisible();
    await expect(side.getByRole('button', { name: /on the map/ })).toHaveCount(0);
    // From one holder to its own module, and back to them all.
    await side.getByRole('button', { name: '…3pwbxwiy' }).click();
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

test('what a module lacks leads to choosing what its draft depends on', async ({ page }) => {
    await nodeWith(page, [{ cid: ONE, deps: [], files: { 'Base.ul': 'base : a;\n' } }]);
    const dir = draftInHome('my-beliefs');
    fs.writeFileSync(path.join(dir, 'Spare.ul'), 'import Base;\nspare : a;\n');
    await openFolder(page, dir);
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

const base = { cid: ONE, deps: [], files: { 'Base.ul': 'base : a;\n' } };
const uses = { cid: TWO, deps: [ONE], files: { 'Uses.ul': 'import Base;\nuses = base;\nmore : b;\n' } };

test("says what a module needs when that can't be had, never as if it were empty, and tries again", async ({
    page,
}) => {
    await nodeWith(page, [uses]);
    let there = false;
    await page.route('**/@revival/get', (r) =>
        r.fulfill({ json: there ? { packages: [uses, base], missing: [] } : { packages: [uses], missing: [ONE] } }),
    );
    await clickInTree(page, 'Uses');
    const side = page.locator('#mside');
    await expect(side).toContainText(`…${ONE.slice(-8)} unavailable: could not be located`);
    await expect(side).not.toHaveText(/\b0\b|no theorems/i);
    there = true;
    await side.getByRole('button', { name: 'Try again' }).click();
    await expect(side).toContainText('1 axiom and 1 inference');
    await page.locator('#mside').getByRole('button', { name: 'Expand' }).click();
    await expect(box(page, `t:${TWO}::Uses.uses`)).toBeVisible();
});

test("compares what can be read, and says which package can't be", async ({ page }) => {
    await nodeWith(page, [
        { cid: ONE, deps: [], files: { 'Shared.ul': 'one : a;\n' } },
        { cid: TWO, deps: [GONE], files: { 'Shared.ul': 'import Gone;\none : a;\n' } },
    ]);
    await everywhere(page, 'Shared');
    await expect(row(page, '…3pwbxwiy')).toContainText('1 theorem: one');
    await expect(row(page, '…ipzrtxga')).toContainText('…nf6hlzq4 unavailable');
    await expect(row(page, '…ipzrtxga')).not.toContainText('The same theorems');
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
