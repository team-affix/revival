import fs from 'node:fs';
import path from 'node:path';
import { clickInTree, draftInHome, expect, fresh, inHome, menu, openFolder, test } from './fixtures';
import type { Page } from '@playwright/test';

const api = 'http://127.0.0.1:5001';
const cid = (c: string) => `bafybei${c.repeat(52)}`;
const [LOGIC, ETHICS, GONE] = [cid('a'), cid('b'), cid('c')];
/** A node that has two packages, one of which depends on a package nobody has. */
const packages = [
    { cid: LOGIC, deps: [], files: { 'Logic.ul': 'modus : \\X. p X => p X;\n' } },
    { cid: ETHICS, deps: [LOGIC, GONE], files: { 'Ethics/Lies.ul': 'lying : \\X. lies X => wrong X;\n' } },
];
async function nodeIs(page: Page, node: object) {
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { ...node, packages: undefined } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: node }));
    await page.reload();
}

const width = async (page: Page) => (await page.locator('.search').boundingBox())!.width;

test('the header has a magnifying glass, and typing anywhere opens the search over all of it', async ({ page }) => {
    const q = page.locator('#q');
    await expect(q).not.toBeFocused();
    expect(await width(page)).toBeLessThan(50);
    await page.keyboard.press(' ');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Control+b');
    await expect(q).not.toBeFocused();
    // The first letter is in it, and nothing was clicked.
    await page.keyboard.type('lie_is');
    await expect(q).toHaveValue('lie_is');
    await expect(page.locator('#results button').first()).toBeVisible();
    const header = (await page.locator('.top').boundingBox())!.width;
    expect(header - (await width(page))).toBeLessThan(40);
    await page.keyboard.press('Escape');
    await expect(q).not.toBeFocused();
    await expect(q).toHaveValue('');
    expect(await width(page)).toBeLessThan(50);
    // By a click and by Ctrl+K too; left empty, it closes.
    for (const open of [() => page.locator('.search').click(), () => page.keyboard.press('Control+k')]) {
        await open();
        await expect(q).toBeFocused();
        expect(await width(page)).toBeGreaterThan(500);
        await page.locator('#map').click({ position: { x: 5, y: 5 } });
        expect(await width(page)).toBeLessThan(50);
    }
});

test('what is typed in a text field, or in the folder picker, is not a search', async ({ page }) => {
    await page.locator('#maplist input').first().click();
    await page.keyboard.type('kant');
    await expect(page.locator('#maplist input').first()).toHaveValue('kant');
    await expect(page.locator('#q')).toHaveValue('');
    await page.locator('#maplist input').first().fill('');
    await menu(page, null, 'pick-open');
    await expect(page.locator('#picker')).toBeVisible();
    await page.keyboard.type('a');
    await expect(page.locator('#q')).toHaveValue('');
});

test('a search finds a module, and goes to it', async ({ page }) => {
    await page.locator('#q').fill('ethics.kant');
    await page.locator('#results [data-act="box-go"]', { hasText: 'Ethics.Kant' }).click();
    await expect(page.locator('#mside')).toContainText('Ethics.Kant');
});

fresh("finds theorems in the IPFS node's packages with nothing open, and shows them", async ({ page }) => {
    await page.route('**/@revival/get', (r) => r.fulfill({ json: { packages, missing: [GONE] } }));
    await nodeIs(page, { api, version: '1.2.3', packages });
    const results = page.locator('#results');
    await page.fill('#q', 'wrong X');
    await expect(results).toContainText('Concludes this');
    await expect(results.locator('button')).toHaveCount(1);
    await expect(results.locator('button')).toContainText('Ethics.Lies.lying · …bbbbbbbb');
    await page.keyboard.press('Enter');
    await expect(results).toBeHidden();
    await expect(page.locator('#map .map-th span')).toHaveText(['lying']);
    await expect(page.locator('#side .fields .formal code').first()).toHaveText('\\X. lies X => wrong X');
    await expect(page.locator('#map .a-package.open .map-who').first()).toContainText('…bbbbbbbb');
    // Another, in another package; and a package by its CID.
    await page.fill('#q', 'modus');
    await results.locator('button').first().click();
    await expect(page.locator('#map .map-th.sel span')).toHaveText(['modus']);
    await page.fill('#q', 'bbbbbbbb');
    await results.locator('button').click();
    await expect(page.locator('#pside h2')).toHaveText('…bbbbbbbb');
    await page.locator('#pside details.more summary').click();
    await expect(page.locator('#pside .chip.missing')).toHaveText('…cccccccc Unavailable');
});

fresh('fetches what a package depends on by itself, once, and says so if it is nowhere', async ({ page }) => {
    const mine = {
        cid: ETHICS,
        deps: [LOGIC],
        files: { 'Mine.ul': 'import Logic;\n\nmine : \\X. a X => b X;\n' },
    };
    await nodeIs(page, { api, version: '1.2.3', packages: [mine] });
    let got: object = { packages: [mine], missing: [LOGIC] };
    let asked = 0;
    await page.route('**/@revival/get', (r) => {
        asked++;
        return r.fulfill({ json: got });
    });
    await clickInTree(page, '…bbbbbbbb', 'p');
    await expect(page.locator('#pside .note.bad').first()).toContainText('could not be located');
    await page.locator('#pside [data-act="show-pkg"]').click();
    await expect(page.locator('#map .a-package .map-note').first()).toContainText(
        '…aaaaaaaa unavailable: could not be located',
    );
    expect(asked).toBe(1); // not again and again
    got = { packages: [mine, packages[0]], missing: [] };
    await page.locator('#map .map-note [data-act="get"]').click();
    await expect(page.locator('#map .map-th span')).toHaveText(['mine']);
    await expect(page.locator('#map .map-note:visible')).toHaveCount(0);
    expect(asked).toBe(2);
});

fresh("says when the node's packages aren't searched", async ({ page }) => {
    await nodeIs(page, { api, error: 'Cannot reach the IPFS node', packages: [] });
    await page.fill('#q', 'lies');
    await expect(page.locator('#results')).toContainText(`No IPFS node answers at ${api}`);
    // A draft that depends on nothing needs no node.
    const dir = inHome('search');
    fs.writeFileSync(path.join(dir, 'dpm.json'), '{"deps": []}');
    fs.writeFileSync(path.join(dir, 'unilog.json'), '{"check": ["Notes.ul"]}');
    fs.writeFileSync(path.join(dir, 'Notes.ul'), 'small_lie : \\X. lies X;\n');
    await openFolder(page, dir);
    await page.fill('#q', 'lies');
    await expect(page.locator('#results')).toContainText('Using the symbol lies');
});

fresh('a search typed while a draft is being read stays, and finds what is in it', async ({ page }) => {
    const dir = draftInHome('my-beliefs');
    let read!: () => void;
    const held = new Promise<void>((done) => (read = done));
    await page.route('**/@revival/open', async (r) => {
        await held;
        await r.continue();
    });
    await openFolder(page, dir);
    await page.fill('#q', 'harm_is_wrong');
    const results = page.locator('#results');
    await expect(results).toContainText('Nothing matches');
    read();
    await expect(results.locator('button')).toContainText(['Beliefs.harm_is_wrong']);
});

test('finds each theorem once, in every open set, and goes to the set that has it', async ({ page }) => {
    const results = page.locator('#results');
    await page.fill('#q', 'lying_is_wrong'); // in both sets
    await expect(results.locator('button', { hasText: 'Ethics.Kant.lying_is_wrong' })).toHaveCount(1);
    await expect(page.locator('#maplist .ml-row.cur')).toContainText('my-beliefs');
    await page.fill('#q', 'saving_lives_permitted'); // only in the other
    await results.locator('button').first().click();
    await expect(page.locator('#maplist .ml-row.cur')).toContainText('kant-vs-mill');
    await expect(page.locator('#side')).toContainText('saving_lives_permitted');
});

fresh("says that a node which won't list its packages isn't searched", async ({ page }) => {
    await page.route('**/@revival/node', (r) =>
        r.fulfill({ json: { api: 'http://127.0.0.1:1', version: '0.1', packages: [], unlisted: '403 Forbidden' } }),
    );
    await page.reload();
    await expect(page.locator('#start')).toContainText("doesn't let Revival list its pins");
    await page.fill('#q', 'wrong');
    await expect(page.locator('#results')).toContainText("so those packages aren't searched");
    await expect(page.locator('#results')).not.toContainText('No packages are pinned');
});

fresh('a pasted CID that Revival does not have can be got, and looked at', async ({ page }) => {
    const [pkg] = packages;
    await nodeIs(page, { api, version: '1.2.3', packages: [] });
    let found = false;
    await page.route('**/@revival/get', (r) =>
        r.fulfill({ json: found ? { packages, missing: [] } : { packages: [], missing: [pkg!.cid] } }),
    );
    const get = page.locator('#results [data-act="get-cid"]');
    await page.fill('#q', pkg!.cid);
    await get.click();
    await expect(page.locator('#results .bad')).toContainText('could not be located');
    found = true;
    await page.fill('#q', pkg!.cid);
    await page.locator('#q').press('Enter');
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator(`#map .a-package[data-key="p:${pkg!.cid}"]`)).toBeVisible();
    // Now it is here, its CID finds it as any other.
    await page.fill('#q', pkg!.cid);
    await expect(page.locator('#results [data-act="pkg-of"]')).toHaveCount(1);
    await expect(get).toHaveCount(0);
});
