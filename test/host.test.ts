import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { copySamples, listFolders, makeFolder, readFolder, writeModule } from '../host/disk';

const made: string[] = [];
const tmp = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-test-'));
    made.push(dir);
    return dir;
};
afterEach(() => {
    for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('writing to an open folder', () => {
    it("writes and deletes a package's own module files, making folders as needed", () => {
        const dir = tmp();
        writeModule(dir, 'Ethics/Stances.ul', 'x : a;\n');
        expect(fs.readFileSync(path.join(dir, 'Ethics', 'Stances.ul'), 'utf8')).toBe('x : a;\n');
        writeModule(dir, 'Ethics/Stances.ul', null);
        expect(fs.existsSync(path.join(dir, 'Ethics', 'Stances.ul'))).toBe(false);
    });

    it("keeps unilog.json's check list in step: a new module is added, unless a listed folder holds it", () => {
        const dir = tmp();
        const config = () => JSON.parse(fs.readFileSync(path.join(dir, 'unilog.json'), 'utf8')) as unknown;
        fs.writeFileSync(path.join(dir, 'unilog.json'), JSON.stringify({ roots: ['.', 'deps/*'], check: ['Ethics/'] }));
        writeModule(dir, 'Stances.ul', 'x : a;\n');
        writeModule(dir, 'Ethics/Kant.ul', 'k : a;\n');
        expect(config()).toEqual({ roots: ['.', 'deps/*'], check: ['Ethics/', 'Stances.ul'] });
        writeModule(dir, 'Stances.ul', 'x : b;\n'); // already there: nothing changes
        writeModule(dir, 'Stances.ul', null);
        writeModule(dir, 'Ethics/Kant.ul', null);
        expect(config()).toEqual({ roots: ['.', 'deps/*'], check: ['Ethics/'] });
    });

    it('writes nothing but .ul files of the package itself: not outside it, in deps/ or in hidden folders', () => {
        const dir = tmp();
        for (const file of ['../out.ul', '/etc/x.ul', 'deps/bafy/X.ul', '.git/x.ul', 'a//b.ul', 'dpm.json', 'A/./b.ul'])
            expect(() => writeModule(dir, file, 'x'), file).toThrow(/writes only/);
        expect(fs.readdirSync(dir)).toEqual([]);
    });
});

describe('the samples', () => {
    it("open as a fresh copy each time, so that editing them never changes Revival's own", () => {
        const [a] = copySamples(['samples/sets/my-beliefs']);
        const [b] = copySamples(['samples/sets/my-beliefs']);
        made.push(path.dirname(a!), path.dirname(b!));
        expect(a).not.toBe(b);
        expect(readFolder(a!).folder.files).toEqual(readFolder('samples/sets/my-beliefs').folder.files);
        writeModule(a!, 'New.ul', 'n : a;\n');
        expect(fs.existsSync('samples/sets/my-beliefs/New.ul')).toBe(false);
    });
});

describe('the folder picker', () => {
    it('lists the folders in a folder, marking package folders, without hidden folders or deps/', () => {
        const dir = tmp();
        for (const d of ['b', 'A', '.hidden', 'pkg/deps', 'pkg/Ethics', 'a10', 'a9'])
            fs.mkdirSync(path.join(dir, d), { recursive: true });
        fs.writeFileSync(path.join(dir, 'pkg', 'dpm.json'), '{"deps":[]}');
        fs.writeFileSync(path.join(dir, 'file.txt'), '');
        const l = listFolders(dir);
        expect(l.folders.map((f) => f.name)).toEqual(['A', 'a9', 'a10', 'b', 'pkg']);
        expect(l.folders.find((f) => f.name === 'pkg')!.package).toBe(true);
        expect(l.package).toBe(false);
        expect(l.crumbs.at(-1)!.path).toBe(dir);
        expect(path.join(...l.crumbs.map((c) => c.name))).toBe(dir);
        const p = listFolders(path.join(dir, 'pkg'));
        expect(p.package).toBe(true);
        expect(p.folders.map((f) => f.name)).toEqual(['Ethics']);
        expect(listFolders().path).toBe(os.homedir());
        expect(() => listFolders(path.join(dir, 'file.txt'))).toThrow(/no folder/);
    });

    it('makes a new folder, by a name that is only a name', () => {
        const dir = tmp();
        expect(makeFolder(dir, ' drafts ')).toBe(path.join(dir, 'drafts'));
        expect(fs.statSync(path.join(dir, 'drafts')).isDirectory()).toBe(true);
        expect(() => makeFolder(dir, 'drafts')).toThrow(/already/);
        for (const name of ['', '..', '.git', 'a/b', '../x']) expect(() => makeFolder(dir, name), name).toThrow();
        expect(fs.readdirSync(dir)).toEqual(['drafts']);
    });
});
