import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Kubo } from '@team-affix/dpm';
import { pack } from '@team-affix/dpm/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFolder } from '../host/disk';
import { createDraft, packDraft, ping, setDeps, status, unpackDraft } from '../host/node';
// @ts-expect-error a script, without types
import * as script from '../scripts/kubo.mjs';

const { hasKubo, startKubo } = script as {
    hasKubo(): boolean;
    startKubo(): Promise<{ api: string; ipfs(...args: string[]): string; stop(): Promise<void> }>;
};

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

describe.runIf(hasKubo())('with a real node', () => {
    let real: Awaited<ReturnType<typeof startKubo>>;
    /** What stands between Revival and the node, for one test: a wait before a request, or an error in its place. */
    let between: (command: string, arg: string) => unknown;
    let asked: string[];
    let area: string;
    let base: string;
    let mid: string;
    let top: string;

    /** Packs a package made of `files`, into the real node. */
    async function make(files: Record<string, string>, deps: string[] = []): Promise<string> {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-make-'));
        try {
            fs.writeFileSync(path.join(dir, 'dpm.json'), JSON.stringify({ deps }, null, 4) + '\n');
            for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
            return await pack(dir, new Kubo(real.api));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
    /** Everything in a folder, by path, with what the files say. */
    const all = (dir: string): Record<string, string> =>
        Object.fromEntries(
            fs
                .readdirSync(dir, { recursive: true, withFileTypes: true })
                .filter((e) => e.isFile())
                .map((e) => path.join(e.parentPath, e.name))
                .sort()
                .map((f) => [path.relative(dir, f), fs.readFileSync(f, 'utf8')]),
        );

    beforeAll(async () => {
        real = await startKubo();
        base = await make({ 'Base.ul': 'b : good ex;\n' });
        mid = await make({ 'Mid.ul': 'import Base;\nm : good why;\n' }, [base]);
        top = await make({ 'Top.ul': 'import Mid;\nt : good zed;\n' }, [mid]);
    }, 30_000);
    afterAll(() => real.stop());

    beforeEach(async () => {
        between = () => undefined;
        asked = [];
        area = path.join(home, 'drafts');
        await kubo((req, res) => {
            const url = new URL(req.url!, real.api);
            const command = url.pathname.slice('/api/v0/'.length);
            const arg = url.searchParams.get('arg') ?? '';
            asked.push(`${command} ${arg}`.trim());
            const body: Buffer[] = [];
            req.on('data', (b: Buffer) => body.push(b));
            req.on('end', async () => {
                const failure = await between(command, arg);
                if (typeof failure === 'string') {
                    res.statusCode = 500;
                    return res.end(JSON.stringify({ Message: failure }));
                }
                const headers = { ...req.headers, host: url.host };
                http.request(url, { method: 'POST', headers }, (from) => {
                    res.writeHead(from.statusCode!, from.headers);
                    from.pipe(res);
                }).end(Buffer.concat(body));
            });
        });
    });

    describe('new drafts', () => {
        it('never deletes or changes a folder that appeared while it was fetching', async () => {
            const at = path.join(area, 'mine');
            between = (command) => {
                if (command !== 'refs' || fs.existsSync(at)) return;
                fs.mkdirSync(at, { recursive: true });
                fs.writeFileSync(path.join(at, 'notes.txt'), 'precious');
            };
            await expect(unpackDraft(top, area, 'mine')).rejects.toThrow('There is already a folder');
            fs.rmSync(at, { recursive: true });
            await expect(createDraft(area, 'mine', [top])).rejects.toThrow('There is already a folder');
            expect(all(area)).toEqual({ 'mine/notes.txt': 'precious' });
            expect(fs.readdirSync(area)).toEqual(['mine']);
        });

        it('makes one of two asked for at once under the same name, whole', async () => {
            const two = await Promise.allSettled([unpackDraft(top, area, 'twice'), unpackDraft(mid, area, 'twice')]);
            expect(two.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
            const { folder, packages } = readFolder(path.join(area, 'twice'));
            expect(folder.files).toEqual({ 'Top.ul': 'import Mid;\nt : good zed;\n' });
            expect(packages.map((p) => p.cid).sort()).toEqual([base, mid].sort());
        });

        it('leaves nothing behind when it fails halfway, so it can be tried again', async () => {
            between = (command, arg) => (command === 'get' && arg === base ? 'connection lost' : undefined);
            await expect(createDraft(area, 'again', [mid])).rejects.toThrow('connection lost');
            await expect(unpackDraft(top, area, 'again')).rejects.toThrow('connection lost');
            expect(fs.readdirSync(area)).toEqual([]);
            between = () => undefined;
            const dir = await createDraft(area, 'again', [mid]);
            expect(readFolder(dir).folder.deps).toEqual([mid]);
        });
    });

    describe("setting a draft's dependencies", () => {
        it('puts the draft back as it was when it fails halfway', async () => {
            const other = await make({ 'Other.ul': 'o : good ex;\n' });
            const dir = await createDraft(area, 'back', [other]);
            const was = all(dir);
            between = (command, arg) => (command === 'get' && arg === base ? 'connection lost' : undefined);
            await expect(setDeps(dir, [top])).rejects.toThrow('connection lost');
            expect(all(dir)).toEqual(was);
            expect(fs.readdirSync(path.join(dir, 'deps'))).toEqual([other]);
        });

        it('makes changes asked for at once one after the other', async () => {
            const dir = await createDraft(area, 'busy', []);
            between = (command) => new Promise((resolve) => setTimeout(resolve, command === 'get' ? 20 : 0));
            await Promise.all([setDeps(dir, [top]), setDeps(dir, [base]), setDeps(dir, [mid])]);
            const { folder, packages } = readFolder(dir);
            expect(folder.deps).toEqual([mid]);
            expect(packages.map((p) => p.cid).sort()).toEqual([base, mid].sort());
            expect(fs.readdirSync(path.join(dir, 'deps')).sort()).toEqual([base, mid].sort());
        });
    });

    describe('packing', () => {
        it('packs what it checked, whatever is saved meanwhile, and shows the same', async () => {
            const dir = await createDraft(area, 'saved', [base]);
            const at = path.join(dir, 'Mine.ul');
            fs.writeFileSync(at, 'import Base;\none : good ex;\n');
            const cid = await pack(dir, new Kubo(real.api)); // as `dpm pack` does
            between = (command) => {
                if (command === 'add') fs.writeFileSync(at, 'two : good ex;\n');
            };
            const p = await packDraft(dir);
            expect(p).toEqual({ cid, deps: [base], files: { 'Mine.ul': 'import Base;\none : good ex;\n' } });
            expect((await status()).packages.find((q) => q.cid === cid)?.files).toEqual(p.files);
        });

        it("refuses a draft that doesn't check, and says where", async () => {
            const dir = await createDraft(area, 'wrong', [base]);
            fs.writeFileSync(path.join(dir, 'Mine.ul'), 'import Nowhere;\nx : good ex;\n');
            await expect(packDraft(dir)).rejects.toThrow(/can't be packed\. Mine\.ul, line 1: .*Nowhere/);
            expect(asked.filter((a) => a.startsWith('add'))).toEqual([]);
        });
    });
});
