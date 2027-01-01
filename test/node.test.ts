import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Kubo } from '@team-affix/dpm';
import { pack } from '@team-affix/dpm/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFolder } from '../host/disk';
import {
    createDraft,
    getPackages,
    pin,
    LIMITS,
    packDraft,
    ping,
    rebase,
    setDeps,
    status,
    unpin,
    unpackDraft,
    clearLeftovers,
} from '../host/node';
import type { Got } from '../src/model/packages';
// @ts-expect-error a script, without types
import * as script from '../scripts/kubo.mjs';

interface Real {
    api: string;
    ipfs(...args: string[]): string;
    stop(): Promise<void>;
}
const { hasKubo, startKubo } = script as {
    hasKubo(): boolean;
    startKubo(how?: { online: boolean }): Promise<Real>;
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
/** All that comes of getting a package. */
async function getTree(cid: string, signal?: AbortSignal): Promise<Required<Got>> {
    const all: Required<Got> = { packages: [], missing: [], why: {} };
    const say = ({ packages, missing, why }: Got) => {
        all.packages.push(...packages);
        all.missing.push(...missing);
        Object.assign(all.why, why);
    };
    await getPackages([cid], say, signal);
    return all;
}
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

it('says when the node answers, but its secret may not list its pins', async () => {
    const api = await kubo((req, res) => {
        if (req.url!.includes('/version')) return res.end(JSON.stringify({ Version: '1.2.3' }));
        res.statusCode = 403;
        res.end('Kubo RPC Access Denied');
    });
    const s = await status();
    expect(s).toMatchObject({ api, version: '1.2.3', packages: [] });
    expect(s.error).toBeUndefined();
    expect(s.unlisted).toMatch(/refused pin\/ls: the secret dpm has for it doesn't allow that/);
});

describe('a node that stops halfway', () => {
    const was = { ...LIMITS };
    afterEach(() => void Object.assign(LIMITS, was));

    it('is given up on when it is too slow, even once it began to answer', async () => {
        LIMITS['pin/ls'] = 0.05;
        const api = await kubo((req, res) => {
            if (req.url!.includes('/version')) return res.end(JSON.stringify({ Version: '1.2.3' }));
            res.write('{"Keys":');
        });
        expect((await status()).unlisted).toBe(`The IPFS node at ${api} didn't answer in 0.05 seconds (pin/ls).`);
    });

    it('is asked no more once everyone who asked has given up', async () => {
        let hung = 0;
        let left = 0;
        await kubo((req, res) => {
            if (req.url!.includes('/version')) return res.end(JSON.stringify({ Version: '1.2.3' }));
            hung++;
            res.on('close', () => left++);
        });
        const [one, two] = [new AbortController(), new AbortController()];
        const asked = [status([], one.signal), status([], two.signal)].map((a) => a.catch((e: Error) => e.name));
        await vi.waitFor(() => expect(hung).toBe(1));
        one.abort();
        expect(await asked[0]).toBe('AbortError');
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(left).toBe(0); // the other still waits for it
        two.abort();
        expect(await asked[1]).toBe('AbortError');
        await vi.waitFor(() => expect(left).toBe(1));
    });
});

describe.runIf(hasKubo())('with a real node', () => {
    let real: Real;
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
            const at = path.join(area, 'twice');
            expect(readFolder(at).folder.files).toEqual({ 'Top.ul': 'import Mid;\nt : good zed;\n' });
            expect(fs.readdirSync(path.join(at, 'deps')).sort()).toEqual([base, mid].sort());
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
            expect(readFolder(dir).folder.deps).toEqual([mid]);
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

    describe('listing what the node has', () => {
        it('says what is pinned, and what is only there because something pinned depends on it', async () => {
            const loose = await make({ 'Loose.ul': 'l : good ex;\n' });
            const user = await make({ 'User.ul': 'import Loose;\nu : good ex;\n' }, [loose]);
            const pinned = async () =>
                Object.fromEntries((await status()).packages.map((p) => [p.cid, p.pinned] as [string, boolean]));
            expect(await pinned()).toMatchObject({ [loose]: true, [user]: true });
            real.ipfs('pin', 'rm', loose);
            expect(await pinned()).toMatchObject({ [loose]: false, [user]: true });
            // Gone from the node, though Revival has read it before.
            real.ipfs('block', 'rm', loose);
            expect(await pinned()).not.toHaveProperty(loose);
            real.ipfs('pin', 'rm', user);
            expect(await pinned()).not.toHaveProperty(user);
        });

        it("says which packages it couldn't read, but not what isn't a package", async () => {
            const file = path.join(home, 'picture');
            fs.writeFileSync(file, 'not a package');
            const other = real.ipfs('add', '-Q', '--cid-version=1', file).trim();
            // Asked for by its CID, it is said to be something else, and not to be missing from the node.
            expect(await getTree(other)).toMatchObject({ why: { [other]: 'not a Unilog package' } });
            const slow = await make({ 'Slow.ul': 's : good ex;\n' });
            between = (command, arg) =>
                command === 'cat' && arg.startsWith(slow) ? 'context deadline exceeded' : undefined;
            const s = await status();
            expect(s.unread).toEqual([
                { cid: slow, error: expect.stringContaining('deadline') as string, pinned: true },
            ]);
            expect(s.packages.map((p) => p.cid)).toEqual(expect.arrayContaining([base, mid, top]));
            between = () => undefined;
            const again = await status();
            expect(again.unread).toEqual([]);
            expect(again.packages.map((p) => p.cid)).toContain(slow);
        });

        it('reads several at a time, at most 8, and answers everyone who asks meanwhile together', async () => {
            for (let i = 0; i < 12; i++) await make({ [`Many${i}.ul`]: `n${i} : good ex;\n` });
            let going = 0;
            let most = 0;
            between = async () => {
                most = Math.max(most, ++going);
                await new Promise((resolve) => setTimeout(resolve, 20));
                going--;
            };
            const [a, b] = await Promise.all([status(), status()]);
            expect(most).toBe(8);
            expect(b).toBe(a);
            expect(asked.filter((r) => r.startsWith('pin/ls'))).toHaveLength(1);
        });

        it('never answers after a pack without what was packed', async () => {
            const dir = await createDraft(area, 'fresh', []);
            fs.writeFileSync(path.join(dir, 'Fresh.ul'), 'f : good ex;\n');
            let release: () => void = () => undefined;
            const listed = new Promise<void>((resolve) => (release = resolve));
            let seen: () => void = () => undefined;
            const began = new Promise<void>((resolve) => (seen = resolve));
            between = (command) => (command === 'refs' ? listed : command === 'cat' ? seen() : undefined);
            await make({ 'Unseen.ul': 'q : good ex;\n' });
            const early = status();
            await began;
            const { cid } = await packDraft(dir);
            const late = status();
            release();
            expect((await late).packages.map((p) => p.cid)).toContain(cid);
            await early;
        });
    });

    describe('giving up', () => {
        /** Gives up `what` as soon as the node is asked `command` in it. */
        const giveUp = async (command: string, what: (signal: AbortSignal) => Promise<unknown>) => {
            const stop = new AbortController();
            between = (c) => {
                if (c !== command) return;
                stop.abort();
                return new Promise(() => undefined);
            };
            await expect(what(stop.signal)).rejects.toThrow(/abort/i);
            between = () => undefined;
        };

        it('leaves no draft, and the draft it was changing as it was', async () => {
            const dir = await createDraft(area, 'kept', [base]);
            const was = all(area);
            await giveUp('refs', (signal) => createDraft(area, 'one', [top], signal));
            await giveUp('get', (signal) => unpackDraft(top, area, 'two', signal));
            await giveUp('get', (signal) => setDeps(dir, [top], signal));
            await giveUp('add', (signal) => packDraft(dir, signal));
            expect(all(area)).toEqual(was);
            expect(fs.readdirSync(area)).toEqual(['kept']);
            // Given up before its turn came: it never starts.
            const slow = createDraft(area, 'three', [top]);
            const stop = new AbortController();
            const next = createDraft(area, 'three', [], stop.signal);
            stop.abort();
            await expect(next).rejects.toThrow(/abort/i);
            await slow;
        });

        it('stops a rebase, and looking at a package', async () => {
            const more = await make({ 'Base.ul': 'b : good ex;\nc : good why;\n' });
            await giveUp('add', (signal) => rebase(top, base, more, () => undefined, signal));
            const unread = await make({ 'Unread.ul': 'u : good ex;\n' });
            await giveUp('cat', (signal) => getTree(unread, signal));
        });
    });

    describe('pinning', () => {
        const pins = () => real.ipfs('pin', 'ls', '--type=recursive', '-q').split('\n').sort();

        it('pins a package with everything it depends on, and unpins only the one named', async () => {
            for (const cid of [base, mid, top]) real.ipfs('pin', 'rm', cid);
            expect((await pin(top)).sort()).toEqual([base, mid, top].sort());
            real.ipfs('repo', 'gc', '-q');
            expect(pins()).toEqual(expect.arrayContaining([base, mid, top]));
            await unpin(top);
            expect(pins()).not.toContain(top);
            expect(pins()).toEqual(expect.arrayContaining([base, mid]));
            await unpin(top); // not pinned already: fine
            await pin(top);
        });

        it("pins nothing when a package it depends on can't be had", async () => {
            const nowhere = `bafybei${'a'.repeat(52)}`;
            const cid = await make({ 'Lacking.ul': 'l : good ex;\n' }, [base, nowhere]);
            real.ipfs('pin', 'rm', cid);
            const before = pins();
            await expect(pin(cid)).rejects.toThrow("the node doesn't have it");
            expect(pins()).toEqual(before);
        });
    });

    describe('fetching', () => {
        /** Takes a package out of a node, and what only it held. */
        const remove = (from: Real, cid: string) => {
            try {
                from.ipfs('pin', 'rm', cid);
            } catch {
                // It wasn't pinned.
            }
            from.ipfs('repo', 'gc', '-q');
        };

        it('gets what another node has, all the way down, and pins nothing', async () => {
            const was = real;
            const [one, two] = [await startKubo({ online: true }), await startKubo({ online: true })];
            try {
                real = two; // where they are made
                const low = await make({ 'FarLow.ul': 'l : good ex;\n' });
                const mid = await make({ 'FarMid.ul': 'import FarLow;\nm : good why;\n' }, [low]);
                real = one;
                const high = await make({ 'FarHigh.ul': 'import FarMid;\nh : good why;\n' }, [mid]);
                vi.stubEnv('DPM_KUBO_API', one.api);
                expect((await status()).packages.map((p) => p.cid)).toEqual([high]);
                one.ipfs('swarm', 'connect', two.ipfs('id', '-f', '<addrs>').split('\n')[0]!);
                const got = await getTree(high);
                expect([got.packages.map((p) => p.cid), got.missing]).toEqual([[high, mid, low], []]);
                const now = Object.fromEntries((await status()).packages.map((p) => [p.cid, p.pinned]));
                expect(now).toEqual({ [high]: true, [mid]: false, [low]: false });
            } finally {
                real = was;
                await Promise.all([one.stop(), two.stop()]);
            }
        }, 60_000);

        it('says what nobody has, and the rest all the same, though Revival read it before', async () => {
            const low = await make({ 'GoneLow.ul': 'l : good ex;\n' });
            const high = await make({ 'GoneHigh.ul': 'import GoneLow;\nh : good why;\n' }, [low, base]);
            expect((await getTree(high)).missing).toEqual([]);
            expect((await status([low])).packages.map((p) => p.cid)).toContain(low);
            remove(real, low);
            const now = (await status([low])).packages.map((p) => p.cid);
            expect([now.includes(high), now.includes(low)]).toEqual([true, false]);
            const got = await getTree(high);
            expect(got.missing).toEqual([low]);
            expect(got.packages.map((p) => p.cid).sort()).toEqual([base, high].sort());
        });

        it('says the same of a package the node has only part of', async () => {
            const part = await make({ 'Part.ul': 'p : good ex;\n' });
            real.ipfs('pin', 'rm', part);
            real.ipfs('block', 'rm', real.ipfs('resolve', '-r', `/ipfs/${part}/Part.ul`).replace('/ipfs/', ''));
            expect(await getTree(part)).toEqual({ packages: [], missing: [part], why: {} });
            expect((await status([part])).packages.map((p) => p.cid)).not.toContain(part);
        });

        it('says each as it comes, whatever takes long, and looks once for what two ask for', async () => {
            let release: () => void = () => undefined;
            const held = new Promise<void>((resolve) => (release = resolve));
            const slow = await make({ 'Slowly.ul': 's : good ex;\n' });
            between = (command, arg) => (command === 'cat' && arg.startsWith(slow) ? held : undefined);
            const said: string[] = [];
            const one = getPackages([slow, top], ({ packages }) => said.push(...packages.map((p) => p.cid)));
            const two = getTree(slow);
            await vi.waitFor(() => expect(said).toEqual([top, mid, base]));
            release();
            await one;
            expect(said).toContain(slow);
            expect((await two).packages.map((p) => p.cid)).toEqual([slow]);
            expect(asked.filter((a) => a === `cat ${slow}/dpm.json`)).toHaveLength(1);
        });

        it('says so when no node answers', async () => {
            vi.stubEnv('DPM_KUBO_API', 'http://127.0.0.1:9');
            expect(await getTree(base)).toMatchObject({ missing: [base], why: { [base]: 'no IPFS node answers' } });
        });
    });

    it("never reads a draft's deps/: what it packs is checked against what the node has", async () => {
        const dir = await createDraft(area, 'altered', [base]);
        fs.writeFileSync(path.join(dir, 'Mine.ul'), 'import Base;\none = b;\n');
        fs.writeFileSync(path.join(dir, 'deps', base, 'Base.ul'), 'altered : x;\n');
        const { cid } = await packDraft(dir);
        fs.rmSync(path.join(dir, 'deps'), { recursive: true });
        expect((await packDraft(dir)).cid).toBe(cid);
    });

    it('rebases away from a package nobody has', async () => {
        const nowhere = `bafybei${'a'.repeat(52)}`;
        const old = await make({ 'Uses.ul': 'import Base;\nu : good why;\n' }, [nowhere]);
        const root = await make({ 'Root.ul': 'import Uses;\nr : good zed;\n' }, [old]);
        const said: unknown[] = [];
        await rebase(root, nowhere, base, (e) => said.push(e));
        expect(said.at(-1)).toMatchObject({ k: 'done' });
        const { root: now } = said.at(-1) as { root: string };
        expect((await getTree(now)).missing).toEqual([]);
        // Not when another is missing too.
        const other = `bafybei${'b'.repeat(52)}`;
        const two = await make({ 'Two.ul': 't : good why;\n' }, [nowhere, other]);
        await expect(rebase(two, nowhere, base, () => undefined)).rejects.toThrow("the node doesn't have it");
    });

    it('clears away what a Revival that was killed left half made, and nothing else', async () => {
        // Another Revival, stopped by the node while it installs what its draft depends on.
        between = (command) => (command === 'get' ? new Promise(() => undefined) : undefined);
        const code =
            `import { createServer } from 'vite';` +
            `const vite = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, ws: false } });` +
            `const { createDraft } = await vite.ssrLoadModule('/host/node.ts');` +
            `await createDraft(${JSON.stringify(area)}, 'left', ['${base}']);`;
        const other = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'inherit' });
        const dead = new Promise((resolve) => other.once('exit', resolve));
        try {
            await vi.waitFor(() => expect(asked).toContain(`get ${base}`), { timeout: 15_000 });
            const [left] = fs.readdirSync(area);
            expect(left).toMatch(/^\.left-/);
            clearLeftovers(area); // still at work
            expect(fs.readdirSync(area)).toEqual([left]);
            other.kill('SIGKILL');
            await dead;
            // Folders that look like it, but aren't certain to be: named so, moved, on another computer, or added to.
            const like = (name: string, change: (making: Record<string, unknown>) => void, more?: string) => {
                const at = path.join(area, name);
                fs.cpSync(path.join(area, left!), at, { recursive: true });
                const file = path.join(at, 'revival.json');
                const making = { ...(JSON.parse(fs.readFileSync(file, 'utf8')) as object), at };
                change(making);
                fs.writeFileSync(file, JSON.stringify(making));
                if (more) fs.writeFileSync(path.join(at, more), 'mine');
                return name;
            };
            const named = `.draft-${'0'.repeat(8)}`;
            fs.mkdirSync(path.join(area, named));
            const stay = [
                named,
                like('.moved', (m) => (m.at = path.join(area, left!))),
                like('.elsewhere', (m) => (m.on = 'another computer')),
                like('.added', () => undefined, 'notes.txt'),
            ];
            between = () => undefined;
            await createDraft(area, 'next', []);
            expect(fs.readdirSync(area).sort()).toEqual([...stay, 'next'].sort());
        } finally {
            other.kill('SIGKILL');
        }
    }, 30_000);
});
