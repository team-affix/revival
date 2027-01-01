import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readFolder } from '../host/disk';
import { holding, library } from './load';

describe('reading package folders from disk', () => {
    it('opens a folder with what its dpm.json depends on, and knows where it is', () => {
        expect(library.folders.map((f) => f.name)).toEqual(['my-beliefs', 'kant-vs-mill']);
        const mine = library.folders.find((f) => f.name === 'my-beliefs')!;
        expect(mine.path).toBe(path.resolve('test/fixtures/drafts/my-beliefs'));
        expect(Object.keys(mine.files).sort()).toEqual(['Beliefs.ul', 'Trolley.ul']);
        const deps = JSON.parse(fs.readFileSync('test/fixtures/drafts/my-beliefs/dpm.json', 'utf8')) as {
            deps: string[];
        };
        expect(mine.deps).toEqual(deps.deps);
        expect(mine.roots).toEqual(['.', 'deps/*']); // from its unilog.json
        expect([...mine.deps].sort()).toEqual(
            ['Ethics.Kant', 'Ethics.MurdererAtTheDoor', 'Logic.Prelude'].map(holding).sort(),
        );
    });

    it('has a package for every CID any of them depends on', () => {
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

    it('never reads deps/: not when it is missing, and not when what is in it was altered', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-'));
        const kant = holding('Ethics.Kant');
        fs.writeFileSync(path.join(dir, 'dpm.json'), JSON.stringify({ deps: [kant] }));
        const without = readFolder(dir);
        expect(without.folder).toMatchObject({ deps: [kant], files: {} });
        fs.mkdirSync(path.join(dir, 'deps', kant), { recursive: true });
        fs.writeFileSync(path.join(dir, 'deps', kant, 'dpm.json'), 'altered');
        fs.writeFileSync(path.join(dir, 'deps', kant, 'Altered.ul'), 'x : altered;\n');
        expect(readFolder(dir)).toEqual(without);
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
        const { folder } = readFolder(at);
        expect([folder.name, Object.keys(folder.files), folder.deps]).toEqual(['beliefs', ['Ana/Beliefs.ul'], []]);
        fs.rmSync(dir, { recursive: true });
    });
});
