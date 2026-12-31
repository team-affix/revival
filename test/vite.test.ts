// The routes over real HTTP, on Vite's dev and preview servers as Revival configures them: who they answer.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createServer, preview } from 'vite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readManifest } from '@team-affix/dpm';
import { serverHost } from '../src/host';
import { WriteConflict } from '../src/model/packages';
// @ts-expect-error a script, without types
import * as script from '../scripts/kubo.mjs';

const { hasKubo, startKubo } = script as {
    hasKubo(): boolean;
    startKubo(): Promise<{ api: string; ipfs(...args: string[]): string; stop(): Promise<void> }>;
};

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-http-'));
const draft = path.join(home, 'draft');
fs.mkdirSync(draft);
fs.writeFileSync(path.join(draft, 'dpm.json'), '{ "deps": [] }\n');
const module = path.join(draft, 'A.ul');
fs.writeFileSync(module, 'a : p;\n');
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

interface Answer {
    status: number;
    headers: http.IncomingHttpHeaders;
    body: string;
}
/** One request, with exactly these headers. The event stream never ends: its first bytes are its answer. */
const ask = (port: number, method: string, url: string, headers: http.OutgoingHttpHeaders, body?: string | Buffer) =>
    new Promise<Answer>((done, fail) => {
        const req = http.request({ host: 'localhost', port, path: url, method, headers }, (res) => {
            let text = '';
            const end = () => done({ status: res.statusCode ?? 0, headers: res.headers, body: text });
            res.setEncoding('utf8').on('data', (s: string) => {
                text += s;
                if (!res.headers['content-type']?.startsWith('text/event-stream')) return;
                end();
                req.destroy();
            });
            res.on('end', end);
        });
        req.on('error', fail);
        req.end(body);
    });
const json = { 'content-type': 'application/json' };

// dpm's own settings are never read: the node is what a test says, and at first there is none.
vi.stubEnv('DPM_HOME', path.join(home, 'dpm'));
vi.stubEnv('DPM_KUBO_API', 'http://127.0.0.1:9');
vi.stubEnv('DPM_KUBO_AUTH', undefined);
afterAll(() => void vi.unstubAllEnvs());

/** Something a test waits for. */
const once = () => {
    let happened!: () => void;
    const promise = new Promise<void>((done) => (happened = done));
    return { promise, happened };
};

/** A package that ships with Revival. */
const SAMPLE = 'bafybeife2zbnfe6u7wwbobedcg7xzrhbtov7fjxmgkvqpkxjwiipzrtxga';
/** A package that is nowhere. */
const OTHER = SAMPLE.replace('ife2z', 'ife2y');

describe("the page's side", () => {
    it('gives up on a request when asked to, with the reason it was given', async () => {
        const stop = new AbortController();
        vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) => {
            stop.abort(new Error('changed my mind'));
            return Promise.reject(signal!.reason as Error);
        });
        const e = await serverHost.keep(SAMPLE, stop.signal).catch((e: unknown) => e);
        vi.unstubAllGlobals();
        expect(e).toEqual(new Error('changed my mind'));
    });

    it('gives a conflict back as a WriteConflict', async () => {
        const answer = { error: 'changed', conflict: { file: 'A.ul', now: 'a : p;\n' } };
        vi.stubGlobal('fetch', () => Promise.resolve(Response.json(answer, { status: 409 })));
        const e = await serverHost.write('/draft', 'A.ul', '', null).catch((e: unknown) => e);
        vi.unstubAllGlobals();
        expect(e).toBeInstanceOf(WriteConflict);
        expect((e as WriteConflict).now).toBe('a : p;\n');
    });
});

describe.each(['dev', 'preview'])('the %s server', (kind) => {
    let port = 0;
    let close: () => Promise<void>;
    beforeAll(async () => {
        const quiet = { logLevel: 'silent' } as const;
        if (kind === 'dev') {
            const cacheDir = path.join(home, 'cache');
            const s = await createServer({ ...quiet, cacheDir, server: { port: 0, ws: false, watch: null } });
            await s.listen();
            port = (s.httpServer!.address() as AddressInfo).port;
            close = () => s.close();
        } else {
            const outDir = path.join(home, 'dist');
            fs.mkdirSync(outDir);
            for (const f of ['index.html', 'logo.svg']) fs.writeFileSync(path.join(outDir, f), '');
            const s = await preview({ ...quiet, build: { outDir }, preview: { port: 0, open: false } });
            port = (s.httpServer.address() as AddressInfo).port;
            close = () => s.close();
        }
    }, 30_000);
    afterAll(() => close());

    const own = () => ({ origin: `http://localhost:${port}`, 'sec-fetch-site': 'same-origin' });
    const post = (route: string, q: unknown, headers: http.OutgoingHttpHeaders = own()) =>
        ask(port, 'POST', `/@revival/${route}`, { ...json, ...headers }, JSON.stringify(q));

    it("answers Revival's own page, and programs that aren't browsers", async () => {
        expect((await post('folders', { path: home })).status).toBe(200);
        expect((await post('folders', { path: home }, {})).status).toBe(200);
        const drafts = await post('drafts', { area: home });
        expect(JSON.parse(drafts.body)).toEqual([{ name: 'draft', path: draft, deps: [], modules: ['A'] }]);
        expect((await ask(port, 'GET', '/@revival/events', own())).body).toContain('listening');
    });

    it('writes a large file as it was sent, whatever its characters', async () => {
        await post('open', { path: draft });
        const text = `# ${'—⊥∨∴é'.repeat(40_000)}\na : p;\n`;
        const file = path.join(draft, 'Large.ul');
        expect((await post('write', { folder: draft, file: 'Large.ul', text })).status).toBe(200);
        expect(fs.readFileSync(file, 'utf8') === text).toBe(true); // not toEqual: the difference would be printed whole
        fs.rmSync(file);
    });

    it("says a write conflicts, and what the file holds, when it isn't what the page expected", async () => {
        await post('open', { path: draft });
        const write = { folder: draft, file: 'A.ul', text: 'a : q;\n', was: 'a : old;\n' };
        const got = await post('write', write);
        expect(got.status).toBe(409);
        expect(JSON.parse(got.body)).toMatchObject({ conflict: { file: 'A.ul', now: 'a : p;\n' } });
        expect((await post('write', { ...write, was: 1 })).status).toBe(400);
        expect(fs.readFileSync(module, 'utf8')).toBe('a : p;\n');
        expect((await post('write', { ...write, text: 'a : p;\n', was: 'a : p;\n' })).status).toBe(200);
    });

    it('tells of every change to an open folder, after a save too, and however the file is changed', async () => {
        const dir = path.join(home, 'watched', kind);
        const at = (name: string) => path.join(dir, name);
        fs.mkdirSync(at('Ethics'), { recursive: true });
        fs.writeFileSync(at('dpm.json'), '{ "deps": [] }\n');
        for (const f of ['Edited.ul', 'Deleted.ul', 'Ethics/Kant.ul']) fs.writeFileSync(at(f), 'a : p;\n');
        await post('open', { path: dir });

        let told = 0;
        const stream = http.get({ host: 'localhost', port, path: '/@revival/events', headers: own() }, (res) =>
            res
                .setEncoding('utf8')
                .on('data', (s: string) => (told += s.split(JSON.stringify({ path: dir })).length - 1)),
        );
        stream.on('error', () => undefined); // it is dropped at the end
        const quiet = () => new Promise((r) => setTimeout(r, 400)); // longer than changes are gathered for
        const tells = async (what: string, change: () => unknown) => {
            await quiet();
            const before = told;
            await change();
            await vi.waitFor(() => expect(told, what).toBeGreaterThan(before), { timeout: 2000 });
        };
        const save = (file: string) => () => post('write', { folder: dir, file, text: 'a : q;\n' });
        const rename = (file: string) => () => {
            fs.writeFileSync(at('.swap'), 'a : r;\n');
            fs.renameSync(at('.swap'), at(file));
        };
        for (const f of ['Edited.ul', 'Deleted.ul', 'Ethics/Kant.ul']) await tells(`saving ${f}`, save(f));
        await tells('editing it after that', () => fs.appendFileSync(at('Edited.ul'), 'b : p;\n'));
        await tells('deleting one after that', () => fs.rmSync(at('Deleted.ul')));
        for (const f of ['Edited.ul', 'Edited.ul', 'Ethics/Kant.ul'])
            await tells(`an editor that saves ${f} by renaming`, rename(f));
        await tells('editing it after that', () => fs.appendFileSync(at('Ethics/Kant.ul'), 'b : p;\n'));
        // A folder in it that goes and comes back, as deps/ does when it is installed again.
        await tells('a folder replaced', () => {
            fs.rmSync(at('Ethics'), { recursive: true });
            fs.mkdirSync(at('Ethics/New'), { recursive: true });
        });
        await tells('a file in a new folder', () => fs.writeFileSync(at('Ethics/New/Mill.ul'), 'a : p;\n'));
        await quiet();
        const before = told;
        fs.writeFileSync(at('.hidden'), 'x');
        await quiet();
        expect(told, 'a hidden file').toBe(before);
        // The whole folder, replaced: it is found again.
        await tells('the folder replaced', () => {
            fs.renameSync(dir, `${dir}-old`);
            fs.cpSync(`${dir}-old`, dir, { recursive: true });
        });
        await tells('a change in the new one', () => fs.rmSync(at('Edited.ul')));
        stream.destroy();
    }, 30_000);

    const others = (): [string, http.OutgoingHttpHeaders][] => [
        ['a page the IPFS gateway serves', { origin: 'http://bafyabc.ipfs.localhost:8080' }],
        ['another port', { origin: 'http://localhost:3000' }],
        ['another site', { origin: 'https://example.com' }],
        ['a sandboxed page', { origin: 'null' }],
        ['a request that says only that it is cross-site', { 'sec-fetch-site': 'cross-site' }],
        ['a request that says only that it is same-site', { 'sec-fetch-site': 'same-site' }],
    ];
    it('refuses every other page: to read, to write, to listen, and without a preflight', async () => {
        await post('open', { path: draft });
        for (const [who, headers] of others()) {
            expect((await post('folders', { path: home }, headers)).status, who).toBe(403);
            const write = { folder: draft, file: 'A.ul', text: 'owned : false;\n' };
            expect((await post('write', write, headers)).status, who).toBe(403);
            const plain = { ...headers, 'content-type': 'text/plain' };
            expect((await ask(port, 'POST', '/@revival/write', plain, JSON.stringify(write))).status, who).toBe(403);
            const events = await ask(port, 'GET', '/@revival/events', headers);
            expect([events.status, events.body.includes('listening')], who).toEqual([403, false]);
        }
        const [, gateway] = others()[0]!;
        const routes = ['ping', 'node', 'get', 'keep', 'unkeep', 'create', 'deps', 'pack', 'unpack', 'rebase'];
        for (const route of [...routes, 'open', 'samples', 'mkdir', 'drafts', 'no-such-route'])
            expect((await post(route, { cid: SAMPLE }, gateway)).status, route).toBe(403);
        expect(fs.readFileSync(module, 'utf8')).toBe('a : p;\n');
    });

    it.each([
        ['node', {}],
        ['get', { cid: OTHER }],
        ['keep', { cid: SAMPLE }],
        ['unkeep', { cid: SAMPLE }],
        ['create', { area: home, name: 'never', deps: [SAMPLE] }],
        ['rebase', { root: SAMPLE, from: OTHER, to: SAMPLE }],
    ])('asks the node no more once the page gives up on a request: %s', async (route, q) => {
        // A node that takes every request and never answers.
        let waiting = 0;
        const asked = once();
        const left = once();
        const node = http.createServer((req, res) => {
            waiting++;
            asked.happened();
            res.on('close', () => --waiting || left.happened());
        });
        await new Promise<void>((ready) => node.listen(0, '127.0.0.1', ready));
        vi.stubEnv('DPM_KUBO_API', `http://127.0.0.1:${(node.address() as AddressInfo).port}`);
        const headers = { ...json, ...own() };
        const req = http.request({ host: 'localhost', port, path: `/@revival/${route}`, method: 'POST', headers });
        req.on('error', () => undefined); // it is dropped, below
        req.end(JSON.stringify(q));
        await asked.promise;
        req.destroy();
        await left.promise; // or the test runs out of time
        expect(waiting).toBe(0);
        vi.stubEnv('DPM_KUBO_API', 'http://127.0.0.1:9');
        node.close();
        expect(fs.existsSync(path.join(home, 'never'))).toBe(false);
    });

    it.runIf(hasKubo())(
        'has the node keep a package that ships with Revival, with what it depends on, and stop keeping it',
        async () => {
            const real = await startKubo();
            vi.stubEnv('DPM_KUBO_API', real.api);
            try {
                const { deps } = readManifest('samples/sets/my-beliefs');
                const kept = deps.find((d) => readManifest(`samples/sets/my-beliefs/deps/${d}`).deps.length)!;
                const under = [...readManifest(`samples/sets/my-beliefs/deps/${kept}`).deps];
                // It grows as it goes.
                for (const u of under)
                    for (const d of readManifest(`samples/sets/my-beliefs/deps/${u}`).deps)
                        if (!under.includes(d)) under.push(d);
                const said = await post('keep', { cid: kept });
                expect((JSON.parse(said.body) as string[]).sort()).toEqual([kept, ...under].sort());
                const pinned = () => real.ipfs('pin', 'ls', '--type=recursive', '-q').split('\n');
                const pins = () =>
                    pinned()
                        .filter((c) => [kept, ...under].includes(c))
                        .sort();
                expect(pins()).toEqual([kept, ...under].sort());
                expect((await post('unkeep', { cid: kept })).status).toBe(200);
                expect(pins()).toEqual([...under].sort());
            } finally {
                vi.stubEnv('DPM_KUBO_API', 'http://127.0.0.1:9');
                await real.stop();
            }
        },
        30_000,
    );

    it('never tells a browser that another page may read its answers', async () => {
        for (const [who, headers] of others()) {
            const asks = { 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' };
            for (const url of ['/@revival/folders', '/']) {
                const pre = await ask(port, 'OPTIONS', url, { ...headers, ...asks });
                expect(pre.headers['access-control-allow-origin'], who).toBeUndefined();
                const got = await ask(port, 'GET', url, headers);
                expect(got.headers['access-control-allow-origin'], who).toBeUndefined();
            }
        }
    });

    it('lets no site show it in a frame, whatever it answers', async () => {
        const answers = [
            await ask(port, 'GET', '/', own()),
            await post('folders', { path: home }),
            await post('no', {}),
        ];
        for (const { headers } of [...answers, await ask(port, 'GET', '/logo.svg', own())]) {
            expect(headers['content-security-policy']).toBe("frame-ancestors 'none'");
            expect(headers['x-content-type-options']).toBe('nosniff');
        }
    });

    it('refuses plain-text and form posts whoever sends them, and hosts that only point here', async () => {
        const q = JSON.stringify({ path: home });
        for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data'])
            expect((await ask(port, 'POST', '/@revival/folders', { 'content-type': type }, q)).status).toBe(405);
        // DNS rebinding: a name of another site's that leads to this computer. The page's origin is then that name.
        const rebound = { host: `evil.example:${port}`, origin: `http://evil.example:${port}` };
        expect((await post('folders', { path: home }, rebound)).status).toBe(403);
    });
});
