import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { NodePackage, NodeStatus } from '../src/model/packages';
import { expect, fresh, more, openFolder, sampleInHome } from './fixtures';

// Real CIDs, for packages that are made up here.
const ONE = 'bafybeicrykc6zhov5yohr5hdyvb2jsiip46gk3xeuilluqf6ek3pwbxwiy';
const TWO = 'bafybeic2kkhn4gj5t7g3dguq6yiekwur46mkfiezag5nersbwxtirrxbhe';

/** Loads Revival again with a node that keeps just these packages. */
async function nodeKeeping(page: Page, packages: NodePackage[]) {
    const node: NodeStatus = { api: 'http://127.0.0.1:5001', version: '1.2.3', packages };
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api: node.api, version: node.version } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: node }));
    await page.reload();
}
const moduleNode = (page: Page, name: string) =>
    page.locator('#mstage .node').filter({ has: page.locator('text.label', { hasText: name }) });

fresh('says why there are no modules, with something to do about it', async ({ page }) => {
    const api = 'http://127.0.0.1:5001';
    let node: NodeStatus = { api, error: 'Cannot reach the IPFS node', packages: [] };
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api, version: '1.2.3' } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: node }));
    await page.reload();
    await page.locator('#v-modules').click();
    const empty = page.locator('#mempty');
    await expect(empty).toContainText(`No IPFS node answers at ${api}`);
    node = { api, version: '1.2.3', packages: [] };
    await empty.getByRole('button', { name: 'Try again' }).click();
    await expect(empty).toContainText('keeps no packages yet');
    await empty.getByRole('button', { name: '+ Open or create' }).click();
    await expect(page.locator('#side')).toContainText('Open a draft folder');
});

fresh('deletes a module that nothing imports, once asked twice', async ({ page }) => {
    const dir = sampleInHome('my-beliefs');
    fs.writeFileSync(path.join(dir, 'Spare.ul'), 'import Trolley;\nspare : a;\n');
    await openFolder(page, dir);
    await page.locator('#v-modules').click();
    const node = (name: string) =>
        page.locator('#mstage .node').filter({ has: page.locator('text.label', { hasText: name }) });
    const side = page.locator('#mside');
    // Trolley is imported by Spare: it stays.
    await page.locator('#mstage .node[data-id="my-beliefs::Trolley"] .body').click({ force: true });
    await more(page, '#mside');
    await expect(side).toContainText('Spare still imports it');
    await expect(side.getByRole('button', { name: 'Delete module' })).toBeDisabled();
    await node('Spare').locator('.body').click({ force: true });
    await more(page, '#mside');
    await side.getByRole('button', { name: 'Delete module' }).click();
    await expect(side).toContainText('Deletes Spare.ul and its 1 theorem');
    expect(fs.existsSync(path.join(dir, 'Spare.ul'))).toBe(true);
    await side.getByRole('button', { name: 'Click again to delete' }).click();
    await expect(node('Spare')).toHaveCount(0);
    await expect(side).toBeHidden();
    expect(fs.existsSync(path.join(dir, 'Spare.ul'))).toBe(false);
});

fresh("says when the unilog command looks for a draft's modules elsewhere", async ({ page }) => {
    const dir = sampleInHome('my-beliefs');
    await openFolder(page, dir);
    await page.locator('#v-modules').click();
    await expect(page.locator('#mwarn')).toBeHidden();
    const at = path.join(dir, 'unilog.json');
    const config = JSON.parse(fs.readFileSync(at, 'utf8')) as object;
    fs.writeFileSync(at, JSON.stringify({ ...config, roots: ['lib'] }));
    await page.reload();
    await openFolder(page, dir);
    await page.locator('#v-modules').click();
    await expect(page.locator('#mwarn')).toContainText("the unilog command doesn't find Beliefs");
});

const base: NodePackage = { cid: ONE, kept: true, deps: [], files: { 'Base.ul': 'base : a;\n' } };
const uses: NodePackage = {
    cid: TWO,
    kept: true,
    deps: [ONE],
    files: { 'Uses.ul': 'import Base;\nuses = base;\nmore : b;\n' },
};
const noCount = /\b0\b|no theorems/i;

fresh('gets what a module needs when it is looked at, and never counts what it has not read', async ({ page }) => {
    let arrive!: (v?: unknown) => void;
    const held = new Promise((done) => (arrive = done));
    await page.route('**/@revival/get', async (r) => {
        await held;
        await r.fulfill({ json: { packages: [uses, base], missing: [] } });
    });
    await nodeKeeping(page, [uses]);
    await page.locator('#v-modules').click();
    const node = moduleNode(page, 'Uses');
    await expect(node).toBeVisible();
    await expect(node).not.toHaveText(/^0/);
    await expect(node).not.toHaveAttribute('aria-label', noCount);
    const asked = page.waitForRequest('**/@revival/get', { timeout: 5000 });
    await node.locator('.body').click({ force: true });
    await asked;
    await expect(page.locator('#mside')).not.toHaveText(noCount);
    arrive();
    await expect(node).toContainText('2');
    await expect(page.locator('#mside')).toContainText('1 axiom and 1 inference');
});

fresh("says what a module needs when that can't be had, and tries again", async ({ page }) => {
    let there = false;
    await page.route('**/@revival/get', (r) =>
        r.fulfill({ json: there ? { packages: [uses, base], missing: [] } : { packages: [uses], missing: [ONE] } }),
    );
    await nodeKeeping(page, [uses]);
    await page.locator('#v-modules').click();
    await moduleNode(page, 'Uses').locator('.body').click({ force: true });
    const side = page.locator('#mside');
    await expect(side).toContainText("Can't be read yet");
    await expect(side).toContainText(ONE.slice(-8));
    await expect(side).not.toHaveText(noCount);
    there = true;
    await side.getByRole('button', { name: 'Try again' }).click();
    await expect(side).toContainText('1 axiom and 1 inference');
});
