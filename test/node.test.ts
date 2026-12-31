import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ping, status } from '../host/node';

let home: string;
let server: http.Server | undefined;
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-dpm-'));
    vi.stubEnv('DPM_HOME', home);
    vi.stubEnv('DPM_KUBO_API', undefined);
    vi.stubEnv('DPM_KUBO_AUTH', undefined);
});
afterEach(() => {
    vi.unstubAllEnvs();
    server?.closeAllConnections();
    server?.close();
    server = undefined;
    fs.rmSync(home, { recursive: true, force: true });
});
/** A stand-in for Kubo, and dpm pointed at it, as `dpm node set` does. */
async function kubo(answer: http.RequestListener): Promise<string> {
    server = http.createServer(answer);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ kubo: api, kuboAuth: 'bearer:s3cret' }));
    return api;
}

it("asks the node in dpm's config, with its secret, and says when it stops answering", async () => {
    const api = await kubo((req, res) => {
        res.statusCode = req.headers.authorization === 'Bearer s3cret' ? 200 : 403;
        res.end(JSON.stringify({ Version: '1.2.3' }));
    });
    expect(await ping()).toEqual({ api, version: '1.2.3' });
    server!.closeAllConnections();
    await new Promise((resolve) => server!.close(resolve));
    const gone = await ping();
    expect(gone.api).toBe(api);
    expect(gone.error).toContain('Cannot reach the IPFS node');
});

it('gives up on a node that never answers', async () => {
    const api = await kubo(() => undefined);
    expect((await ping()).error).toContain(`${api} didn't answer`);
}, 10_000);

it('reads only the dpm.json of a pin, unless it is a package, and tries again after a failure', async () => {
    const other = `bafybei${'a'.repeat(52)}`;
    const flaky = `bafybei${'b'.repeat(52)}`;
    const asked: string[] = [];
    await kubo((req, res) => {
        const url = new URL(req.url!, 'http://x');
        const what = `${url.pathname.slice('/api/v0/'.length)} ${url.searchParams.get('arg') ?? ''}`.trim();
        asked.push(what);
        if (what === 'version') return res.end(JSON.stringify({ Version: '1.2.3' }));
        if (what === 'pin/ls') return res.end(JSON.stringify({ Keys: { [other]: {}, [flaky]: {} } }));
        res.statusCode = 500;
        res.end(
            JSON.stringify({
                Message: what.includes(other) ? 'no link named "dpm.json"' : 'context deadline exceeded',
            }),
        );
    });
    const reads = () => asked.splice(0).filter((a) => a !== 'version' && a !== 'pin/ls');
    expect((await status()).packages).toEqual([]);
    expect(reads()).toEqual([`cat ${other}/dpm.json`, `cat ${flaky}/dpm.json`]);
    await status();
    expect(reads()).toEqual([`cat ${flaky}/dpm.json`]); // the other isn't a package, and never will be
});
