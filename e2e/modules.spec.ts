import fs from 'node:fs';
import path from 'node:path';
import type { NodeStatus } from '../src/model/packages';
import { expect, fresh, more, openFolder, sampleInHome } from './fixtures';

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
