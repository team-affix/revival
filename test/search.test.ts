import { describe, expect, it, vi } from 'vitest';
import type { Files, Host, NodeStatus, Package } from '../src/model/packages';
import { createSearch, type Found } from '../src/session/search';
import { createSession, pkgOf } from '../src/session/session';
import { createState } from '../src/shell/state';
import { createTheoremsData } from '../src/theorems/data';

/** A package, with a letter for its CID. */
const pkg = (cid: string, files: Files, deps: string[] = []): Package => ({ cid, deps, files });
/** Revival with these packages in its node, and these drafts open: each a name, its dependencies and its files. */
function having(packages: Package[], drafts: [string, string[], Files][] = []) {
    const session = createSession({} as Host, vi.fn());
    session.node = { api: 'x', packages } as NodeStatus;
    session.addPackages(packages);
    for (const [name, deps, files] of drafts)
        session.work(session.takeIn({ folder: { name, path: `/${name}`, deps, files }, packages: [] }));
    const state = createState();
    return { session, state, search: createSearch(session), data: createTheoremsData(session, state) };
}
const keys = (f: Found, group: RegExp) => (f.groups.find(([h]) => group.test(h))?.[1] ?? []).map((d) => d.key);
const base = pkg('A', { 'Base.ul': '# On lying.\nrule : \\X. lies X => wrong X;\nlie : lies fib;\n' });
const many = (n: number, deps = ['A']) =>
    Array.from({ length: n }, (_, i) =>
        pkg(`P${i}`, { [`M${i}.ul`]: `import Base;\nm${i} : wrong fib = rule lie;\n` }, deps),
    );

describe('a search', () => {
    it('finds each theorem once, however many trees hold it', () => {
        const { search } = having([base, ...many(5)]);
        const f = search.find('wrong X', false);
        expect(keys(f, /Matches/).sort()).toEqual(['M0.m0', 'M1.m1', 'M2.m2', 'M3.m3', 'M4.m4']);
        expect(keys(f, /Concludes/)).toEqual(['Base.rule']);
        expect(f.all).toHaveLength(7);
        expect(f).toMatchObject({ unread: [], done: true });
        expect(keys(search.find('lies', false), /symbol lies/)).toEqual(['Base.rule', 'Base.lie']);
        expect(keys(search.find('on lying', false), /text/)).toEqual(['Base.rule']);
        expect(keys(search.find('base', false), /Names/)).toEqual(['Base.rule', 'Base.lie']);
    });

    it('finds what is in a package that an open draft can not read, and says what is not searched', () => {
        const A = pkg('A', { 'Ethics.ul': 'one : p;\n' }),
            B = pkg('B', { 'Ethics.ul': 'two : q;\n' });
        const files = { 'Mine.ul': 'import Ethics;\nm : r;\n', 'O.ul': 'o : r;\n' };
        const { search } = having([A, B], [['mine', ['A', 'B'], files]]);
        const f = search.find('one', false);
        expect(keys(f, /Names/)).toEqual(['Ethics.one']);
        expect(keys(search.find('two', false), /Names/)).toEqual(['Ethics.two']);
        expect(f.unread).toMatchObject([{ pkg: 'mine', modules: ['Mine'], missing: [] }]);
        expect(f.unread[0]!.problem.message).toMatch(/ambiguous/);
        // Only what a proof can use, while one is written.
        expect(search.find('two', true).groups).toEqual([]);
    });

    it('says what a package lacks', () => {
        const { search } = having([pkg('A', { 'M.ul': 'import Gone;\na : p;\n', 'N.ul': 'n : p;\n' }, ['Z'])]);
        expect(search.find('p', false).unread).toMatchObject([{ pkg: 'A', modules: ['M'], missing: ['Z'] }]);
        expect(keys(search.find('p', false), /symbol/)).toEqual(['N.n']);
    });

    it('says so of an open draft that is broken while another is worked in', () => {
        const { session, search } = having(
            [],
            [
                ['bad', [], { 'Bad.ul': 'a : (p;\n' }],
                ['good', [], { 'Good.ul': 'b : p;\n' }],
            ],
        );
        expect(session.mine).toBe('good');
        expect(search.find('p', false).unread).toMatchObject([{ pkg: 'bad', modules: ['Bad'] }]);
    });
});

describe('a search in steps', () => {
    /** A clock on which everything takes long. */
    const slowly = () => {
        let t = 0;
        return vi.spyOn(performance, 'now').mockImplementation(() => (t += 40));
    };

    it('gives the window its turn, shows what it has so far, and ends with everything', async () => {
        const { session, search } = having([base, ...many(12)]);
        const clock = slowly();
        const got: Found[] = [];
        let turns = 0;
        const turn = setInterval(() => turns++, 0);
        await new Promise<void>((done) => {
            search.start('wrong X', false, (f) => {
                got.push(f);
                if (f.done) done();
            });
            expect(got.at(-1)?.done).not.toBe(true);
        });
        clearInterval(turn);
        clock.mockRestore();
        expect(turns).toBeGreaterThan(3);
        expect(got.length).toBeGreaterThan(1);
        expect(got.slice(0, -1).every((f) => !f.done)).toBe(true);
        expect(got.at(-1)).toEqual(createSearch(session).find('wrong X', false));
    });

    it('is over at once when all is loaded', async () => {
        const { search } = having([base, ...many(3)]);
        await new Promise<void>((loaded) => search.warm(loaded));
        let got: Found | undefined;
        search.start('m1', false, (f) => (got = f));
        expect(got?.done).toBe(true);
    });

    it('stops when another starts, or when it is told to', async () => {
        const { search } = having([base, ...many(12)]);
        const clock = slowly();
        const said: string[] = [];
        search.start('a', false, (f) => said.push(`a ${f.done}`));
        const before = said.length;
        const stop = search.start('b', false, (f) => said.push(`b ${f.done}`));
        stop();
        const after = said.length;
        await new Promise((r) => setTimeout(r, 60));
        clock.mockRestore();
        expect(said).toHaveLength(after);
        expect(said.slice(before).some((s) => s.startsWith('a'))).toBe(false);
        expect(said.some((s) => s.endsWith('true'))).toBe(false);
    });
});

describe('what uses a theorem', () => {
    it('is found in every package that is loaded, each once', async () => {
        const sameName = pkg('Q', { 'Base.ul': 'lie : other;\n', 'U.ul': 'import Base;\nu = lie;\n' });
        const { data, search, session } = having(
            [base, ...many(2), sameName],
            [['mine', ['A'], { 'Mine.ul': 'import Base;\nmy = lie;\n' }]],
        );
        const used = () => data.usedByAll('A', 'Base.lie');
        const names = () => used().theorems.map((d) => `${pkgOf(d)} ${d.key}`);
        expect(names()).toEqual(['mine Mine.my']);
        expect(used().whole).toBe(false);
        await new Promise<void>((loaded) => search.warm(loaded));
        expect(names().sort()).toEqual(['P0 M0.m0', 'P1 M1.m1', 'mine Mine.my']);
        expect(used().whole).toBe(true);
        expect(session.loaded.usedBy.get('Base.lie')).toEqual(['Mine.my']);
    });
});

describe('the scope', () => {
    it('can be one module of a package that is looked at', () => {
        const { data, state } = having([pkg('A', { 'M.ul': 'a : p;\n', 'M/N.ul': 'b : p;\n', 'Mo.ul': 'c : p;\n' })]);
        const shown = () =>
            data
                .currentLoad()
                .decls.filter(data.inScope)
                .map((d) => d.key);
        state.scope = { kind: 'browse', name: 'A' };
        expect(shown().sort()).toEqual(['M.N.b', 'M.a', 'Mo.c']);
        state.scope = { kind: 'browse', name: 'A', module: 'M' };
        // With those under it, as in an open draft.
        expect(shown().sort()).toEqual(['M.N.b', 'M.a']);
    });
});
