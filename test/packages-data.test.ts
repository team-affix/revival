import { expect, it, vi } from 'vitest';
import type { Got, Host, NodeStatus, Package } from '../src/model/packages';
import { createPackagesData } from '../src/packages/data';
import { createSession } from '../src/session/session';
import type { Nav } from '../src/shell/page';
import { createState } from '../src/shell/state';

const cid = (c: string) => `bafybei${c.repeat(52)}`;
const [A, B, C] = [cid('a'), cid('b'), cid('c')];
const pkg = (c: string, files: Record<string, string>, deps: string[] = []): Package => ({ cid: c, deps, files });
const low = pkg(A, { 'Low.ul': 'l : good ex;\n' });
const high = pkg(B, { 'High.ul': 'import Low;\nh : good why;\n' }, [A]);
const other = pkg(C, { 'Other.ul': 'o : good zed;\n' });
const node = (packages: Package[], more: Partial<NodeStatus> = {}): NodeStatus => ({
    api: 'http://x',
    version: '1',
    packages: packages.map((p) => ({ ...p, pinned: true })),
    ...more,
});

/** Revival's data, with nothing drawn, and a host that answers as the test says. */
function start(answers: Partial<Host>) {
    const session = createSession(answers as Host, () => undefined);
    const state = createState();
    const nav = { redraw: vi.fn(), askNode: vi.fn(async () => void (await session.askNode(data.onScreen))) };
    const data = createPackagesData(answers as Host, session, state, nav as unknown as Nav);
    const listed = () => session.packages.map((p) => p.cid);
    return { session, state, data, listed, ask: () => session.askNode(data.onScreen) };
}

it("shows what the node has now, not what it had, but leaves what is looked at until it isn't", async () => {
    let now = node([low, high, other]);
    const { state, data, listed, ask, session } = start({ node: () => Promise.resolve(now) });
    expect(await ask()).toBe(true);
    expect(await ask()).toBe(false);
    const colour = session.colorOf(C);
    state.pkgSel = B;
    now = node([other]);
    expect(await ask()).toBe(true);
    expect(listed()).toEqual([A, B, C]); // the one looked at, and what it depends on
    expect([data.pinnedOf(B), data.pinnedOf(C)]).toEqual([false, true]);
    state.pkgSel = null;
    state.mapPkgs = [B]; // open on the map
    expect(await ask()).toBe(false);
    expect(listed()).toEqual([A, B, C]);
    state.mapPkgs = [];
    expect(await ask()).toBe(true);
    expect(listed()).toEqual([C]);
    expect(session.colorOf(C)).toBe(colour);
});

it("drops nothing when the node can't say, and says why", async () => {
    let now = node([low]);
    const { data, listed, ask } = start({ node: () => Promise.resolve(now) });
    await ask();
    now = node([], { unlisted: 'It refused pin/ls.' });
    expect(await ask()).toBe(true);
    expect(data.unlisted).toBe('It refused pin/ls.');
    expect(data.pinnedOf(A)).toBeUndefined();
    now = { api: 'http://x', error: 'gone', packages: [] };
    expect(await ask()).toBe(true);
    expect(listed()).toEqual([A]);
});

it('keeps what an opened folder has installed, whatever the node says', async () => {
    const { session, listed, ask } = start({ node: () => Promise.resolve(node([other])) });
    const folder = { name: 'mine', path: '/mine', deps: [B], files: {} };
    session.takeIn({ folder, packages: [high, low] });
    await ask();
    expect(listed().sort()).toEqual([A, B, C]);
});

it('never lets an older answer replace a newer one', async () => {
    const answers: ((n: NodeStatus) => void)[] = [];
    const { listed, ask } = start({ node: () => new Promise((resolve) => answers.push(resolve)) });
    const [first, second] = [ask(), ask()];
    answers[1]!(node([other]));
    await second;
    answers[0]!(node([low]));
    expect(await first).toBe(false);
    expect(listed()).toEqual([C]);
});

it('gets what a package lacks, says how that goes, and stops when told to', async () => {
    let answer: (got: Got) => void = () => undefined;
    const get: Host['get'] = (_cid, signal) =>
        new Promise((resolve, reject) => {
            answer = resolve;
            signal?.addEventListener('abort', () => reject(signal.reason as Error));
        });
    const { data, ask, listed } = start({ node: () => Promise.resolve(node([high])), get });
    await ask();
    const first = data.getMissing(B);
    expect(data.readState(B)).toEqual({ k: 'getting', needs: [A], partly: false });
    data.cancel(B);
    await first;
    expect(data.readState(B)).toEqual({ k: 'missing', needs: [A], why: {}, partly: false });
    data.mayFindNow();
    await data.getMissing(B); // stays stopped, until the user asks again
    data.notFound.delete(B);
    const again = data.getMissing(B);
    answer({ packages: [high, low], missing: [] });
    await again;
    expect(data.readState(B)).toEqual({ k: 'ok' });
    expect(listed()).toEqual([B, A]);
});

it("opens a package by its CID, and says when it can't be had", async () => {
    let got: Got = { packages: [], missing: [C] };
    const { data, listed } = start({ get: () => Promise.resolve(got) });
    await expect(data.openCid(C)).rejects.toThrow("IPFS node doesn't have it");
    got = { packages: [], missing: [C], why: { [C]: 'not a Unilog package' } };
    await expect(data.openCid(C)).rejects.toThrow('not a Unilog package');
    got = { packages: [other], missing: [] };
    await data.openCid(` ${C} `);
    expect(listed()).toEqual([C]);
});

it('pins and unpins a package, and then knows what is pinned', async () => {
    let now = node([]);
    const { data, state, ask } = start({
        node: () => Promise.resolve(now),
        get: () => Promise.resolve({ packages: [other], missing: [] }),
        pin: () => Promise.resolve(((now = node([other])), [C])),
        unpin: () => Promise.resolve(void (now = node([]))),
    });
    await ask();
    await data.openCid(C);
    state.pkgSel = C;
    const done = data.pin(C);
    expect(data.pinning.has(C)).toBe(true);
    await done;
    expect([data.pinnedOf(C), data.pinning.size]).toEqual([true, 0]);
    await data.unpin(C);
    expect(data.pinnedOf(C)).toBe(false);
});
