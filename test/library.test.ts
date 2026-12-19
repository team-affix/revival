import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readLibrary, readOpened } from '../host/disk';
import { namespaceOf } from '../src/model/packages';
import { holding, library } from './load';

describe('reading package folders from disk', () => {
    it('opens each folder revival.json lists, in order, with what its dpm.json depends on', () => {
        expect(library.folders.map((f) => f.name)).toEqual(['my-beliefs', 'kant-vs-mill']);
        const mine = library.folders.find((f) => f.name === 'my-beliefs')!;
        expect(mine.namespace).toBe('Heron7f3a');
        expect(Object.keys(mine.files)).toEqual(['Heron7f3a/Beliefs.ul']);
        const deps = JSON.parse(fs.readFileSync('samples/sets/my-beliefs/dpm.json', 'utf8')) as { deps: string[] };
        expect(mine.deps).toEqual(deps.deps);
        expect([...mine.deps].sort()).toEqual(
            ['Ethics.Kant', 'Ethics.MurdererAtTheDoor', 'Logic.Prelude'].map(holding).sort(),
        );
    });

    it('finds every package installed in deps/, and every pinned one, each once, by CID', () => {
        expect(library.packages).toHaveLength(7);
        for (const p of library.packages) expect(p.cid).toMatch(/^bafy[a-z2-7]+$/);
        // Every package any of them depends on is there.
        const cids = new Set(library.packages.map((p) => p.cid));
        for (const p of [...library.folders, ...library.packages]) for (const d of p.deps) expect(cids).toContain(d);
        // A package's files are its own modules only: what it depends on is in its own package.
        const kant = library.packages.find((p) => p.cid === holding('Ethics.Kant'))!;
        expect(Object.keys(kant.files)).toEqual(['Ethics/Kant.ul']);
        expect(kant.deps).toEqual([holding('Ethics.Core')]);
    });

    it('fails, as DPM does, on a folder whose dependencies are not installed', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-'));
        fs.writeFileSync(path.join(dir, 'dpm.json'), JSON.stringify({ deps: [holding('Ethics.Kant')] }));
        expect(() => readLibrary({ open: [dir], pinned: path.join(dir, 'pinned') })).toThrow(/dpm install/);
        fs.rmSync(dir, { recursive: true });
    });

    it('opens only the folders a revival.json lists, with no pinned packages unless it says where', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-'));
        fs.mkdirSync(path.join(dir, 'beliefs', 'Ana'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'beliefs', 'dpm.json'), '{ "deps": [] }\n');
        fs.writeFileSync(path.join(dir, 'beliefs', 'Ana', 'Beliefs.ul'), 'honesty_matters : \\X. lies X => wrong X;\n');
        fs.writeFileSync(path.join(dir, 'revival.json'), JSON.stringify({ open: ['beliefs'] }));
        const opened = readOpened(path.join(dir, 'revival.json'));
        expect(opened).toEqual({ open: [path.join(dir, 'beliefs')] });
        const lib = readLibrary(opened);
        expect(lib.folders.map((f) => [f.name, f.namespace, Object.keys(f.files)])).toEqual([
            ['beliefs', 'Ana', ['Ana/Beliefs.ul']],
        ]);
        expect(lib.packages).toEqual([]);
        fs.writeFileSync(path.join(dir, 'revival.json'), JSON.stringify({ open: [] }));
        expect(() => readOpened(path.join(dir, 'revival.json'))).toThrow(/must say what to open/);
        fs.rmSync(dir, { recursive: true });
    });

    it('names a folder with no modules yet from its folder name', () => {
        expect(namespaceOf('my-beliefs', {})).toBe('MyBeliefs');
        expect(namespaceOf('2026 notes', {})).toBe('Beliefs2026Notes');
        expect(namespaceOf('x', { 'Ana/Beliefs.ul': '' })).toBe('Ana');
    });
});
