import { expect, fresh as test } from './fixtures';

test('the footer says whether the IPFS node dpm talks to answers', async ({ page }) => {
    const node = (await (await page.request.post('/@revival/ping', { data: {} })).json()) as {
        api: string;
        version?: string;
    };
    await expect(page.locator('#link')).toHaveText(
        node.version ? `Connected to Kubo ${node.version} at ${node.api}` : `Not connected to Kubo at ${node.api}`,
    );
    const foot = (await page.locator('#foot').boundingBox())!;
    expect(Math.round(foot.y + foot.height)).toBe(page.viewportSize()!.height);
    expect(foot.height).toBeLessThan(28);
});

test('the footer follows the node as it stops and starts, and its packages come back with it', async ({ page }) => {
    const api = 'http://127.0.0.1:5001';
    let up = false;
    let asked = 0;
    await page.goto('about:blank'); // or the page already open may ask too, and be counted
    await page.route('**/@revival/ping', (r) =>
        r.fulfill({ json: up ? { api, version: '1.2.3' } : { api, error: 'Cannot reach the IPFS node' } }),
    );
    await page.route('**/@revival/node', (r) => {
        asked++;
        return r.fulfill({ json: { api, version: '1.2.3', packages: [] } });
    });
    await page.goto('/');
    const link = page.locator('#link');
    await expect(link).toHaveText(`Not connected to Kubo at ${api}`);
    await expect(link).toHaveAttribute('title', 'Cannot reach the IPFS node');
    await expect.poll(() => asked).toBe(1);
    up = true;
    await expect(link).toHaveText(`Connected to Kubo 1.2.3 at ${api}`, { timeout: 8000 });
    await expect.poll(() => asked).toBe(2);
    up = false;
    await expect(link).toHaveAttribute('data-state', 'bad', { timeout: 8000 });
});
