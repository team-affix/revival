import { describe, expect, it, vi } from 'vitest';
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

/** What the host is asked to fetch, and what the test has it say. */
interface Asked {
    cids: string[];
    say: (got: Partial<Got>) => void;
    end: () => void;
    signal: AbortSignal;
}
/** Revival's data, with nothing drawn, and a host that answers as the test says. */
function start(answers: Partial<Host>) {
    const gets: Asked[] = [];
    const host = {
        get: (cids, say, signal) =>
            new Promise<void>((end, fail) => {
                signal!.addEventListener('abort', () => fail(signal!.reason as Error));
                gets.push({ cids, say: (got) => say({ packages: [], missing: [], ...got }), end, signal: signal! });
            }),
        ...answers,
    } as Host;
    const session = createSession(host, () => undefined);
    const state = createState();
    const nav = { redraw: vi.fn(), askNode: vi.fn(async () => void (await session.askNode(data.onScreen))) };
    const data = createPackagesData(host, session, state, nav as unknown as Nav);
    const listed = () => session.packages.map((p) => p.cid);
    return { session, state, data, gets, nav, listed, ask: () => session.askNode(data.onScreen) };
}
const draft = (deps: string[], files = {}) => ({ folder: { name: 'mine', path: '/mine', deps, files } });

it('shows what the node has now, not what it had, and asks it for what is looked at too', async () => {
    let now = node([low, high, other]);
    const asked = vi.fn(() => Promise.resolve(now));
    const { state, data, listed, ask, session } = start({ node: asked });
    expect(await ask()).toBe(true);
    expect(await ask()).toBe(false);
    const colour = session.colorOf(C);
    state.pkgSel = B;
    session.takeIn(draft([A]));
    now = node([other], { packages: [other, { ...high }, low].map((p) => ({ ...p, pinned: p === other })) });
    expect(await ask()).toBe(true);
    expect(asked).toHaveBeenLastCalledWith([A, B]);
    expect(listed()).toEqual([A, B, C]);
    expect([data.pinnedOf(B), data.pinnedOf(C)]).toEqual([false, true]);
    now = node([other]);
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
    now = node([], { unread: [{ cid: A, error: 'busy', pinned: true }] });
    expect(await ask()).toBe(true);
    expect(data.pinnedOf(A)).toBe(true);
    now = { api: 'http://x', error: 'gone', packages: [] };
    expect(await ask()).toBe(true);
    expect(listed()).toEqual([A]);
});

describe('what a pinned package or a draft depends on', () => {
    const D = cid('d');
    const top = pkg(D, {}, [B, C]);

    it('is fetched by itself, all the way down, and shown as it comes', async () => {
        const { data, ask, gets, listed, nav, session } = start({ node: () => Promise.resolve(node([top])) });
        session.takeIn(draft([A]));
        expect(gets.map((g) => g.cids)).toEqual([[A]]); // the node needn't have answered yet
        await ask();
        // The next question takes over what the one before was asked, and only then ends it.
        expect(gets.map((g) => g.cids)).toEqual([[A], [A, B, C]]);
        expect(gets[0]!.signal.aborted).toBe(false);
        gets[1]!.say({});
        expect(gets[0]!.signal.aborted).toBe(true);
        expect(data.absent()).toEqual([
            { cid: A, pinned: false, state: { k: 'fetching' }, neededBy: ['mine'] },
            { cid: B, pinned: false, state: { k: 'fetching' }, neededBy: [D] },
            { cid: C, pinned: false, state: { k: 'fetching' }, neededBy: [D] },
        ]);
        gets[1]!.say({ packages: [high], missing: [C] });
        await vi.waitFor(() => expect(listed()).toEqual([D, B]));
        expect(nav.redraw).toHaveBeenCalled();
        expect(data.stateOf(C)).toEqual({ k: 'unavailable', reason: 'could not be located' });
        expect(data.readState(B)).toEqual({ k: 'getting', needs: [A], partly: false });
        gets[1]!.say({ packages: [low] });
        gets[1]!.end();
        await vi.waitFor(() => expect(data.readState(B)).toEqual({ k: 'ok' }));
        expect(data.absent().map((a) => a.cid)).toEqual([C]);
        expect(gets).toHaveLength(2);
    });

    it('goes from there to being fetched to unavailable, once nobody has it', async () => {
        let now = node([high], { packages: [high, low].map((p) => ({ ...p, pinned: p === high })) });
        const { data, ask, gets } = start({ node: () => Promise.resolve(now) });
        await ask();
        expect([data.stateOf(A), data.pinnedOf(A), gets.length]).toEqual([{ k: 'ok' }, false, 0]);
        now = node([high]);
        await ask();
        expect([data.stateOf(A), data.pinnedOf(A)]).toEqual([{ k: 'fetching' }, false]);
        gets[0]!.say({ missing: [A] });
        gets[0]!.end();
        expect(data.stateOf(A)).toEqual({ k: 'unavailable', reason: 'could not be located' });
        expect(data.readState(B)).toMatchObject({ k: 'missing', needs: [A], why: { [A]: 'could not be located' } });
    });

    it('is looked for again when asked to, when its draft changes, and when more is pinned: not otherwise', async () => {
        let now = node([high]);
        const { data, ask, gets, session } = start({ node: () => Promise.resolve(now) });
        const lose = async () => {
            gets.at(-1)!.say({ missing: [A] });
            gets.at(-1)!.end();
            await vi.waitFor(() => expect(data.stateOf(A).k).toBe('unavailable'));
        };
        await ask();
        await lose();
        await ask();
        session.takeIn(draft([]));
        expect(gets).toHaveLength(1);
        data.retry(A);
        expect(data.stateOf(A).k).toBe('fetching');
        await lose();
        session.takeIn(draft([B]));
        await lose();
        now = node([high, other]);
        await ask();
        await lose();
        expect(gets).toHaveLength(4);
    });

    it('is unavailable while no node answers, and looked for once one does', async () => {
        let now: NodeStatus = { api: 'http://x', error: 'gone', packages: [] };
        const { data, ask, gets, session } = start({ node: () => Promise.resolve(now) });
        session.takeIn(draft([A]));
        await ask();
        const state = { k: 'unavailable', reason: 'no IPFS node answers' };
        expect(data.absent()).toEqual([{ cid: A, pinned: undefined, state, neededBy: ['mine'] }]);
        expect(gets[0]!.signal.aborted).toBe(true);
        now = node([]);
        await ask();
        expect(data.stateOf(A)).toEqual({ k: 'fetching' });
        expect(gets).toHaveLength(2);
        // It stopped answering only while this was looked for.
        gets[1]!.say({ missing: [A], why: { [A]: 'no IPFS node answers' } });
        gets[1]!.end();
        expect(data.stateOf(A)).toEqual(state);
        await ask();
        expect(data.stateOf(A)).toEqual({ k: 'fetching' });
    });

    it('is asked for anew however fast more is needed, and every question before is ended', () => {
        const { gets, session } = start({});
        for (const deps of [[A], [A, B], [A, B, C]]) session.takeIn(draft(deps));
        expect(gets).toHaveLength(3);
        gets[2]!.say({});
        expect(gets.map((g) => g.signal.aborted)).toEqual([true, true, false]);
    });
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

it("opens a package by its CID, and says when it can't be had", async () => {
    const { data, listed, gets } = start({});
    const open = (got: Partial<Got>) => {
        const done = data.openCid(` ${C} `);
        gets.at(-1)!.say(got);
        gets.at(-1)!.end();
        return done;
    };
    await expect(open({ missing: [C] })).rejects.toThrow('could not be located');
    await expect(open({ missing: [C], why: { [C]: 'not a Unilog package' } })).rejects.toThrow('not a Unilog package');
    const stopped = data.openCid(C);
    data.cancel(C);
    await expect(stopped).rejects.toThrow('Cancelled');
    expect(gets.at(-1)!.signal.aborted).toBe(true);
    await open({ packages: [other] });
    expect(listed()).toEqual([C]);
});

it('pins and unpins a package, and then knows what is pinned', async () => {
    let now = node([]);
    const { data, state, ask } = start({
        node: () => Promise.resolve(now),
        get: (_cids, say) => Promise.resolve(say({ packages: [other], missing: [] })),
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
