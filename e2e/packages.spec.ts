import fs from 'node:fs';
import { expect, test } from './fixtures';

test.skip(({ viewport }) => (viewport?.width ?? 0) <= 720, 'Checked on wide windows; layout.spec checks phones.');

/** What samples/sets/<set>/dpm.json says the folder depends on: the real CIDs, read from disk. */
const depsOf = (set: string) =>
    (JSON.parse(fs.readFileSync(`samples/sets/${set}/dpm.json`, 'utf8')) as { deps: string[] }).deps;
const short = (cid: string) => `${cid.slice(0, 4)}…${cid.slice(-6)}`;

test('shows each dependency by the CID in dpm.json, with the modules it holds', async ({ page }) => {
    const deps = page.locator('#scopes button[data-scope="package"]');
    await expect(deps).toHaveCount(4); // three in dpm.json, and the one Ethics.Kant depends on
    const cids = await deps.evaluateAll((bs) => bs.map((b) => b.getAttribute('data-name')));
    for (const cid of depsOf('my-beliefs')) expect(cids).toContain(cid);
    const kant = deps.filter({ hasText: 'Ethics.Kant' });
    await expect(kant.locator('code')).toHaveText(short((await kant.getAttribute('data-name'))!));
});

test('draws each package round its modules in the theorem graph, and opens it from its name', async ({ page }) => {
    // my-beliefs: itself and four packages; kant-vs-mill: itself and four.
    await expect(page.locator('#stage .hull-label.pkg')).toHaveCount(10);
    // Each box's own package is "this package": the box already says which folder it is.
    await expect(page.locator('#stage .hull-label.pkg', { hasText: 'this package' })).toHaveCount(2);
    const cid = depsOf('my-beliefs')[0]!;
    await page
        .locator('#stage .hull-label.pkg', { hasText: short(cid) })
        .first()
        .click();
    await expect(page.locator('#v-packages')).toHaveClass(/on/);
    await expect(page.locator('#pside code.cid')).toHaveText(cid);
});

test('shows every module in the Modules view, with what it imports and what imports it', async ({ page }) => {
    await page.locator('#v-modules').click();
    const nodes = page.locator('#mstage .node');
    await expect(nodes).toHaveCount(12);
    // One circle per package, round every module it holds: 12 modules in 8 packages.
    await expect(page.locator('#mstage .hull-label.pkg')).toHaveCount(8);
    await nodes
        .filter({ has: page.locator('text.label', { hasText: /^Ethics\.Kant$/ }) })
        .locator('.body')
        .click({ force: true });
    const side = page.locator('#mside');
    await expect(side.locator('h2')).toHaveText('Ethics.Kant');
    // Its package depends on the one holding Ethics.Core (see its dpm.json), but the module imports nothing.
    await expect(side.locator('dt:text-is("Imports") + dd')).toHaveText('nothing');
    for (const m of ['Heron7f3a.Beliefs', 'Debate.Clash'])
        await expect(side.locator('dd .chip', { hasText: m })).toHaveCount(1);
    await side.locator('[data-act="mod-theorems"]').click();
    await expect(page.locator('#v-beliefs')).toHaveClass(/on/);
    await expect(page.locator('#scope-title')).toHaveText('Ethics.Kant');
});

test('goes from a package to one of its modules, and back', async ({ page }) => {
    await page.locator('#v-packages').click();
    await page.locator('#pside .chip', { hasText: 'Heron7f3a.Beliefs' }).click();
    await expect(page.locator('#v-modules')).toHaveClass(/on/);
    await expect(page.locator('#mside h2')).toHaveText('Heron7f3a.Beliefs');
    await page.locator('#mside [data-act="pkg-of"]').click();
    await expect(page.locator('#v-packages')).toHaveClass(/on/);
    await expect(page.locator('#pside h2')).toHaveText('my-beliefs');
});
