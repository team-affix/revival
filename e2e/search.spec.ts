import { expect, fresh, openSamples, test } from './fixtures';
import type { Page } from '@playwright/test';

const api = 'http://127.0.0.1:5001';
const cid = (c: string) => `bafybei${c.repeat(52)}`;
const [LOGIC, ETHICS, GONE] = [cid('a'), cid('b'), cid('c')];
/** A node that keeps two packages, one of which depends on a package nobody has. */
const packages = [
    { cid: LOGIC, deps: [], files: { 'Logic.ul': 'modus : \\X. p X => p X;\n' } },
    { cid: ETHICS, deps: [LOGIC, GONE], files: { 'Ethics/Lies.ul': 'lying : \\X. lies X => wrong X;\n' } },
];
async function nodeIs(page: Page, node: object) {
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { ...node, packages: undefined } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: node }));
    await page.reload();
}

fresh('the top is the search alone, ready to type in', async ({ page }) => {
    await expect(page.locator('#q')).toBeFocused();
    await expect(page.locator('.top button:visible')).toHaveCount(0);
});

fresh("finds theorems in the IPFS node's packages with nothing open, and shows them", async ({ page }) => {
    await nodeIs(page, { api, version: '1.2.3', packages });
    const results = page.locator('#results');
    await page.fill('#q', 'wrong X');
    await expect(results).toContainText('Concludes this');
    await expect(results.locator('button')).toHaveCount(1);
    await expect(results.locator('button')).toContainText('Ethics.Lies.lying · …bbbbbbbb');
    await page.keyboard.press('Enter');
    await expect(results).toBeHidden();
    await expect(page.locator('#stage .node text.label')).toHaveText(['lying']);
    await expect(page.locator('#side .fields .formal code').first()).toHaveText('\\X. lies X => wrong X');
    await expect(page.locator('#scopes [data-act="pkg-of"]')).toContainText('…bbbbbbbb');
    // Another, in another package, from any view; and a package by its CID.
    await page.locator('#v-modules').click();
    await page.fill('#q', 'modus');
    await results.locator('button').first().click();
    await expect(page.locator('#stage .node text.label')).toHaveText(['modus']);
    await page.fill('#q', 'bbbbbbbb');
    await results.locator('button').click();
    await expect(page.locator('#pside h2')).toHaveText('…bbbbbbbb');
    await page.locator('#pside details.more summary').click();
    await expect(page.locator('#pside .chip.missing')).toHaveText('…cccccccc (missing)');
});

fresh("says what is missing when a package can't be read, instead of showing nothing", async ({ page }) => {
    const broken = { cid: ETHICS, deps: [GONE], files: { 'Mine.ul': 'import Far.Away;\n\nmine : \\X. a X => b X;\n' } };
    await nodeIs(page, { api, version: '1.2.3', packages: [broken] });
    await page.locator('#v-packages').click();
    await page.locator('#pstage .node .body').click({ force: true });
    await expect(page.locator('#pside .note.bad').first()).toContainText('…cccccccc');
    await page.locator('#pside [data-act="show-pkg"]').click();
    await expect(page.locator('#unread')).toContainText("can't read Mine");
    await page.fill('#q', 'mine');
    await expect(page.locator('#results')).toContainText('Not all of …bbbbbbbb is searched');
    await openSamples(page);
    await expect(page.locator('#unread')).toBeHidden();
});

fresh("says when the node's packages aren't searched", async ({ page }) => {
    await nodeIs(page, { api, error: 'Cannot reach the IPFS node', packages: [] });
    await page.fill('#q', 'lies');
    await expect(page.locator('#results')).toContainText(`No IPFS node answers at ${api}`);
    await openSamples(page);
    await page.fill('#q', 'lies');
    await expect(page.locator('#results')).toContainText('Using the symbol lies');
});

test('finds each theorem once, in every open set, and goes to the set that has it', async ({ page }) => {
    const results = page.locator('#results');
    await page.fill('#q', 'lying_is_wrong'); // in both sets
    await expect(results.locator('button', { hasText: 'Ethics.Kant.lying_is_wrong' })).toHaveCount(1);
    await expect(page.locator('#scopes .ws.cur')).toContainText('my-beliefs');
    await page.fill('#q', 'saving_lives_permitted'); // only in the other
    await results.locator('button').first().click();
    await expect(page.locator('#scopes .ws.cur')).toContainText('kant-vs-mill');
    await expect(page.locator('#side')).toContainText('saving_lives_permitted');
});
