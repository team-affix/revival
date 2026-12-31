// What the Modules page is told: the session and the packages as the app makes them, with a host in memory.
import { describe, expect, it, vi } from 'vitest';
import { type Files, type Got, type Host, type Package, shortCid, WriteConflict } from '../src/model/packages';
import { createModulesData } from '../src/modules/data';
import { createPackagesData } from '../src/packages/data';
import { createSession } from '../src/session/session';
import type { Nav } from '../src/shell/page';
import type { UiState } from '../src/shell/state';

const cid = (c: string) => `bafybei${c.repeat(52)}`;
const CORE = cid('a');
const KANT = cid('b');
const core: Package = { cid: CORE, deps: [], files: { 'Core.ul': 'x : a;\ny = x;\n' } };
const kant: Package = { cid: KANT, deps: [CORE], files: { 'Kant.ul': 'import Core;\nk = Core.x;\n' } };

/** The app, with a draft open (`files`: what is on disk) and these packages in the node. */
async function app(files: Files | undefined, deps: string[] = [], packages: Package[] = [], got?: () => Promise<Got>) {
    const disk = { ...files };
    const calls = {
        open: () =>
            Promise.resolve({ folder: { name: 'mine', path: '/mine', deps, files: { ...disk } }, packages: [] }),
        get: vi.fn(got ?? (() => Promise.resolve({ packages: [], missing: [CORE] }))),
        write: vi.fn((_folder: string, file: string, _text: null, was?: string | null) => {
            const now = disk[file] ?? null;
            if (was !== now) return Promise.reject(new WriteConflict(file, now));
            Reflect.deleteProperty(disk, file);
            return Promise.resolve();
        }),
    };
    const host = calls as unknown as Host;
    const session = createSession(host, () => undefined);
    session.addPackages(packages);
    const redraw = vi.fn();
    const state = { view: 'modules' } as UiState;
    const mods = createModulesData(session, createPackagesData(host, session, state, { redraw } as unknown as Nav));
    if (files) session.work(session.takeIn(await calls.open()));
    return { host, calls, session, disk, redraw, mods };
}

describe('what the Modules page is told', () => {
    it('gives each module what it holds and imports, and never a count of one that could not be read', async () => {
        const files = {
            'Mine.ul': 'import Kant;\n# Why.\nm = Kant.k;\n',
            'Bad.ul': 'x : ;\n',
            'Uses.ul': 'import Bad;\n',
        };
        const { mods } = await app(files, [KANT], [core, kant]);
        const all = mods.modules();
        const ids = ['mine::Bad', 'mine::Mine', 'mine::Uses', `${CORE}::Core`, `${KANT}::Kant`];
        expect([...all.keys()].sort()).toEqual(ids.sort());
        expect(all.get(`${CORE}::Core`)!.reading).toEqual({ k: 'read', axioms: 1, inferences: 1 });
        expect(all.get('mine::Bad')!.reading).toMatchObject({ k: 'broken', line: 1 });
        expect(all.get('mine::Uses')!.reading).toMatchObject({ k: 'blocked', by: { id: 'mine::Bad', name: 'Bad' } });
        expect([...mods.near(`${KANT}::Kant`, all)].sort()).toEqual([`${CORE}::Core`, 'mine::Mine'].sort());
        expect(mods.view('mine::Mine')).toMatchObject({
            file: 'Mine.ul',
            about: undefined, // the comment is its theorem's
            imports: [{ k: 'found', module: { id: `${KANT}::Kant`, pkg: { title: shortCid(KANT) } } }],
            importedBy: [],
            theorems: [{ key: 'Mine.m', name: 'm', axiom: false }],
            draft: {},
        });
        expect(mods.view(`${KANT}::Kant`)!.draft).toBeUndefined();
        expect(mods.view('mine::No')).toBeUndefined();
    });

    it("tells the comment about a module from its first theorem's description", async () => {
        const { mods } = await app({
            'A.ul': '# What it is for.\n\nimport B;\n# Why x.\nx : a;\n',
            'B.ul': '# About B.\n',
            'C.ul': '# About C.\n\n# Why x.\nx : a;\n',
        });
        expect(['A', 'B', 'C'].map((m) => mods.view(`mine::${m}`)!.about)).toEqual([
            'What it is for.',
            'About B.',
            'About C.',
        ]);
    });

    it('says what is on disk now, when the draft stops checking', async () => {
        const { mods, disk, session } = await app({ 'A.ul': 'x : a;\n' });
        expect(mods.modules().get('mine::A')!.reading.k).toBe('read');
        Object.assign(disk, { 'A.ul': 'x : ;\n', 'New.ul': 'n : a;\n' });
        await session.reread('/mine');
        const all = mods.modules();
        expect(all.get('mine::A')!.reading.k).toBe('broken');
        expect(all.get('mine::New')!.reading).toEqual({ k: 'read', axioms: 1, inferences: 0 });
    });

    it('gets what a package lacks when one of its modules is looked at, and says how that goes', async () => {
        let arrive!: (g: Got) => void;
        const { mods, calls, redraw } = await app(undefined, [], [kant], () => new Promise((done) => (arrive = done)));
        const id = `${KANT}::Kant`;
        const needs = [shortCid(CORE)];
        expect(mods.view(id)!.reading).toEqual({ k: 'needs', needs });
        expect(calls.get).not.toHaveBeenCalled(); // not looked at yet
        mods.look(id);
        mods.look(id);
        expect(mods.view(id)!.reading).toEqual({ k: 'getting', needs });
        arrive({ packages: [core, kant], missing: [] });
        await vi.waitFor(() => expect(redraw).toHaveBeenCalled());
        expect(calls.get).toHaveBeenCalledTimes(1);
        expect(mods.view(id)!.reading).toEqual({ k: 'read', axioms: 0, inferences: 1 });
    });

    it('says when what it lacks could not be found', async () => {
        const { mods, redraw } = await app(undefined, [], [kant]);
        mods.look(`${KANT}::Kant`);
        await vi.waitFor(() => expect(redraw).toHaveBeenCalled());
        const reading = { k: 'needs', needs: [shortCid(CORE)], why: 'not-found' };
        expect(mods.view(`${KANT}::Kant`)!.reading).toEqual(reading);
    });
});

describe('deleting a module', () => {
    const files = { 'A.ul': 'x : a;\n', 'B.ul': 'import A;\n' };

    it('deletes it from the folder, unless another module imports it', async () => {
        const { mods, host, disk } = await app(files);
        expect(await mods.remove('mine::A', host)).toBe('B imports it.');
        expect(disk).toEqual(files);
        expect(await mods.remove('mine::B', host)).toBeUndefined();
        expect(await mods.remove('mine::A', host)).toBeUndefined();
        expect(disk).toEqual({});
        expect(mods.modules().size).toBe(0);
    });

    it('leaves a file that was changed meanwhile, and shows what it holds now', async () => {
        const { mods, host, disk } = await app({ 'A.ul': 'x : a;\n' });
        disk['A.ul'] = 'x : a;\nwritten_elsewhere : b;\n';
        expect(await mods.remove('mine::A', host)).toMatch(/changed outside Revival/);
        expect(disk['A.ul']).toContain('written_elsewhere');
        expect(mods.modules().get('mine::A')!.reading).toEqual({ k: 'read', axioms: 2, inferences: 0 });
    });

    it("leaves a published package's modules alone", async () => {
        const { mods, host, calls } = await app(files, [], [core]);
        expect(await mods.remove(`${CORE}::Core`, host)).toMatch(/Only a draft/);
        expect(calls.write).not.toHaveBeenCalled();
    });
});
