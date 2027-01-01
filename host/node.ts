// Revival's side of IPFS: the Kubo node the dpm command talks to (`dpm node`, or $DPM_KUBO_API), through DPM's
// library. Creating a draft with dependencies, setting a draft's dependencies, packing, unpacking and rebasing all
// go through it. Like disk.ts, this runs in Node, outside the page.
//
// It follows DPM's rule (DPM's docs/engineering.md): decide, then commit. Everything a step needs is fetched before
// anything is written, and a rebased package is checked with Unilog before it is packed, which is what pins it.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    DEPS,
    depsOf,
    type Entry,
    type FetchOptions,
    fetchTree,
    install,
    isCid,
    Kubo,
    KuboError,
    MANIFEST,
    ManifestError,
    parseManifest,
    readManifest,
    readPackageFolder,
    writeManifest,
} from '@team-affix/dpm';
import { ClientConfig, pack, unpack } from '@team-affix/dpm/client';
import type { Files, Got, NodeLink, NodePackage, NodeStatus, Package, RebaseEvent } from '../src/model/packages';
import { shortCid } from '../src/model/packages';
import { load } from '../src/unilog';
import { readFolder, unilogFiles } from './disk';

/**
 * How long the node has for each request, in seconds, its answer read to the end. A computer that is off, or behind a
 * firewall, may never answer. One that may search the network gets as long as it was told to search, and a little more.
 */
export const LIMITS: Record<string, number> = { version: 5, 'pin/ls': 30, 'pin/add': 60, 'pin/rm': 30, add: 240 };
/** How long it may search the network for a package, in seconds, as for the dpm command. */
const SEARCH = 120;

/** DPM's Kubo client, with time limits, a way to stop it, and more to ask: what is pinned in the node. */
class Node extends Kubo {
    /** Stops whatever is being asked, when whoever asked gives up. */
    signal?: AbortSignal;

    /** What `add` is told besides what DPM tells it. */
    private adding?: Record<string, string>;

    /** As DPM's own, with a time limit and `signal`: DPM's has neither, and waits for a node that never answers. */
    protected override async call(
        command: string,
        params: Record<string, string | string[]> = {},
        body?: Buffer,
        type = 'application/octet-stream',
    ): Promise<Response> {
        const url = new URL(`/api/v0/${command}`, this.api);
        const all = command === 'add' ? { ...params, ...this.adding } : params;
        for (const [k, v] of Object.entries(all)) for (const one of [v].flat()) url.searchParams.append(k, one);
        const limit = LIMITS[command] ?? (params.timeout ? parseInt(String(params.timeout)) : SEARCH) + 5;
        const late = new AbortController();
        const timer = setTimeout(
            () =>
                late.abort(
                    new KuboError(`The IPFS node at ${this.api} didn't answer in ${limit} seconds (${command}).`),
                ),
            limit * 1000,
        );
        timer.unref(); // left running when it answers: the answer has yet to be read
        const secret = this['authorization'] as string | undefined;
        let res: Response;
        try {
            res = await fetch(url, {
                method: 'POST',
                headers: { ...(body && { 'content-type': type }), ...(secret && { authorization: secret }) },
                signal: this.signal ? AbortSignal.any([this.signal, late.signal]) : late.signal,
                ...(body && { body: body as Uint8Array<ArrayBuffer> }),
            });
        } catch (e) {
            clearTimeout(timer);
            this.signal?.throwIfAborted();
            if (e instanceof KuboError) throw e;
            throw new KuboError(
                `Cannot reach the IPFS node at ${this.api} (${(e as Error).message}). Is Kubo running ('ipfs daemon')?`,
            );
        }
        if (res.ok) return res;
        const text = (await res.text()).trim();
        clearTimeout(timer);
        if (res.status === 401 || res.status === 403)
            throw new KuboError(
                `The IPFS node at ${this.api} refused ${command}: ` +
                    (secret
                        ? "the secret dpm has for it doesn't allow that."
                        : 'it needs a secret. Give dpm one: dpm node set <url> <secret>.'),
            );
        let message = text;
        try {
            message = (JSON.parse(text) as { Message?: string }).Message ?? text;
        } catch {
            // not JSON: keep the text
        }
        // DPM takes "not found" to mean that a package has no dpm.json. This is the node not having the package.
        message = message.replace('block was not found locally', "the node doesn't have it");
        throw new KuboError(`IPFS ${command} failed: ${message}`);
    }
    async pins(): Promise<string[]> {
        return Object.keys(
            (await this.json<{ Keys?: Record<string, unknown> }>('pin/ls', { type: 'recursive' })).Keys ?? {},
        );
    }
    /** Pins packages the node has, whole: all of them in one request. */
    async pin(cids: string[]): Promise<void> {
        await (await this.call('pin/add', { arg: cids, recursive: 'true' })).text();
    }
    async unpin(cid: string): Promise<void> {
        await (await this.call('pin/rm', { arg: cid, recursive: 'true' })).text();
    }
    /** Adds a package's files without pinning them: its CID. With `only-hash`, only says what that would be. */
    async addLoose(entries: readonly Entry[], how: { 'only-hash'?: 'true' } = {}): Promise<string> {
        this.adding = { pin: 'false', ...how };
        try {
            return await this.addFolder(entries);
        } finally {
            this.adding = undefined;
        }
    }
    /** Which node it is, and as whom Revival asks it. */
    key(): string {
        return JSON.stringify([this.api, this['authorization'] as string | undefined]);
    }
    /** As DPM's own, saying plainly why there is no package. */
    override async fetch(cid: string): Promise<void> {
        try {
            await super.fetch(cid);
        } catch (e) {
            const { message } = e as Error;
            if (/not found locally/.test(message)) throw new KuboError("the node doesn't have it, and is offline");
            if (/deadline exceeded/.test(message))
                throw new KuboError(`the node doesn't have it, and found nobody who does in ${this.timeout}`);
            throw e;
        }
    }
    /** Whether the node has all of `cid` already: it looks nowhere else for it. */
    async has(cid: string): Promise<boolean> {
        try {
            const res = await this.call('refs', { arg: cid, recursive: 'true', offline: 'true', timeout: '5s' });
            // What is missing is said in the stream, not in the status.
            return (await res.text())
                .split('\n')
                .filter(Boolean)
                .every((line) => !(JSON.parse(line) as { Err?: string }).Err);
        } catch {
            return false;
        }
    }
}

/**
 * The node dpm talks to, with its secret if it has one: made by DPM's own client config, so it is the same one. It may
 * search the network for a package for `seconds`.
 */
function node(signal?: AbortSignal, seconds = SEARCH): Node {
    const kubo = Object.setPrototypeOf(ClientConfig.load().kubo(`${seconds}s`), Node.prototype) as Node;
    kubo.signal = signal;
    return kubo;
}

// A CID's content never changes, so a package read once is kept for as long as Revival runs. So is the fact that a
// pin isn't a DPM package.
const known = new Map<string, Package>();
const notPackages = new Set<string>();

/** What Kubo says of a pin that can't hold a dpm.json at all: a file, a picture, or data that isn't files. */
const NOT_A_FOLDER = /wrong kind|key not found|is a directory|invalid segment/i;
const notAPackage = (e: unknown) => e instanceof ManifestError || NOT_A_FOLDER.test((e as Error).message);
/** What an error says when neither the node nor anyone it reaches has the package. */
const NOT_THERE = /the node doesn't have it|deadline exceeded/;

/** A package's own Unilog files and its dependencies, read from the node: written to a temporary folder. */
async function packageOf(kubo: Kubo, cid: string): Promise<Package> {
    const got = known.get(cid);
    if (got) return got;
    // Its dpm.json first: a CID can be anything, of any size, and only a package is worth reading whole.
    await depsOf(kubo, cid);
    await kubo.fetch(cid);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-pkg-'));
    try {
        const dir = path.join(tmp, cid);
        await kubo.exportTo(cid, dir);
        const p = { cid, deps: [...readManifest(dir).deps], files: unilogFiles(dir) };
        known.set(cid, p);
        return p;
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

/** Whether a node answers. */
async function reach(kubo: Kubo): Promise<NodeLink> {
    try {
        return { api: kubo.api, version: await kubo.version() };
    } catch (e) {
        return { api: kubo.api, error: (e as Error).message };
    }
}

/** Whether the node dpm talks to answers. DPM's config is read again each time, so `dpm node set` shows at once. */
export async function ping(): Promise<NodeLink> {
    return reach(node());
}

/** How many packages are read from the node at a time. */
const AT_ONCE = 8;
/** Does `act` for each of `list`, AT_ONCE at a time. The list may grow meanwhile. `act` never fails. */
async function forEach<T>(list: T[], act: (item: T) => Promise<void>): Promise<void> {
    const going = new Set<Promise<void>>();
    for (let next = 0; next < list.length || going.size;) {
        if (next < list.length && going.size < AT_ONCE) {
            const one = act(list[next++]!).finally(() => going.delete(one));
            going.add(one);
        } else await Promise.race(going);
    }
}

/** What the node is being asked for right now: whoever asks meanwhile gets the same answer. */
let asking: { key: string; answer: Promise<NodeStatus>; waiting: number; stop: AbortController } | undefined;
/** Revival changed what the node has: an answer still on its way may lack it, so the next to ask, asks afresh. */
const nodeChanged = () => (asking = undefined);

/**
 * Whether the node answers, and the DPM packages in it: those pinned, and what they depend on where the node has that
 * too (`dpm pack` pins a package, not its dependencies). Nothing is fetched from the network. When everyone who asked
 * has given up (`signal`), the node is asked no more.
 */
export async function status(signal?: AbortSignal): Promise<NodeStatus> {
    signal?.throwIfAborted();
    const stop = new AbortController();
    const kubo = node(stop.signal, 20);
    const key = kubo.key();
    if (asking?.key !== key) asking = { key, answer: holds(kubo), waiting: 0, stop };
    const mine = asking;
    const over = () => {
        if (asking === mine) asking = undefined;
    };
    mine.waiting++;
    return new Promise((resolve, reject) => {
        const leave = () => {
            reject(signal!.reason as Error);
            if (--mine.waiting) return;
            over();
            mine.stop.abort();
        };
        signal?.addEventListener('abort', leave);
        void mine.answer.then(resolve, reject).finally(() => {
            signal?.removeEventListener('abort', leave);
            over();
        });
    });
}
async function holds(kubo: Node): Promise<NodeStatus> {
    const link = await reach(kubo);
    if (link.error) return { ...link, packages: [] };
    let pins: Set<string>;
    try {
        pins = new Set(await kubo.pins());
    } catch (e) {
        return { ...link, packages: [], unlisted: (e as Error).message };
    }
    const list = [...pins].filter((cid) => isCid(cid) && !notPackages.has(cid));
    const listed = new Set(list);
    const found = new Map<string, NodePackage>();
    const unread: { cid: string; error: string }[] = [];
    await forEach(list, async (cid) => {
        const pinned = pins.has(cid);
        try {
            // Revival may have read a dependency from somewhere else: that the node has it, only the node can say.
            // If it can't be found there, the page shows it as missing.
            if (!pinned && !(await kubo.has(cid))) return;
            const p = await packageOf(kubo, cid);
            found.set(cid, { ...p, pinned });
            for (const dep of p.deps) {
                if (listed.has(dep)) continue;
                listed.add(dep);
                list.push(dep);
            }
        } catch (e) {
            const error = (e as Error).message;
            // Pinned, but not a DPM package: not Revival's business. Any other failure is said, and tried again next time.
            if (notAPackage(e)) notPackages.add(cid);
            else unread.push({ cid, error });
        }
    });
    // In the same order each time: Kubo gives its pins in any.
    return { ...link, packages: list.sort().flatMap((cid) => found.get(cid) ?? []), unread };
}

/**
 * Gets a package and everything it depends on, to look at: from what Revival has read or ships with (`bundled`), else
 * through the node, which looks for it on the network. Like `dpm install`, it pins nothing. What can't be had is
 * left out, and said.
 */
export async function getTree(cid: string, bundled: Map<string, Package>, signal?: AbortSignal): Promise<Got> {
    const kubo = node(signal, 60);
    const packages: Package[] = [];
    const missing: string[] = [];
    const why: Record<string, string> = {};
    const seen = new Set<string>();
    const get = async (c: string): Promise<void> => {
        if (seen.has(c)) return;
        seen.add(c);
        let p: Package;
        try {
            if (!isCid(c)) throw new Error(`Not a CID: ${c}`);
            p = known.get(c) ?? bundled.get(c) ?? (await packageOf(kubo, c));
        } catch (e) {
            signal?.throwIfAborted();
            missing.push(c);
            const error = (e as Error).message;
            if (!isCid(c) || notAPackage(e)) why[c] = 'not a Unilog package';
            else if (!NOT_THERE.test(error)) why[c] = error;
            return;
        }
        packages.push(p);
        await Promise.all(p.deps.map(get)); // side by side: one nobody has takes a minute to give up on
    };
    await get(cid);
    return { packages, missing, ...(Object.keys(why).length && { why }) };
}

/** Copies of packages on this computer: each one's folder, by CID. */
export type Copies = ReadonlyMap<string, string>;

/** The packages installed in a draft, in its deps/<cid>/. */
export function installedIn(dir: string): Map<string, string> {
    const deps = path.join(dir, DEPS);
    const names = fs.existsSync(deps) ? fs.readdirSync(deps).filter(isCid) : [];
    return new Map(names.map((cid) => [cid, path.join(deps, cid)]));
}

/**
 * For DPM's fetchTree and install: before a package is fetched, one the node lacks is put in it from its copy on this
 * computer, not pinned, as if it had been fetched. Only when it is the very same package: the same files have the
 * same CID. Otherwise the node looks for it on the network, as ever.
 */
const fromCopies = (kubo: Node, copies: Copies): FetchOptions => ({
    async before(cid) {
        const from = copies.get(cid);
        if (!from || !fs.existsSync(from) || (await kubo.has(cid))) return;
        const entries = readPackageFolder(from);
        if ((await kubo.addLoose(entries, { 'only-hash': 'true' })) === cid) await kubo.addLoose(entries);
    },
});

/**
 * Pins a package in the node, with everything it depends on, so that its garbage collection leaves them. Gives
 * their CIDs. What the node lacks is fetched first, or taken from `copies`. If any of them can't be had, nothing is
 * pinned.
 */
export async function pin(cid: string, copies: Copies = new Map(), signal?: AbortSignal): Promise<string[]> {
    const kubo = node(signal);
    const tree = Object.keys((await fetchTree(kubo, [cid], fromCopies(kubo, copies))).packages);
    await kubo.pin(tree);
    nodeChanged();
    return tree;
}

/**
 * Unpins a package: only this one, not what it depends on, which others may need. The node still has it until
 * its garbage collection. One that isn't pinned is left as it is.
 */
export async function unpin(cid: string, signal?: AbortSignal): Promise<void> {
    if (!isCid(cid)) throw new Error(`Not a CID: '${cid}'`);
    try {
        await node(signal).unpin(cid);
    } catch (e) {
        if (!/not pinned/i.test((e as Error).message)) throw e;
    }
    nodeChanged();
}

/** The changes going on in each folder: one at a time, in the order they were asked for. */
const turns = new Map<string, Promise<unknown>>();
async function inTurn<T>(dir: string, signal: AbortSignal | undefined, change: () => Promise<T>): Promise<T> {
    const at = path.resolve(dir);
    const start = () => {
        signal?.throwIfAborted(); // given up while it waited
        return change();
    };
    const mine = (turns.get(at) ?? Promise.resolve()).then(start, start);
    turns.set(at, mine);
    try {
        return await mine;
    } finally {
        if (turns.get(at) === mine) turns.delete(at);
    }
}

const NAME = /^[a-z0-9][a-z0-9-]*$/;
/** What a folder that a draft is being made in says of itself: where it was made, and by which process. */
interface Making {
    at: string;
    pid: number;
    /** Which computer, and which set of process numbers on it (a container has its own). */
    on: string;
}
const MAKING = 'revival.json';
const here = (): string => {
    let numbers = '';
    try {
        numbers = fs.readlinkSync('/proc/self/ns/pid');
    } catch {
        // Not Linux: a computer has only one.
    }
    return `${os.hostname()} ${numbers}`;
};
/** The folders this Revival is making drafts in right now. */
const making = new Set<string>();

/** Whether a process is running. If it can't be told, it is. */
function running(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return (e as NodeJS.ErrnoException).code !== 'ESRCH';
    }
}

/**
 * Deletes what is left in `area` of drafts that a Revival was making when it was killed. Only a folder that says it is
 * that, in that very place, with nothing in it but that, and whose Revival ran on this computer and is gone.
 */
export function clearLeftovers(area: string): void {
    const parent = path.resolve(area);
    let entries: fs.Dirent[];
    try {
        entries = fs.readdirSync(parent, { withFileTypes: true });
    } catch {
        return; // no such folder yet
    }
    for (const e of entries) {
        const at = path.join(parent, e.name);
        if (!e.isDirectory() || !e.name.startsWith('.') || making.has(at)) continue;
        try {
            if (fs.readdirSync(at).some((n) => n !== MAKING && n !== 'draft')) continue;
            const m = JSON.parse(fs.readFileSync(path.join(at, MAKING), 'utf8')) as Partial<Making> | null;
            if (m?.at !== at || m.on !== here() || !Number.isInteger(m.pid)) continue;
            // This Revival's own number, on a folder it isn't making: one before it had the same number.
            if (m.pid !== process.pid && running(m.pid!)) continue;
            fs.rmSync(at, { recursive: true, force: true });
        } catch {
            // It doesn't say, or can't be read: it stays.
        }
    }
}

/**
 * A new draft's folder, named `name` in `area`: it appears whole, or not at all. What it needs is fetched (`fetch`),
 * then it is made (`fill`) in a hidden folder beside its place, and moved there. A folder that is already there, even
 * one made in the meantime, is never written to or deleted.
 */
async function newDraft(
    area: string,
    name: string,
    signal: AbortSignal | undefined,
    fetch: () => Promise<unknown>,
    fill: (dir: string) => Promise<unknown>,
): Promise<string> {
    if (!NAME.test(name)) throw new Error("A draft's name is lowercase letters, digits and -.");
    if (!area.trim()) throw new Error('Choose a drafts folder first.');
    const dir = path.resolve(area, name);
    const taken = () => new Error(`There is already a folder ${dir}`);
    return inTurn(dir, signal, async () => {
        if (fs.existsSync(dir)) throw taken();
        await fetch();
        clearLeftovers(area);
        const tmp = path.join(path.dirname(dir), `.${name}-${randomUUID()}`);
        const draft = path.join(tmp, 'draft');
        making.add(tmp);
        try {
            fs.mkdirSync(tmp, { recursive: true });
            const m: Making = { at: tmp, pid: process.pid, on: here() };
            fs.writeFileSync(path.join(tmp, MAKING), JSON.stringify(m));
            fs.mkdirSync(draft);
            await fill(draft);
            signal?.throwIfAborted();
            // A rename may replace an empty folder. Making the folder first can't: it fails if anything is there.
            // (Windows never renames onto a folder, so there the rename itself says so.)
            const reserve = process.platform !== 'win32';
            try {
                if (reserve) fs.mkdirSync(dir);
            } catch (e) {
                throw (e as NodeJS.ErrnoException).code === 'EEXIST' ? taken() : e;
            }
            try {
                fs.renameSync(draft, dir);
            } catch (e) {
                if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw taken();
                if (reserve) fs.rmdirSync(dir); // the empty one just made: rmdir takes no other
                throw e;
            }
        } finally {
            fs.rmSync(tmp, { recursive: true, force: true });
            making.delete(tmp);
        }
        return dir;
    });
}

/**
 * A new draft: a package folder in the drafts folder, depending on `deps`, with no modules yet, and a unilog.json
 * for the unilog command. What it depends on is fetched before the folder is made, then installed in it. A draft
 * without dependencies needs no node.
 */
export async function createDraft(
    area: string,
    name: string,
    deps: string[],
    signal?: AbortSignal,
    copies: Copies = new Map(),
): Promise<string> {
    const kubo = node(signal);
    const opts = fromCopies(kubo, copies);
    return newDraft(
        area,
        name,
        signal,
        () => fetchTree(kubo, deps, opts),
        async (dir) => {
            writeManifest(dir, { deps });
            // For the unilog command, as in the samples: where modules are (the draft, and what is installed), and
            // what to check. Each module added to the draft is added to "check" as it is written.
            fs.writeFileSync(
                path.join(dir, 'unilog.json'),
                JSON.stringify({ roots: ['.', 'deps/*'], check: [] }, null, 4) + '\n',
            );
            await install(dir, kubo, opts);
        },
    );
}

/**
 * Sets what a draft depends on: fetched first, then written to its dpm.json and installed (dpm dep add/rm, install).
 * If it can't be installed, the draft is put back as it was.
 */
export async function setDeps(
    dir: string,
    deps: string[],
    signal?: AbortSignal,
    copies: Copies = new Map(),
): Promise<void> {
    return inTurn(dir, signal, async () => {
        readManifest(dir); // only in a DPM project
        const kubo = node(signal);
        const opts = fromCopies(kubo, new Map([...copies, ...installedIn(dir)]));
        await fetchTree(kubo, deps, opts);
        const manifest = path.join(dir, MANIFEST);
        const installed = path.join(dir, DEPS);
        const was = fs.readFileSync(manifest);
        const had = fs.existsSync(installed) ? new Set(fs.readdirSync(installed)) : undefined;
        try {
            writeManifest(dir, { deps });
            await install(dir, kubo, opts);
        } catch (e) {
            fs.writeFileSync(manifest, was);
            // `dpm install` takes old packages out last, so they are still there: only what it added goes.
            for (const name of fs.existsSync(installed) ? fs.readdirSync(installed) : [])
                if (!had?.has(name) && isCid(name.split('.')[0]!))
                    fs.rmSync(path.join(installed, name), { recursive: true, force: true });
            if (!had && fs.existsSync(installed) && !fs.readdirSync(installed).length) fs.rmdirSync(installed);
            throw e;
        }
    });
}

/** A package's Unilog files, of all its files. */
const unilogOf = (entries: readonly Entry[]): Files =>
    Object.fromEntries(
        entries.flatMap((e) => (!e.dir && e.path.endsWith('.ul') ? [[e.path, e.content.toString('utf8')]] : [])),
    );

/**
 * What Unilog says is wrong with a package, in its tree: its own `files`, then everything it depends on. Nothing, if
 * it checks. `name` is what the package is called in what it says.
 */
async function problemIn(
    files: Files,
    deps: readonly string[],
    packageAt: (cid: string) => Package | Promise<Package>,
    name?: string,
): Promise<string | undefined> {
    const all: Files = {};
    for (const [f, t] of Object.entries(files)) all[`/p/new/${f}`] = t;
    const tree = new Set(deps);
    // It grows as it goes: dependencies have dependencies.
    for (const cid of tree) {
        const p = await packageAt(cid);
        for (const [f, t] of Object.entries(p.files)) all[`/p/${cid}/${f}`] = t;
        p.deps.forEach((d) => tree.add(d));
    }
    const problem = load(
        all,
        ['new', ...tree].map((n) => `/p/${n}`),
    ).problems[0];
    if (!problem) return;
    const message = problem.message.replace(/^\/p\/[^:]+:\d+:\d+: /, '');
    const where = problem.file?.replace(/^\/p\/([^/]+)\//, (_m, n: string) =>
        n !== 'new' ? `${shortCid(n)}/` : name ? `${name}/` : '',
    );
    return where ? `${where}${problem.line ? `, line ${problem.line}` : ''}: ${message}` : message;
}

/**
 * Packs a draft (dpm pack): its package goes into the node, pinned. The draft stays as it is. Its files are read
 * once: what Unilog checks is what is packed, whatever is saved meanwhile. A draft that doesn't check isn't packed.
 */
export async function packDraft(dir: string, signal?: AbortSignal): Promise<Package> {
    return inTurn(dir, signal, async () => {
        readManifest(dir); // only a DPM project
        const entries = readPackageFolder(dir);
        const manifest = entries.find((e) => e.path === MANIFEST);
        if (!manifest || manifest.dir) throw new ManifestError(`${dir} has no ${MANIFEST}`);
        const deps = [...parseManifest(manifest.content.toString('utf8'), path.join(dir, MANIFEST)).deps];
        const files = unilogOf(entries);
        const installed = new Map(readFolder(dir).packages.map((p) => [p.cid, p]));
        const problem = await problemIn(files, deps, (cid) => {
            const p = installed.get(cid);
            if (!p) throw new Error(`${cid} isn't installed: run 'dpm install'`);
            return p;
        });
        if (problem) throw new Error(`It doesn't check, so it can't be packed. ${problem}`);
        const cid = await node(signal).addFolder(entries); // what DPM's pack does, with the files read above
        const p = { cid, deps, files };
        known.set(cid, p);
        nodeChanged();
        return p;
    });
}

/**
 * A new draft made from a package (dpm unpack, then dpm install), in the drafts folder: its whole tree is fetched
 * before the folder is made.
 */
export async function unpackDraft(
    cid: string,
    area: string,
    name: string,
    signal?: AbortSignal,
    copies: Copies = new Map(),
): Promise<string> {
    const kubo = node(signal);
    const opts = fromCopies(kubo, copies);
    return newDraft(
        area,
        name,
        signal,
        () => fetchTree(kubo, [cid], opts),
        async (dir) => {
            await unpack(dir, cid, kubo);
            await install(dir, kubo, opts);
        },
    );
}

/**
 * Rebases `root` from one package to another: every package in root's tree that depends on `from`, directly or
 * not, is rebuilt with `from` swapped for `to`, and each that uses a rebuilt one is rebuilt in turn, up to root
 * itself. Bottom up, each is checked with Unilog in its new tree before it is packed; the first that doesn't check
 * stops the rebase. What was packed before it stays in the node: those packages are good ones. `from` itself needn't
 * be anywhere any more, unless `to` depends on it.
 */
export async function rebase(
    root: string,
    from: string,
    to: string,
    say: (e: RebaseEvent) => void,
    signal?: AbortSignal,
    copies: Copies = new Map(),
): Promise<void> {
    for (const c of [root, from, to]) if (!isCid(c)) throw new Error(`Not a CID: '${c}'`);
    if (from === to) throw new Error('Swap a package for a different one.');
    if (from === root) throw new Error("The package to swap out is in the root's tree, not the root itself.");
    const kubo = node(signal);
    const opts = fromCopies(kubo, copies);
    const graph = { ...(await fetchTree(kubo, [to], opts)).packages };
    // Then root's tree, but not the package going out, nor what only it needs: perhaps nobody has them any more.
    const rest = new Set([root]);
    for (const c of rest) {
        if (c === from || graph[c]) continue;
        await opts.before!(c);
        await kubo.fetch(c).catch((e: Error) => {
            throw new KuboError(`Could not fetch ${c}: ${e.message}`);
        });
        const deps = await depsOf(kubo, c);
        graph[c] = { deps };
        deps.forEach((d) => rest.add(d));
    }
    const uses = (c: string) => graph[c]?.deps ?? [];
    const reaches = new Map<string, boolean>();
    const reachesFrom = (c: string): boolean => {
        if (c === from) return true;
        if (!reaches.has(c)) reaches.set(c, uses(c).some(reachesFrom));
        return reaches.get(c)!;
    };
    if (!reachesFrom(root)) throw new Error(`${shortCid(root)} doesn't depend on ${shortCid(from)}, directly or not.`);
    const order: string[] = [];
    const visit = (c: string) => {
        if (order.includes(c)) return;
        for (const d of uses(c)) if (d !== from && reachesFrom(d)) visit(d);
        order.push(c);
    };
    visit(root);
    say({ k: 'plan', order });

    const made = new Map<string, string>([[from, to]]);
    for (const cid of order) {
        signal?.throwIfAborted();
        say({ k: 'check', cid });
        const deps = [...new Set(uses(cid).map((d) => made.get(d) ?? d))];
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-rebase-'));
        try {
            await unpack(dir, cid, kubo);
            writeManifest(dir, { deps });
            const own = unilogFiles(dir);
            const message = await problemIn(own, deps, (c) => packageOf(kubo, c), shortCid(cid));
            if (message) {
                say({ k: 'failed', cid, message });
                return;
            }
            const now = await pack(dir, kubo);
            nodeChanged();
            known.set(now, { cid: now, deps, files: own });
            made.set(cid, now);
            say({ k: 'made', cid, made: now });
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
    made.delete(from);
    say({ k: 'done', root: made.get(root)!, made: Object.fromEntries(made) });
}
