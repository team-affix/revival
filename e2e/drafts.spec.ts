import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { chooseArea, expect, fresh, inHome, more as showMore, setPanel, test } from './fixtures';

// These need an IPFS node: e2e/serve.mjs starts one holding the sample packages when Kubo is installed ($IPFS_BIN,
// or ipfs on the PATH). Without one they are skipped.
const ETHICS_CORE = 'bafybeidcttlt7ghkvgqopjjvf6hgxbbrzctpv76jxgk73bf33xnf6hlzq4';
const ETHICS_CASES = 'bafybeidmeilt7ubb2u24rrm4zfqsq6uxc4vx43y7rjwnyadiexkeg7v3mu';
const LOGIC = 'bafybeic2kkhn4gj5t7g3dguq6yiekwur46mkfiezag5nersbwxtirrxbhe';

async function needsNode(page: Page) {
    const node = (await (await page.request.post('/@revival/node', { data: {} })).json()) as { error?: string };
    test.skip(!!node.error, 'needs an IPFS node: install Kubo, or set IPFS_BIN');
}
const drafts = () => inHome('drafts');

/** Packs the draft being worked in, from its panel: gives the new package's CID. */
async function pack(page: Page): Promise<string> {
    await setPanel(page);
    await page.locator('#side [data-act="pack"]').click();
    await expect(page.locator('#pack-status')).toContainText('Packed as bafy');
    return (await page.locator('#pack-status code.cid').textContent())!;
}

fresh('makes a new draft in the drafts folder, with what it depends on installed, and packs it', async ({ page }) => {
    await needsNode(page);
    await page.locator('#scopes [data-act="open-ws"]').click();
    await expect(page.locator('#side .node-line')).toHaveAttribute('data-state', 'ok');
    const area = drafts();
    await page.locator('#side [data-act="new-pkg"]').click();
    await page.fill('#k-name', 'trolley-notes');
    await chooseArea(page, area);
    await page.locator('#deps .pkg-row', { hasText: 'Ethics.Trolley' }).locator('input').check();
    await page.locator('#k-add').click();
    await expect(page.locator('#scopes .ws.cur')).toContainText('trolley-notes');
    const dir = path.join(area, 'trolley-notes');
    expect((JSON.parse(fs.readFileSync(path.join(dir, 'dpm.json'), 'utf8')) as { deps: string[] }).deps).toEqual([
        ETHICS_CASES,
    ]);
    expect(fs.readdirSync(path.join(dir, 'deps'))).toEqual([ETHICS_CASES]);
    expect(await pack(page)).toMatch(/^bafy/);
});

fresh('a new draft has no modules: its first theorem makes one, which unilog.json then lists', async ({ page }) => {
    await page.locator('#scopes [data-act="open-ws"]').click();
    const area = drafts();
    await page.locator('#side [data-act="new-pkg"]').click();
    await page.fill('#k-name', 'notes');
    await chooseArea(page, area);
    await expect(page.locator('#k-status')).toHaveText(`Ready: ${area}/notes.`);
    await page.locator('#k-add').click();
    await expect(page.locator('#scopes .ws.cur')).toContainText('notes');
    const dir = path.join(area, 'notes');
    const check = () =>
        (JSON.parse(fs.readFileSync(path.join(dir, 'unilog.json'), 'utf8')) as { check: string[] }).check;
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.ul'))).toEqual([]);
    expect(check()).toEqual([]);
    await expect(page.locator('#form h2')).toHaveText('New theorem in notes');
    await expect(page.locator('#f-module')).toHaveValue('Notes');
    await page.fill('#f-name', 'harm_is_wrong');
    await page.fill('#f-prop', '\\X. harms X => wrong X');
    await page.fill('#f-module', 'Ethics..Stances');
    await expect(page.locator('#f-add')).toBeDisabled();
    await page.fill('#f-module', 'Ethics.Stances');
    await page.locator('#f-add').click();
    await expect(page.locator('#scopes')).toContainText('Ethics.Stances');
    expect(fs.readFileSync(path.join(dir, 'Ethics', 'Stances.ul'), 'utf8')).toContain('harm_is_wrong');
    expect(check()).toEqual(['Ethics/Stances.ul']);
});

fresh('a packed draft is in the Packages view, and its theorems are found, without the samples', async ({ page }) => {
    await needsNode(page);
    const theorem = `kept_${Date.now()}`;
    await page.locator('#scopes [data-act="open-ws"]').click();
    await page.locator('#side [data-act="new-pkg"]').click();
    await page.fill('#k-name', 'mine');
    const area = drafts();
    await chooseArea(page, area);
    await page.locator('#k-add').click();
    await expect(page.locator('#scopes .ws.cur')).toContainText('mine');
    fs.writeFileSync(path.join(area, 'mine', 'Mine.ul'), `${theorem} : \\X. a X => b X;\n`);
    await expect(page.locator('#scopes .ws.cur')).toHaveText(/mine\s*1/);
    const cid = await pack(page);
    const node = page.locator(`#pstage .node[data-id="${cid}"]`);
    await page.locator('#v-packages').click();
    await expect(node).toBeVisible();
    // It is the one selected: nobody has to find it among the others.
    await expect(page.locator('#pside h2')).toHaveText(`…${cid.slice(-8)}`);
    // Opened again, with nothing open: it is still there, and so are its theorems.
    await page.reload();
    await page.locator('#v-packages').click();
    await expect(node).toBeVisible();
    await page.fill('#q', theorem);
    await page.locator('#results button').first().click();
    await expect(page.locator('#stage .node text.label')).toHaveText([theorem]);
});

fresh('starts a draft from a package in the node, which packs back to the same package', async ({ page }) => {
    await needsNode(page);
    const area = drafts();
    // With nothing open, from the Packages view: the packages the node keeps.
    await page.locator('#v-packages').click();
    await page.locator(`#pstage .node[data-id="${LOGIC}"] .body`).click();
    await page.locator('#pside [data-act="unpack"]').click();
    await page.fill('#u-name', 'logic-draft');
    await chooseArea(page, area);
    await page.locator('#u-add').click();
    await expect(page.locator('#scopes .ws.cur')).toContainText('logic-draft');
    expect(fs.existsSync(path.join(area, 'logic-draft', 'Logic', 'Prelude.ul'))).toBe(true);
    expect(await pack(page)).toBe(LOGIC);
});

test('sets what a draft depends on: checked first, then written and installed', async ({ page }) => {
    await needsNode(page);
    await setPanel(page);
    await showMore(page, '#side');
    const folder = (await page.locator('#side .facts dd code').first().textContent())!;
    await page.locator('#side [data-act="deps"]').click();
    // Without the Ethics.Kant it depends on, my-beliefs doesn't check: nothing is written. (A rebase may have packed
    // other packages holding Ethics.Kant into the node: this is the one in its dpm.json.)
    const deps = (JSON.parse(fs.readFileSync(path.join(folder, 'dpm.json'), 'utf8')) as { deps: string[] }).deps;
    const mine = page.locator(deps.map((d) => `#deps .pkg-row:has-text("Ethics.Kant") input[value="${d}"]`).join(', '));
    await mine.uncheck();
    await page.locator('#d-save').click();
    await expect(page.locator('#d-status')).toContainText("That doesn't check");
    await mine.check();
    await page.locator('#deps .pkg-row', { hasText: 'Arithmetic.Peano' }).locator('input').check();
    await page.locator('#d-save').click();
    await expect(page.locator('#scopes [data-scope="package"]', { hasText: 'Arithmetic.Peano' })).toHaveCount(1);
    expect(fs.readFileSync(path.join(folder, 'dpm.json'), 'utf8')).toContain('bafybeicrykc6');
});

test('rebases a package: rebuilds what depends on the swapped package, and stops at the first that fails', async ({
    page,
}) => {
    test.setTimeout(90_000);
    await needsNode(page);
    const area = drafts();
    // The root: the kant-vs-mill draft, packed. Its Debate.Clash uses wrong_excludes_permitted, from Ethics.Core.
    await page.locator('#scopes .ws', { hasText: 'kant-vs-mill' }).click();
    const root = await pack(page);

    // A draft made from Ethics.Core, packed twice: with a theorem added, then with wrong_excludes_permitted gone.
    await page.locator('#pack-status [data-act="pkg-of"]').click();
    await showMore(page, '#pside');
    await page.locator(`#pside .chip[title^="${ETHICS_CORE}"]`).click();
    await page.locator('#pside [data-act="unpack"]').click();
    await page.fill('#u-name', 'core-draft');
    await chooseArea(page, area);
    await page.locator('#u-add').click();
    await expect(page.locator('#scopes .ws.cur')).toContainText('core-draft');
    const core = path.join(area, 'core-draft', 'Ethics', 'Core.ul');
    fs.appendFileSync(core, 'permitted_is_not_wrong : \\X. permitted X => wrong X => false;\n');
    await expect(page.locator('#scopes .ws.cur')).toHaveText(/core-draft\s*2/);
    const withMore = await pack(page);
    fs.writeFileSync(core, '# Nothing left.\n');
    await expect(page.locator('#scopes .ws.cur')).toHaveText(/core-draft\s*0/);
    const withLess = await pack(page);

    const rebase = async (to: string) => {
        await page.locator('#pack-status [data-act="pkg-of"]').click();
        // Not forced: the graph may still be gliding to where it goes, and a forced click lands where the node was.
        await page.locator(`#pstage .node[data-id="${root}"] .body`).click();
        await page.locator('#pside [data-act="rebase"]').click();
        await page.locator(`#r-from input[value="${ETHICS_CORE}"]`).check();
        await page.locator(`#r-to input[value="${to}"]`).check();
        await page.locator('#r-go').click();
    };
    // Kant and Mill depend on Ethics.Core, and the root on them: three rebuilt, the root last.
    await rebase(withMore);
    await expect(page.locator('#r-status')).toContainText('Done: 3 packages rebuilt', { timeout: 60_000 });
    await expect(page.locator('#r-steps li.ok')).toHaveCount(3);
    await page.locator('.rebase-done [data-act="pkg-of"]').click();
    await expect(page.locator('#pside .cid')).not.toHaveText(root);

    await page.locator('#v-beliefs').click();
    await rebase(withLess);
    await expect(page.locator('#r-status')).toContainText('The rebase stopped at', { timeout: 60_000 });
    await expect(page.locator('#r-steps li.ok')).toHaveCount(2);
    await expect(page.locator('#r-steps li.bad')).toContainText('wrong_excludes_permitted');
});

fresh('a rebase goes on while something else is looked at, and its result waits', async ({ page }) => {
    await needsNode(page);
    let go: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (go = resolve));
    await page.route('**/@revival/rebase', async (r) => {
        await held;
        await r.continue();
    });
    const KANT = 'bafybeifdml4i7knwfjiwn54t4gcxkaxmj5dazr3etsqj6yd56asrk5uqru';
    await page.locator('#v-packages').click();
    const click = (cid: string) => page.locator(`#pstage .node[data-id="${cid}"] .body`).click();
    await click(KANT);
    await page.locator('#pside [data-act="rebase"]').click();
    await page.locator(`#r-to input[value="${LOGIC}"]`).check();
    await page.locator('#r-go').click();
    await expect(page.locator('#r-status')).toBeVisible();
    await page.locator('#pside .x').click();
    await expect(page.locator('#rebase-line')).toHaveText('Rebasing Ethics.Kant…');
    await page.locator('#v-beliefs').click();
    go();
    await expect(page.locator('#rebase-line')).toHaveText('Rebased Ethics.Kant');
    await page.locator('#rebase-line button').click();
    await expect(page.locator('#r-status')).toContainText('Done: 1 package rebuilt');
    await page.locator('.rebase-done [data-act="pkg-of"]').click();
    await expect(page.locator('#pside h2')).not.toHaveText(`…${KANT.slice(-8)}`);
    await expect(page.locator('#rebase-line')).toBeHidden();
    // Nothing to swap in a package that depends on nothing: it says so.
    await page.locator('#pside .x').click();
    await click(LOGIC);
    await page.locator('#pside [data-act="rebase"]').click();
    await expect(page.locator('#pside')).toContainText('It depends on nothing');
});

fresh('stops keeping a package on the second click, and keeps it again, on a real node', async ({ page }) => {
    await needsNode(page);
    await page.locator('#v-packages').click();
    await page.locator(`#pstage .node[data-id="${LOGIC}"] .body`).click();
    const side = page.locator('#pside');
    const badge = side.locator('.badge').first();
    const stop = side.locator('[data-act="stop-keeping"]');
    await expect(badge).toHaveText('Kept');
    await stop.click();
    await expect(stop).toHaveText('Click again to stop keeping it');
    await expect(side).toContainText('Your node may delete its copy.');
    await expect(badge).toHaveText('Kept'); // one click does nothing yet
    await stop.click();
    await expect(badge).toHaveText('Not kept');
    await side.locator('[data-act="keep"]').click();
    await expect(badge).toHaveText('Kept');
    await expect(stop).toHaveText('Stop keeping');
});

fresh('on the map: packs a draft, shows its package, and rebases it, on a real node', async ({ page }) => {
    await needsNode(page);
    await page.goto('/?map');
    const row = (name: string) => page.locator('#maplist .ml-go', { hasText: name }).first();
    const side = page.locator('#pside');
    await page.locator('#maplist .ml-all').click();
    await row(`…${LOGIC.slice(-8)}`).click();
    await expect(side.locator('.badge').first()).toHaveText('Kept');

    const KANT = 'bafybeifdml4i7knwfjiwn54t4gcxkaxmj5dazr3etsqj6yd56asrk5uqru';
    await page.locator('#maplist .ml-filter').fill(KANT);
    await page.locator('#maplist .ml-go').last().click();
    await side.locator('[data-act="rebase"]').click();
    await page.locator(`#r-to input[value="${LOGIC}"]`).check();
    await page.locator('#r-go').click();
    await expect(page.locator('#r-status')).toContainText('Done: 1 package rebuilt');
    await page.locator('#maplist .ml-filter').fill('');
    await row(`…${LOGIC.slice(-8)}`).click();
    await expect(page.locator('#rebase-line')).toBeHidden(); // over, and seen
    await expect(side.locator('h2')).toHaveText(`…${LOGIC.slice(-8)}`);

    await page.locator('#maplist [data-act="open-ws"]').click();
    await page.locator('#side [data-act="open-samples"]').click();
    await page.locator('#maplist .ml-row.cur > .ml-go').click();
    await side.locator('[data-act="pack"]').click();
    await expect(side.locator('#pack-status')).toHaveText('Packed from my-beliefs.');
    await expect(side.locator('h2')).toHaveClass(/pkg-cid/);
});
