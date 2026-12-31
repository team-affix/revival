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
    await page.route('**/@revival/get', (r) => r.fulfill({ json: { packages, missing: [GONE] } }));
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

fresh('gets what a package depends on when it is looked at, and says so if it is nowhere', async ({ page }) => {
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
    await page.locator('#v-packages').click();
    await page.locator('#pstage .node .body').click({ force: true });
    await expect(page.locator('#pside .note.bad').first()).toContainText("couldn't be fetched");
    await page.locator('#pside [data-act="show-pkg"]').click();
    await expect(page.locator('#unread')).toContainText("can't read Mine: what it depends on (…aaaaaaaa)");
    expect(asked).toBe(1); // not again and again
    got = { packages: [mine, packages[0]], missing: [] };
    await page.locator('#unread [data-act="get"]').click();
    await expect(page.locator('#stage .node text.label')).toHaveText(['mine']);
    await expect(page.locator('#unread')).toBeHidden();
    expect(asked).toBe(2);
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

fresh("says that a node which won't list its packages isn't searched", async ({ page }) => {
    await page.route('**/@revival/node', (r) =>
        r.fulfill({ json: { api: 'http://127.0.0.1:1', version: '0.1', packages: [], unlisted: '403 Forbidden' } }),
    );
    await page.reload();
    await expect(page.locator('#start')).toContainText("doesn't let Revival list what it keeps");
    await page.fill('#q', 'wrong');
    await expect(page.locator('#results')).toContainText("so those packages aren't searched");
    await expect(page.locator('#results')).not.toContainText('keeps no packages');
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
    await expect(page.locator('#results .bad')).toContainText('not a package that your IPFS node can find');
    found = true;
    await page.fill('#q', pkg!.cid);
    await page.locator('#q').press('Enter');
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#scopes [data-act="pkg-of"]')).toHaveAttribute('data-pkg', pkg!.cid);
    await expect(page.locator('#stage .node').first()).toBeVisible();
    // Now it is here, its CID finds it as any other.
    await page.fill('#q', pkg!.cid);
    await expect(page.locator('#results [data-act="pkg-of"]')).toHaveCount(1);
    await expect(get).toHaveCount(0);
});
