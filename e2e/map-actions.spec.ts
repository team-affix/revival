// What changes files and the IPFS node, done on the map, and looked for there afterwards: on disk, and in the node.
// The node is a real one: e2e/serve.mjs starts it, holding the packages in test/fixtures/
// ($IPFS_BIN, or ipfs on the PATH). Without one they are skipped.
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { NodeStatus } from '../src/model/packages';
import {
    chooseArea,
    clickInTree,
    expect,
    fresh,
    inHome,
    menu,
    openDrafts,
    openFolder,
    pick,
    draftInHome,
} from './fixtures';

const ETHICS_CORE = 'bafybeidcttlt7ghkvgqopjjvf6hgxbbrzctpv76jxgk73bf33xnf6hlzq4';
const ETHICS_CASES = 'bafybeidmeilt7ubb2u24rrm4zfqsq6uxc4vx43y7rjwnyadiexkeg7v3mu';
const LOGIC = 'bafybeic2kkhn4gj5t7g3dguq6yiekwur46mkfiezag5nersbwxtirrxbhe';
const KANT = 'bafybeifdml4i7knwfjiwn54t4gcxkaxmj5dazr3etsqj6yd56asrk5uqru';
const short = (cid: string) => `…${cid.slice(-8)}`;

/** The map, with nothing open. */
const test = fresh.extend({
    page: async ({ page }, use) => {
        await page.goto('/');
        await expect(page.locator('#maplist')).toBeVisible();
        await use(page);
    },
});

/** What the node says it has. */
const askNode = async (page: Page) =>
    (await (await page.request.post('/@revival/node', { data: {} })).json()) as NodeStatus;
/** Whether a package is pinned in the node, as it says itself. */
const pinned = async (page: Page, cid: string) =>
    (await askNode(page)).packages.find((p) => p.cid === cid)?.pinned ?? false;
async function needsNode(page: Page) {
    test.skip(!!(await askNode(page)).error, 'needs an IPFS node: install Kubo, or set IPFS_BIN');
}

const pop = (page: Page) => page.locator('#pside');
/** What stands for a package, a module or a theorem on the map, by its key. */
const box = (page: Page, key: string) => page.locator(`#map [data-act="box-pick"][data-box="${key}"]`);
/** The draft being worked in, in the left column. */
const current = (page: Page) => page.locator('#maplist .ml-row.cur > .ml-go');
/** Picks a package in the left column: by its CID in the filter, as a person would paste it. */
async function pickPackage(page: Page, cid: string) {
    await page.locator('#maplist .ml-filter').fill(cid);
    await page.locator(`#maplist [data-box="p:${cid}"]`).click();
    await page.locator('#maplist .ml-filter').fill('');
    await expect(pop(page).locator('h2')).toHaveText(short(cid));
}
/** Packs the draft being worked in, from its pop-up, which then is the new package's: its CID. */
async function pack(page: Page): Promise<string> {
    await current(page).click();
    const draft = (await pop(page).locator('h2').textContent())!;
    await pop(page).locator('[data-act="pack"]').click();
    await expect(pop(page).locator('#pack-status')).toHaveText(new RegExp(`^Packed from .*${draft}`));
    return (await pop(page).locator('[data-copy]').first().getAttribute('data-copy'))!;
}
async function newDraft(page: Page, name: string): Promise<string> {
    await menu(page, null, 'new-pkg');
    await page.fill('#k-name', name);
    const area = inHome('drafts');
    await chooseArea(page, area);
    await expect(page.locator('#k-status')).toHaveText(`Ready: ${area}/${name}.`);
    return path.join(area, name);
}
/** Opens a copy of the draft my-beliefs: its folder. */
async function openBeliefs(page: Page): Promise<string> {
    const dir = draftInHome('my-beliefs');
    await menu(page, null, 'pick-open');
    await pick(page, dir);
    await expect(current(page)).toContainText('my-beliefs');
    return dir;
}
const read = (...file: string[]) => fs.readFileSync(path.join(...file), 'utf8');
const depsOf = (dir: string) => (JSON.parse(read(dir, 'dpm.json')) as { deps: string[] }).deps;
const checkOf = (dir: string) => (JSON.parse(read(dir, 'unilog.json')) as { check: string[] }).check;

// ---------- Files ----------

test('a new draft has no modules: its first is asked for, and unilog.json then lists it', async ({ page }) => {
    const dir = await newDraft(page, 'notes');
    await page.locator('#k-add').click();
    await expect(current(page)).toContainText('notes');
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.ul'))).toEqual([]);
    expect(checkOf(dir)).toEqual([]);
    await expect(page.locator('#form h2')).toHaveText('Create module under notes');
    await page.fill('#m-name', 'Ethics..Stances');
    await expect(page.locator('#m-add')).toBeDisabled();
    await page.fill('#m-name', 'Ethics.Stances');
    await page.locator('#m-add').click();
    await menu(page, 'm:notes::Ethics.Stances', 'create-theorem');
    await expect(page.locator('#form h2')).toHaveText('Create theorem under Ethics.Stances');
    await page.fill('#f-name', 'harm_is_wrong');
    await page.fill('#f-prop', '\\X. harms X => wrong X');
    await page.locator('#f-add').click();
    await expect(box(page, 't:notes::Ethics.Stances.harm_is_wrong')).toBeVisible();
    expect(read(dir, 'Ethics', 'Stances.ul')).toContain('harm_is_wrong');
    expect(checkOf(dir)).toEqual(['Ethics/Stances.ul']);
});

test("adds a module from the draft's pop-up, as a file with its description", async ({ page }) => {
    const dir = await openBeliefs(page);
    await current(page).click();
    await pop(page).locator('[data-act="create-module"]').click();
    await page.fill('#m-name', 'Beliefs');
    await expect(page.locator('#m-add')).toBeDisabled(); // there is one
    await page.fill('#m-name', 'Ethics.Stances');
    await page.fill('#m-desc', 'Where I stand.');
    await page.locator('#m-add').click();
    await expect(page.locator('#maplist .ml-go', { hasText: 'Ethics.Stances' })).toBeVisible();
    await expect(box(page, 'm:my-beliefs::Ethics.Stances')).toBeVisible();
    expect(read(dir, 'Ethics', 'Stances.ul')).toContain('# Where I stand.');
    expect(checkOf(dir)).toContain('Ethics/Stances.ul');
});

test('deletes a theorem, from the map and from its file, and nothing else', async ({ page }) => {
    const dir = await openBeliefs(page);
    fs.writeFileSync(path.join(dir, 'Spare.ul'), 'first : a;\nsecond : b;\n');
    await clickInTree(page, 'Spare');
    await page.locator('#mside [data-act="box-toggle"]').first().click();
    const second = box(page, 't:my-beliefs::Spare.second');
    await second.click();
    await page.locator('#side [data-act="edit"]').click();
    const remove = page.locator('#side [data-act="delete"]');
    await remove.click();
    expect(read(dir, 'Spare.ul')).toContain('second'); // it asks once more
    await remove.click();
    await expect(second).toHaveCount(0);
    await expect(box(page, 't:my-beliefs::Spare.first')).toBeVisible();
    await expect(page.locator('#side')).toBeHidden();
    expect(read(dir, 'Spare.ul').trim()).toBe('first : a;');
});

test('the left column goes where it says while a theorem is being written, and what was typed is kept', async ({
    page,
}) => {
    await openBeliefs(page);
    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await page.fill('#f-name', 'half_written');
    await clickInTree(page, 'Trolley');
    await expect(page.locator('#mside h2')).toContainText('Trolley');
    await expect(page.locator('#form')).toBeHidden();
    await menu(page, 'm:my-beliefs::Beliefs', 'create-theorem');
    await expect(page.locator('#f-name')).toHaveValue('half_written');
});

// ---------- Files and the node ----------

test('makes a new draft in the drafts folder, with what it depends on installed, and packs it', async ({ page }) => {
    await needsNode(page);
    const dir = await newDraft(page, 'trolley-notes');
    await page.locator(`#deps input[value="${ETHICS_CASES}"]`).check();
    await page.locator('#k-add').click();
    await expect(current(page)).toContainText('trolley-notes');
    expect(depsOf(dir)).toEqual([ETHICS_CASES]);
    expect(fs.readdirSync(path.join(dir, 'deps'))).toEqual([ETHICS_CASES]);
    // The form for its first theorem is open: going to the draft puts it away.
    const cid = await pack(page);
    const made = (await askNode(page)).packages.find((p) => p.cid === cid);
    expect([made?.pinned, made?.deps]).toEqual([true, [ETHICS_CASES]]);
});

test('a packed draft is listed, and its theorems are found, with nothing open', async ({ page }) => {
    await needsNode(page);
    const theorem = `kept_${Date.now()}`;
    const dir = await newDraft(page, 'mine');
    await page.locator('#k-add').click();
    await expect(current(page)).toContainText('mine');
    fs.writeFileSync(path.join(dir, 'Mine.ul'), `${theorem} : \\X. a X => b X;\n`);
    await expect(current(page)).toHaveText(/mine\s*1/);
    const cid = await pack(page);
    expect(await pinned(page, cid)).toBe(true);
    await expect(pop(page).locator('h2')).toHaveText(short(cid));
    await expect(box(page, `p:${cid}`)).toBeVisible();
    // With the draft's folder gone, only the package is there when Revival starts again.
    fs.rmSync(dir, { recursive: true });
    await page.reload();
    await pickPackage(page, cid);
    await page.fill('#q', theorem);
    await page.locator('#results button').first().click();
    await expect(box(page, `t:${cid}::Mine.${theorem}`)).toBeVisible();
});

test('starts a draft from a package in the node, which packs back to the same package', async ({ page }) => {
    await needsNode(page);
    const area = inHome('drafts');
    await pickPackage(page, LOGIC);
    await pop(page).locator('[data-act="unpack"]').click();
    await page.fill('#u-name', 'logic-draft');
    await chooseArea(page, area);
    await page.locator('#u-add').click();
    await expect(current(page)).toContainText('logic-draft');
    expect(fs.existsSync(path.join(area, 'logic-draft', 'Logic', 'Prelude.ul'))).toBe(true);
    expect(await pack(page)).toBe(LOGIC);
});

test('sets what a draft depends on: checked first, then written and installed', async ({ page }) => {
    await needsNode(page);
    const dir = await openBeliefs(page);
    const before = read(dir, 'dpm.json');
    await current(page).click();
    await pop(page).locator('[data-act="deps"]').click();
    // Without the Ethics.Kant it depends on, my-beliefs doesn't check: nothing is written.
    const mine = page.locator(`#deps input[value="${KANT}"]`);
    await mine.uncheck();
    await page.locator('#d-save').click();
    await expect(page.locator('#d-status')).toContainText("That doesn't check");
    expect(read(dir, 'dpm.json')).toBe(before);
    await mine.check();
    const peano = page.locator('#deps .pkg-row', { hasText: 'Arithmetic.Peano' }).locator('input');
    const added = (await peano.getAttribute('value'))!;
    await peano.check();
    await page.locator('#d-save').click();
    await expect(page.locator('#side')).toBeHidden();
    await expect(box(page, `p:${added}`)).toBeVisible();
    expect(depsOf(dir)).toContain(added);
    expect(fs.existsSync(path.join(dir, 'deps', added))).toBe(true);
});

test('unpins a package on the second click, and pins it again: the node says so too', async ({ page }) => {
    await needsNode(page);
    await pickPackage(page, LOGIC);
    const badge = pop(page).locator('.badge').first();
    const unpin = pop(page).locator('[data-act="unpin"]');
    await expect(badge).toHaveText('Pinned');
    await unpin.click();
    await expect(unpin).toHaveText('Click again to unpin it');
    await expect(pop(page)).toContainText('Your node may delete its copy.');
    await expect(badge).toHaveText('Pinned'); // one click does nothing yet
    expect(await pinned(page, LOGIC)).toBe(true);
    await unpin.click();
    await expect(badge).toHaveText('Not pinned');
    expect(await pinned(page, LOGIC)).toBe(false);
    await pop(page).locator('[data-act="pin"]').click();
    await expect(badge).toHaveText('Pinned');
    await expect(unpin).toHaveText('Unpin');
    expect(await pinned(page, LOGIC)).toBe(true);
});

// ---------- Rebasing ----------

test('rebases a package: rebuilds what depends on the swapped package, and stops at the first that fails', async ({
    page,
}) => {
    test.setTimeout(90_000);
    await needsNode(page);
    // The root: the kant-vs-mill draft, packed. Its Debate.Clash uses wrong_excludes_permitted, from Ethics.Core.
    await openDrafts(page);
    await clickInTree(page, 'kant-vs-mill', 'p');
    await expect(current(page)).toContainText('kant-vs-mill');
    const root = await pack(page);

    // A draft made from Ethics.Core, packed twice: with a theorem added, then with wrong_excludes_permitted gone.
    const area = inHome('drafts');
    await pickPackage(page, ETHICS_CORE);
    await pop(page).locator('[data-act="unpack"]').click();
    await page.fill('#u-name', 'core-draft');
    await chooseArea(page, area);
    await page.locator('#u-add').click();
    await expect(current(page)).toContainText('core-draft');
    const core = path.join(area, 'core-draft', 'Ethics', 'Core.ul');
    fs.appendFileSync(core, 'permitted_is_not_wrong : \\X. permitted X => wrong X => false;\n');
    await expect(current(page)).toHaveText(/core-draft\s*2/);
    const withMore = await pack(page);
    fs.writeFileSync(core, '# Nothing left.\n');
    await expect(current(page)).toHaveText(/core-draft\s*0/);
    const withLess = await pack(page);

    const rebase = async (to: string) => {
        await pickPackage(page, root);
        await pop(page).locator('[data-act="rebase"]').click();
        await page.locator(`#r-from input[value="${ETHICS_CORE}"]`).check();
        await page.locator(`#r-to input[value="${to}"]`).check();
        await page.locator('#r-go').click();
    };
    // Kant and Mill depend on Ethics.Core, and the root on them: three rebuilt, the root last.
    await rebase(withMore);
    await expect(page.locator('#r-status')).toContainText('Done: 3 packages rebuilt', { timeout: 60_000 });
    await expect(page.locator('#r-steps li.ok')).toHaveCount(3);
    await page.locator('.rebase-done [data-act="pkg-of"]').click();
    await expect(pop(page).locator('.cid')).not.toHaveText(root);
    const made = (await pop(page).locator('[data-copy]').first().getAttribute('data-copy'))!;
    await expect(box(page, `p:${made}`)).toBeVisible();
    expect(await pinned(page, made)).toBe(true);

    await rebase(withLess);
    await expect(page.locator('#r-status')).toContainText('The rebase stopped at', { timeout: 60_000 });
    await expect(page.locator('#r-steps li.ok')).toHaveCount(2);
    await expect(page.locator('#r-steps li.bad')).toContainText('wrong_excludes_permitted');
});

test('a rebase goes on while something else is looked at, and its result waits', async ({ page }) => {
    await needsNode(page);
    let go: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (go = resolve));
    await page.route('**/@revival/rebase', async (r) => {
        await held;
        await r.continue();
    });
    await pickPackage(page, KANT);
    await pop(page).locator('[data-act="rebase"]').click();
    await page.locator(`#r-to input[value="${LOGIC}"]`).check();
    await page.locator('#r-go').click();
    await expect(page.locator('#r-status')).toBeVisible();

    // Another package, then a module: each has its own pop-up, and the rebase is a line in the left column.
    const line = page.locator('#rebase-line');
    await pickPackage(page, LOGIC);
    await expect(line).toHaveText('Rebasing Ethics.Kant…');
    await page.locator('#maplist .ml-filter').fill('Logic.Quantifiers');
    await page.locator('#maplist .ml-go[data-box^="m:"]').first().click();
    await expect(page.locator('#mside h2')).toContainText('Logic.Quantifiers');
    go();
    await expect(line).toHaveText('Rebased Ethics.Kant');
    await expect(page.locator('#mside h2')).toContainText('Logic.Quantifiers'); // it takes nothing's place
    await expect(pop(page)).toBeHidden();

    await line.locator('button').click();
    await expect(page.locator('#r-status')).toContainText('Done: 1 package rebuilt');
    await expect(page.locator('#mside')).toBeHidden();
    await page.locator('.rebase-done [data-act="pkg-of"]').click();
    await expect(pop(page).locator('h2')).not.toHaveText(short(KANT));
    await expect(line).toBeHidden();
    const made = (await pop(page).locator('[data-copy]').first().getAttribute('data-copy'))!;
    const rebuilt = (await askNode(page)).packages.find((p) => p.cid === made);
    expect([rebuilt?.pinned, rebuilt?.deps]).toEqual([true, [LOGIC]]);

    // Nothing to swap in a package that depends on nothing: it says so.
    await pickPackage(page, LOGIC);
    await pop(page).locator('[data-act="rebase"]').click();
    await expect(pop(page)).toContainText('It depends on nothing');
});

test('says how a package differs from one holding the same modules', async ({ page }) => {
    const cids: string[] = [];
    for (const name of ['first', 'second']) {
        const dir = path.join(inHome('alike'), name);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'dpm.json'), '{"deps": []}');
        fs.writeFileSync(path.join(dir, 'unilog.json'), '{"check": ["Alike.ul"]}');
        fs.writeFileSync(path.join(dir, 'Alike.ul'), `shared : a;\nabout_${name} : b;\n`);
        await openFolder(page, dir);
        await expect(current(page)).toContainText(name);
        cids.push(await pack(page));
    }
    await pickPackage(page, cids[1]!);
    await expect(pop(page).locator('.pkg-alike')).toContainText('Another package holds the same modules');
    await expect(pop(page).locator('.pkg-alike')).toContainText(/about_(first|second)/);
});
