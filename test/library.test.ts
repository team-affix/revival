import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readFolder, readPinned } from '../host/disk';
import { namespaceOf } from '../src/model/packages';
import { holding, library } from './load';

describe('reading package folders from disk', () => {
    it('opens a folder with what its dpm.json depends on, and knows where it is', () => {
        expect(library.folders.map((f) => f.name)).toEqual(['my-beliefs', 'kant-vs-mill']);
        const mine = library.folders.find((f) => f.name === 'my-beliefs')!;
        expect(mine.namespace).toBe('Heron7f3a');
        expect(mine.path).toBe(path.resolve('samples/sets/my-beliefs'));
        expect(Object.keys(mine.files).sort()).toEqual(['Heron7f3a/Beliefs.ul', 'Heron7f3a/Trolley.ul']);
        const deps = JSON.parse(fs.readFileSync('samples/sets/my-beliefs/dpm.json', 'utf8')) as { deps: string[] };
        expect(mine.deps).toEqual(deps.deps);
        expect([...mine.deps].sort()).toEqual(
            ['Ethics.Kant', 'Ethics.MurdererAtTheDoor', 'Logic.Prelude'].map(holding).sort(),
        );
    });

    it('finds every package installed in deps/, and every pinned one, each once, by CID', () => {
        expect(library.packages).toHaveLength(6);
        for (const p of library.packages) expect(p.cid).toMatch(/^bafy[a-z2-7]+$/);
        // Every package any of them depends on is there.
        const cids = new Set(library.packages.map((p) => p.cid));
        for (const p of [...library.folders, ...library.packages]) for (const d of p.deps) expect(cids).toContain(d);
        // A package's files are its own modules only: what it depends on is in its own package.
        const kant = library.packages.find((p) => p.cid === holding('Ethics.Kant'))!;
        expect(Object.keys(kant.files)).toEqual(['Ethics/Kant.ul']);
        expect(kant.deps).toEqual([holding('Ethics.Core')]);
        // A package can hold several modules: these two are in one package, so they have one CID.
        expect(holding('Ethics.Trolley')).toBe(holding('Ethics.MurdererAtTheDoor'));
        const cases = library.packages.find((p) => p.cid === holding('Ethics.Trolley'))!;
        expect(Object.keys(cases.files).sort()).toEqual(['Ethics/MurdererAtTheDoor.ul', 'Ethics/Trolley.ul']);
    });

    it('fails, as DPM does, on a folder whose dependencies are not installed', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-'));
        fs.writeFileSync(path.join(dir, 'dpm.json'), JSON.stringify({ deps: [holding('Ethics.Kant')] }));
        expect(() => readFolder(dir)).toThrow(/dpm install/);
        fs.rmSync(dir, { recursive: true });
    });

    it('says so when there is no folder at the path', () => {
        expect(() => readFolder(path.join(os.tmpdir(), 'revival-nothing-here'))).toThrow(/There is no folder at/);
    });

    it('opens a new package folder, which holds its own modules and nothing else', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-'));
        const at = path.join(dir, 'beliefs');
        fs.mkdirSync(path.join(at, 'Ana'), { recursive: true });
        fs.writeFileSync(path.join(at, 'dpm.json'), '{ "deps": [] }\n');
        fs.writeFileSync(path.join(at, 'Ana', 'Beliefs.ul'), 'honesty_matters : \\X. lies X => wrong X;\n');
        const { folder, packages } = readFolder(at);
        expect([folder.name, folder.namespace, Object.keys(folder.files), folder.deps]).toEqual([
            'beliefs',
            'Ana',
            ['Ana/Beliefs.ul'],
            [],
        ]);
        expect(packages).toEqual([]);
        fs.rmSync(dir, { recursive: true });
    });

    it('reads pinned packages by their CIDs, and nothing else in that folder', () => {
        const pinned = readPinned('samples/pinned');
        expect(pinned.map((p) => p.cid).sort()).toEqual(['Ethics.Mill', 'Arithmetic.Peano'].map(holding).sort());
    });

    it('names a folder with no modules yet from its folder name', () => {
        expect(namespaceOf('my-beliefs', {})).toBe('MyBeliefs');
        expect(namespaceOf('2026 notes', {})).toBe('Beliefs2026Notes');
        expect(namespaceOf('x', { 'Ana/Beliefs.ul': '' })).toBe('Ana');
    });
});
