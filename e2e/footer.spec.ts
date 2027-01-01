import { alone, expect, fresh as test, showList } from './fixtures';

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

alone(
    'the footer follows the node as it stops and starts, and its packages come back with it',
    async ({ page, own }) => {
        const version = own.ipfs('version', '-n');
        const cid = await own.pack({ 'Base.ul': 'base : a;\n' });
        await own.stopNode();
        await page.goto('/');
        const link = page.locator('#link');
        await expect(link).toHaveText(`Not connected to Kubo at ${own.api}`);
        await expect(link).toHaveAttribute('title', /Cannot reach the IPFS node/);
        await showList(page);
        const row = page.locator(`#maplist [data-box="p:${cid}"]`).first();
        await expect(row).toHaveCount(0);
        await own.startNode();
        await expect(link).toHaveText(`Connected to Kubo ${version} at ${own.api}`, { timeout: 8000 });
        await expect(row).toBeVisible();
        await own.stopNode();
        await expect(link).toHaveAttribute('data-state', 'bad', { timeout: 8000 });
    },
);
