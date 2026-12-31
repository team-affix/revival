import fs from 'node:fs';
import { shortCid as short } from '../src/model/packages';
import type { Page } from '@playwright/test';
import { expect, fresh, more, test } from './fixtures';

test.skip(({ viewport }) => (viewport?.width ?? 0) <= 720, 'Checked on wide windows; layout.spec checks phones.');

/** What samples/sets/<set>/dpm.json says the folder depends on: the real CIDs, read from disk. */
const depsOf = (set: string) =>
    (JSON.parse(fs.readFileSync(`samples/sets/${set}/dpm.json`, 'utf8')) as { deps: string[] }).deps;

test('shows each dependency by the CID in dpm.json, with the modules it holds', async ({ page }) => {
    const deps = page.locator('#scopes button[data-scope="package"]');
    await expect(deps).toHaveCount(4); // three in dpm.json, and the one Ethics.Kant depends on
    const cids = await deps.evaluateAll((bs) => bs.map((b) => b.getAttribute('data-name')));
    for (const cid of depsOf('my-beliefs')) expect(cids).toContain(cid);
    const kant = deps.filter({ hasText: 'Ethics.Kant' });
    await expect(kant.locator('code')).toHaveText('…srk5uqru');
    await expect(kant.locator('code')).toHaveText(short((await kant.getAttribute('data-name'))!));
});

test('draws each package once, as a box, with an arrow to each package it depends on', async ({ page }) => {
    // Two drafts (the open folders), and the five packages they depend on between them: ethics-core, which both
    // depend on, and which kant and mill depend on too, is one box.
    await expect(page.locator('#stage .hull.box')).toHaveCount(2);
    await expect(page.locator('#stage .hull.rect')).toHaveCount(5);
    // my-beliefs → 3, kant-vs-mill → 4, kant → ethics-core, mill → ethics-core.
    await expect(page.locator('#stage .box-link')).toHaveCount(9);
    // A theorem both sets hold is drawn once.
    await expect(page.locator('#stage .node').filter({ hasText: /^lying_is_wrong$/ })).toHaveCount(1);
    const cid = depsOf('my-beliefs')[0]!;
    await page.locator('#stage').dblclick({ position: { x: 5, y: 5 } }); // all of it, not just the draft
    await page.locator('#stage .hull-label.pkg', { hasText: short(cid) }).click();
    await expect(page.locator('#v-packages')).toHaveClass(/on/);
    await expect(page.locator('#pside code.cid')).toHaveText(cid);
});

test("works in another draft from its box's name, and in a dependency only it holds from a theorem", async ({
    page,
}) => {
    await expect(page.locator('#scopes .ws.cur')).toContainText('my-beliefs');
    // Opened on my-beliefs: a double click on the background shows the rest.
    await page.locator('#stage').dblclick({ position: { x: 5, y: 5 } });
    await page.locator('#stage .hull-label.box-label', { hasText: 'kant-vs-mill' }).click();
    await expect(page.locator('#scopes .ws.cur')).toContainText('kant-vs-mill');
    await page.locator('#stage').dblclick({ position: { x: 5, y: 5 } });
    await page.locator('#stage .hull-label.box-label', { hasText: 'my-beliefs' }).click();
    await page.locator('#stage').dblclick({ position: { x: 5, y: 5 } });
    // Ethics.Mill is only in kant-vs-mill's set: choosing one of its theorems works there.
    await page
        .locator('#stage .node')
        .filter({ hasText: /^saving_lives_permitted$/ })
        .locator('.body')
        .click({ force: true });
    await expect(page.locator('#scopes .ws.cur')).toContainText('kant-vs-mill');
    await expect(page.locator('#side .fields .formal code').first()).toHaveText('\\X. saves_lives X => permitted X');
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
    for (const m of ['Beliefs', 'Debate.Clash']) await expect(side.locator('dd .chip', { hasText: m })).toHaveCount(1);
    await side.locator('[data-act="mod-theorems"]').click();
    await expect(page.locator('#v-beliefs')).toHaveClass(/on/);
    // Its theorem, and the one in my-beliefs that uses it.
    await expect(page.locator('#stage .node text.label')).toHaveText(['lying_is_wrong', 'lie_is_wrong']);
});

test('goes from a package to one of its modules, and back', async ({ page }) => {
    await page.locator('#v-packages').click();
    await page.locator('#pstage .node[data-id="my-beliefs"] .body').click({ force: true });
    await more(page, '#pside');
    await page.locator('#pside .chip', { hasText: 'Beliefs' }).click();
    await expect(page.locator('#v-modules')).toHaveClass(/on/);
    await expect(page.locator('#mside h2')).toHaveText('Beliefs');
    await more(page, '#mside');
    await page.locator('#mside [data-act="pkg-of"]').click();
    await expect(page.locator('#v-packages')).toHaveClass(/on/);
    await expect(page.locator('#pside h2')).toHaveText('my-beliefs');
});

fresh(
    'shows the packages the IPFS node keeps with nothing open, and says why when there are none',
    async ({ page }) => {
        const api = 'http://127.0.0.1:5001';
        const cid = 'bafybeicrykc6zhov5yohr5hdyvb2jsiip46gk3xeuilluqf6ek3pwbxwiy';
        const kept = { cid, deps: [], files: { 'Notes.ul': 'x : a;\n' } };
        let node: object = { api, error: 'Cannot reach the IPFS node', packages: [] };
        await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api, version: '1.2.3' } }));
        await page.route('**/@revival/node', (r) => r.fulfill({ json: node }));
        await page.reload();
        await page.locator('#v-packages').click();
        const empty = page.locator('#pempty');
        await expect(empty).toContainText(`No IPFS node answers at ${api}`);
        // Going to the view asks again.
        node = { api, version: '1.2.3', packages: [] };
        await page.locator('#v-packages').click();
        await expect(empty).toContainText('keeps no packages yet');
        node = { api, version: '1.2.3', packages: [kept] };
        await page.locator('#v-packages').click();
        await expect(page.locator('#pstage .node')).toHaveCount(1);
        await expect(page.locator('#pstage .node text.label')).toHaveText(short(cid));
        await expect(empty).toBeHidden();
        await page.locator('#pstage .node .body').click({ force: true });
        await page.locator('#pside [data-act="show-pkg"]').click();
        await expect(page.locator('#stage .node text.label')).toHaveText(['x']);
    },
);

const many = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
        cid: `bafybei${'a'.repeat(44)}${String(i).padStart(8, 'z')}`,
        deps: [],
        kept: i !== 1,
        files: { [`Topic/T${i > 1 ? i : 0}.ul`]: `about_${i} : \\X. p${i} X;\nshared : a;\n` },
    }));
async function nodeHas(page: Page, packages: object[]) {
    const api = 'http://127.0.0.1:5001';
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api, version: '1.2.3' } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: { api, version: '1.2.3', packages } }));
    await page.reload();
    await page.locator('#v-packages').click();
}

fresh('a nickname shows wherever the package does, and is there after a reload', async ({ page }) => {
    const [a] = many(3);
    await nodeHas(page, many(3));
    const node = page.locator(`#pstage .node[data-id="${a!.cid}"]`);
    await node.locator('.body').click({ force: true });
    await more(page, '#pside');
    await page.locator('#pside [data-act="nickname"]').click();
    await page.fill('#n-name', 'my <core>');
    await page.keyboard.press('Enter');
    await expect(page.locator('#pside .pkg-nick')).toHaveText('my <core>');
    await page.reload();
    await page.locator('#v-packages').click();
    await expect(node.locator('text.label')).toHaveText('my <core>');
    await expect(node.locator('text.sub')).toContainText(short(a!.cid));
});

fresh('says whether a package is kept, and how it differs from one holding the same modules', async ({ page }) => {
    const [, b] = many(3);
    await nodeHas(page, many(3));
    await page.locator(`#pstage .node[data-id="${b!.cid}"] .body`).click({ force: true });
    await expect(page.locator('#pside .badge')).toHaveText('Not kept');
    await expect(page.locator('#pside .pkg-alike')).toHaveText(
        `Another package holds the same modules. This one adds about_1 to ${short(many(1)[0]!.cid)}; lacks about_0.`,
    );
});

fresh('many packages are a list, to filter and open', async ({ page }) => {
    await nodeHas(page, many(30));
    const list = page.locator('#plist');
    await expect(list.locator('.pkg-row')).toHaveCount(30);
    await list.locator('.pkg-filter').fill('about_17');
    await list.locator('.pkg-row:visible button').click();
    await expect(page.locator('#pside h2')).toHaveText(short(many(18)[17]!.cid));
    // What was typed stays, and the pop-up stands clear of the list.
    await expect(list.locator('.pkg-filter')).toHaveValue('about_17');
    const [l, p] = [await list.boundingBox(), await page.locator('#pside').boundingBox()];
    expect(l!.x + l!.width).toBeLessThanOrEqual(p!.x);
});

fresh('while it gets what a package needs, it says so, and can be stopped', async ({ page }) => {
    const gone = `bafybei${'c'.repeat(52)}`;
    const cid = many(1)[0]!.cid;
    let asked = 0;
    await page.route('**/@revival/get', async (r) => {
        // The first is never answered.
        if (asked++) await r.fulfill({ json: { packages: [], missing: [gone] } });
    });
    await nodeHas(page, [{ cid, deps: [gone], kept: true, files: { 'A.ul': 'import Gone;\n\nx : a;\n' } }]);
    await page.locator('#pstage .node .body').click({ force: true });
    const why = page.locator('#pside .note.bad').first();
    await expect(why).toContainText('Getting what it needs: …cccccccc');
    await page.locator('#pside [data-act="pkg-cancel"]').click();
    await expect(why).toContainText("Can't be read yet: it needs …cccccccc.");
    await why.locator('button', { hasText: 'Get it' }).click();
    await expect(why).toContainText("which couldn't be found");
});

fresh("says how many of the node's packages couldn't be read", async ({ page }) => {
    const api = 'http://127.0.0.1:5001';
    const unread = [{ cid: `bafybei${'d'.repeat(52)}`, error: 'timed out' }];
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api, version: '1.2.3' } }));
    await page.route('**/@revival/node', (r) =>
        r.fulfill({ json: { api, version: '1.2.3', packages: many(2), unread } }),
    );
    await page.reload();
    await page.locator('#v-packages').click();
    await expect(page.locator('#punread')).toHaveText("1 package in your node couldn't be read. Try again");
});
