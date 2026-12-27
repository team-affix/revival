import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ping } from '../host/node';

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
