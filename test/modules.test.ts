import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, summary } from '@team-affix/unilog/dist/commands.js';
import { describe, expect, it } from 'vitest';
import {
    type Held,
    importers,
    importsOf,
    moduleName,
    modulesIn,
    resolveImport,
    rootsWarning,
} from '../src/model/modules';
import type { Files } from '../src/model/packages';
import { moduleOfPath } from '../src/model/source';
import { load } from '../src/unilog';
import { library } from './load';

const held = (id: string, files: Files, deps: string[] = []): Held => ({ id, deps, files });
/** A tree's modules, with what Unilog says of it, loaded as Revival loads it. */
function read(tree: Held[], all?: Held[]) {
    const files = Object.fromEntries(
        tree.flatMap((p) => Object.entries(p.files).map(([f, t]) => [`/p/${p.id}/${f}`, t])),
    );
    return modulesIn(
        tree,
        load(
            files,
            tree.map((p) => `/p/${p.id}`),
        ).problems,
        all,
    );
}
/** What the unilog command says of a tree on disk: whether each module (or only `only`) checks, and what it imports. */
function command<T>(tree: Held[], only: string[], ask: (dir: string) => T, roots = ['.', 'deps/*']): T {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-modules-'));
    try {
        tree.forEach((p, i) => {
            for (const [f, t] of Object.entries(p.files)) {
                const at = path.join(dir, i ? `deps/${p.id}` : '', f);
                fs.mkdirSync(path.dirname(at), { recursive: true });
                fs.writeFileSync(at, t);
            }
        });
        fs.writeFileSync(path.join(dir, 'unilog.json'), JSON.stringify({ roots, check: only }));
        return ask(dir);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

describe('module names and imports, as Unilog reads them', () => {
    it("names a file's module, or says why it can't be one", () => {
        expect(moduleName('Ethics/Kant.ul')).toEqual({ name: 'Ethics.Kant' });
        expect(moduleName("C'.ul")).toEqual({ name: "C'" });
        expect(moduleName('my-notes.ul')).toEqual({
            error: "'my-notes.ul' cannot be a module: 'my-notes' is not a valid module name part",
        });
        expect(moduleName('A.B.ul')).toHaveProperty('error');
    });

    it('finds every import, however it is written', () => {
        expect(importsOf("import A; import B.C;\nimport C';\nx : a;\n")).toEqual(['A', 'B.C', "C'"]);
        expect(importsOf('import # why\n A;\nimport B # why\n;\nimport A;\n# import No;\nx : a;\n')).toEqual([
            'A',
            'B',
        ]);
        // It doesn't parse, so Unilog gives none: it still shows what it was meant to import.
        expect(importsOf("import A; import B';\n# import No;\nx : ;\n")).toEqual(['A', "B'"]);
    });
});

describe('where an import comes from', () => {
    const tree = [
        held('mine', {}, ['a', 'b']),
        held('a', { 'Core.ul': '' }),
        held('b', { 'Core.ul': '', 'E/K.ul': '' }),
    ];
    const all = [...tree, held('c', { 'Far.ul': '' })];
    it.each([
        ['E.K', { k: 'found', name: 'E.K', id: 'b::E.K', pkg: 'b' }],
        ['Core', { k: 'ambiguous', name: 'Core', pkgs: ['a', 'b'] }],
        ['Far', { k: 'elsewhere', name: 'Far', pkgs: ['c'] }],
        ['No', { k: 'missing', name: 'No' }],
    ])('%s', (name, want) => expect(resolveImport(name, tree, all)).toEqual(want));
});

describe('why a module could not be read', () => {
    const ax = 'x : a;\n';
    const status = (tree: Held[], id: string) => read(tree).get(id)!.status;

    it('says what is wrong in the file itself, and which module it stops', () => {
        const tree = [
            held('mine', { 'A.ul': 'x : ;\n', 'B.ul': `import A;\n${ax}`, 'C.ul': 'import B;\n', 'D.ul': ax }),
        ];
        const broken = { k: 'broken', line: 1, message: expect.stringContaining('Syntax error') as string };
        expect(status(tree, 'mine::A')).toEqual(broken);
        for (const m of ['B', 'C'])
            expect(status(tree, `mine::${m}`)).toEqual({ k: 'blocked', by: 'mine::A', why: broken });
        expect(status(tree, 'mine::D')).toEqual({ k: 'ok' });
    });

    it('says what is missing, and what the tree depends on that may hold it', () => {
        const tree = [
            held('mine', { 'A.ul': `import Far;\n${ax}`, 'B.ul': 'import A;\n' }, ['cid1', 'dep']),
            held('dep', {}),
        ];
        const lacks = { k: 'lacks', name: 'Far', cids: ['cid1'] };
        expect(status(tree, 'mine::A')).toEqual(lacks);
        expect(status(tree, 'mine::B')).toEqual({ k: 'blocked', by: 'mine::A', why: lacks });
    });

    it('says when two packages hold it, or its file has no module name, or its imports go in a circle', () => {
        const two = [
            held('mine', { 'A.ul': 'import Core;\n' }),
            held('a', { 'Core.ul': ax }),
            held('b', { 'Core.ul': ax }),
        ];
        for (const id of ['mine::A', 'a::Core', 'b::Core'])
            expect(status(two, id)).toEqual({ k: 'ambiguous', name: 'Core', pkgs: ['a', 'b'] });
        expect(status([held('mine', { 'my-notes.ul': ax })], 'mine::my-notes.ul').k).toBe('misnamed');
        const circle = [held('mine', { 'A.ul': 'import B;\n', 'B.ul': 'import A;\n', 'C.ul': ax })];
        expect([...read(circle).values()].map((m) => m.status.k)).toEqual(['blocked', 'broken', 'ok']);
    });

    it('knows what imports a module', () => {
        const tree = [held('mine', { 'A.ul': 'import E;\nimport No;\n', 'B.ul': ax }), held('e', { 'E.ul': ax })];
        const mods = read(tree);
        expect(importers('e::E', mods).map((m) => m.id)).toEqual(['mine::A']);
        expect(importers('mine::A', mods)).toEqual([]);
    });
});

describe('the unilog command, on the same folder', () => {
    it('agrees on what every module in the fixtures imports', () => {
        const find = (id: string) => library.packages.find((p) => p.cid === id)!;
        for (const f of library.folders) {
            const ids = [...f.deps];
            for (const id of ids) for (const d of find(id).deps) if (!ids.includes(d)) ids.push(d); // grows as it goes
            const tree = [held(f.name, f.files, f.deps), ...ids.map((id) => held(id, find(id).files, find(id).deps))];
            const mods = [...read(tree).values()];
            expect(mods.filter((m) => m.status.k !== 'ok')).toEqual([]);
            const said = command(tree, ['.'], (dir) => summary(dir, true));
            const { modules } = JSON.parse(said.out[0]!) as { modules: { name: string; imports: string[] }[] };
            expect(modules.length).toBeGreaterThan(5);
            const ours = new Map(mods.map((m) => [m.name, m.imports.map((i) => i.name).sort()]));
            for (const m of modules) expect(ours.get(m.name), m.name).toEqual([...m.imports].sort());
        }
    });

    it.each([
        { roots: ['.', 'deps/*'], agree: true },
        { roots: ['./', 'deps/*'], agree: true },
        { roots: ['src', 'deps/*'], agree: false },
        { roots: ['.', 'src'], agree: false },
        { roots: ['.', './lib/*'], agree: false },
        { roots: ['.', '*'], agree: false },
        { roots: ['deps/*'], agree: false },
    ])('is warned about when unilog.json looks elsewhere: roots $roots', ({ roots, agree }) => {
        const files = Object.fromEntries(['Top.ul', 'lib/x/Mine.ul', 'src/Mine.ul'].map((f) => [f, 'x : a;\n']));
        const said = rootsWarning(files, roots);
        // What the command itself calls each of them, or that it doesn't find it.
        const differ = Object.keys(files).flatMap((f) => {
            const got = command([held('mine', files)], [f], (dir) => summary(dir, true), roots);
            const there = got.ok ? (JSON.parse(got.out[0]!) as { modules: { name: string }[] }).modules[0]!.name : '';
            const here = moduleOfPath(f);
            return there === here ? [] : [there ? `calls ${here} ${there}` : `doesn't find ${here}`];
        });
        expect(differ.length === 0).toBe(agree);
        if (agree) expect(said).toBeUndefined();
        else expect(said).toContain(differ[0]);
    });

    it('agrees on which modules check, in many small trees made at random', () => {
        let seed = 7; // the same trees every time
        const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
        const names = ['A', 'B', 'C', 'D', 'E/F'];
        const seen = new Set<string>();
        for (let round = 0; round < 60; round++) {
            const tree = ['mine', 'dep1', 'dep2'].map((id) =>
                held(id, {}, id === 'mine' ? ['dep1', 'dep2', 'gone'] : []),
            );
            for (const name of names)
                for (const p of pick(9) ? [tree[pick(3)]!] : [tree[1]!, tree[2]!]) {
                    const imports = names.filter((n) => n !== name && !pick(5)).concat(pick(12) ? [] : ['Gone']);
                    const lines = imports.map((n) => `import ${n.replace('/', '.')};\n`).join('');
                    p.files[`${name}.ul`] = lines + (pick(8) ? 'x : a;\n' : pick(2) ? 'x : ;\n' : 'y = nothing;\n');
                }
            const mods = read(tree);
            for (const m of mods.values()) {
                seen.add(m.status.k);
                const at = m.pkg === 'mine' ? m.file : `deps/${m.pkg}/${m.file}`;
                const said = command(tree, [at], (dir) => check(dir));
                const why = `${JSON.stringify(tree)}\n${m.id} ${JSON.stringify(m.status)}\n${said.err.join('\n')}`;
                expect(m.status.k === 'ok', why).toBe(said.ok);
            }
        }
        expect([...seen].sort()).toEqual(['ambiguous', 'blocked', 'broken', 'lacks', 'ok']);
    });
});
