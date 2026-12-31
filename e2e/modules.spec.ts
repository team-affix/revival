import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { NodeStatus } from '../src/model/packages';
import { expect, fresh, more, openFolder, sampleInHome } from './fixtures';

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
    const side = page.locator('#mside');
    // Trolley is imported by Spare: it stays.
    await page.locator('#mstage .node[data-id="my-beliefs::Trolley"] .body').click({ force: true });
    await more(page, '#mside');
    await expect(side).toContainText('Spare still imports it');
    await expect(side.getByRole('button', { name: 'Delete module' })).toBeDisabled();
    await moduleNode(page, 'Spare').locator('.body').click({ force: true });
    await more(page, '#mside');
    await side.getByRole('button', { name: 'Delete module' }).click();
    await expect(side).toContainText('Deletes Spare.ul and its 1 theorem');
    expect(fs.existsSync(path.join(dir, 'Spare.ul'))).toBe(true);
    await side.getByRole('button', { name: 'Click again to delete' }).click();
    await expect(moduleNode(page, 'Spare')).toHaveCount(0);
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

fresh('what a module lacks leads to choosing what its draft depends on', async ({ page }) => {
    const dir = sampleInHome('my-beliefs');
    fs.writeFileSync(path.join(dir, 'Spare.ul'), 'import Base;\nspare : a;\n');
    // Base is in a package in the node, which the draft doesn't depend on.
    const cid = 'bafybeicrykc6zhov5yohr5hdyvb2jsiip46gk3xeuilluqf6ek3pwbxwiy';
    const packages = [{ cid, kept: true, deps: [], files: { 'Base.ul': 'base : a;\n' } }];
    const node: NodeStatus = { api: 'http://127.0.0.1:5001', version: '1.2.3', packages };
    await page.route('**/@revival/node', (r) => r.fulfill({ json: node }));
    await page.reload();
    await openFolder(page, dir);
    await page.locator('#v-modules').click();
    await moduleNode(page, 'Spare').locator('.body').click({ force: true });
    await page.locator('#mside').getByRole('button', { name: 'Change what it depends on' }).click();
    await expect(page.locator('#v-beliefs')).toHaveClass(/on/);
    await expect(page.locator('#side')).toContainText('What my-beliefs depends on');
    await expect(page.locator('#d-save')).toBeVisible();
});

fresh('a new theorem goes in the module it was asked for in, whichever draft that is in', async ({ page }) => {
    const first = sampleInHome('my-beliefs');
    const second = sampleInHome('kant-vs-mill');
    fs.writeFileSync(path.join(second, 'Alone.ul'), 'alone : a;\n');
    await openFolder(page, second);
    await expect(page.locator('#scopes .ws.cur')).toContainText('kant-vs-mill');
    await expect(page.locator('#side')).toBeHidden();
    await openFolder(page, first); // now the one being worked in
    await expect(page.locator('#scopes .ws.cur')).toContainText('my-beliefs');
    await page.locator('#v-modules').click();
    await moduleNode(page, 'Alone').locator('.body').click({ force: true });
    const add = page.locator('#mside').getByRole('button', { name: '+ New theorem here' });
    if (!(await add.isVisible())) await more(page, '#mside');
    await add.click();
    await expect(page.locator('#f-module')).toHaveValue('Alone');
});
