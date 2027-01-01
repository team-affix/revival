import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copySamples, listDrafts, listFolders, makeFolder, readFolder, writeModule } from '../host/disk';
import { WriteConflict } from '../src/model/packages';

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

    /** What a write that must fail with a conflict says the file holds. */
    const conflict = (write: () => void): string | null => {
        try {
            write();
        } catch (e) {
            if (e instanceof WriteConflict) return e.now;
            throw e;
        }
        throw new Error('It was written.');
    };
    it('writes over only what it was told to expect, and says what is there instead', () => {
        const dir = tmp();
        const at = path.join(dir, 'A.ul');
        writeModule(dir, 'A.ul', 'x : a;\n', null); // not there yet
        writeModule(dir, 'A.ul', 'x : b;\n', 'x : a;\n');
        fs.appendFileSync(at, 'written_elsewhere : c;\n');
        const now = 'x : b;\nwritten_elsewhere : c;\n';
        expect(conflict(() => writeModule(dir, 'A.ul', 'x : d;\n', 'x : b;\n'))).toBe(now);
        expect(conflict(() => writeModule(dir, 'A.ul', '', null))).toBe(now);
        expect(conflict(() => writeModule(dir, 'A.ul', null, 'x : b;\n'))).toBe(now);
        expect(fs.readFileSync(at, 'utf8')).toBe(now);
        writeModule(dir, 'A.ul', null, now);
        expect(conflict(() => writeModule(dir, 'New/A.ul', 'x : d;\n', now))).toBe(null);
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it('leaves a file it would damage: text that is not UTF-8, or a link', () => {
        const dir = tmp();
        const latin = Buffer.from('# caf\xe9\nx : a;\n', 'latin1');
        fs.writeFileSync(path.join(dir, 'Latin.ul'), latin);
        fs.writeFileSync(path.join(dir, 'real'), 'x : a;\n');
        fs.symlinkSync('real', path.join(dir, 'Link.ul'));
        for (const text of ['x : b;\n', null]) {
            expect(() => writeModule(dir, 'Latin.ul', text)).toThrow(/isn't UTF-8/);
            expect(() => writeModule(dir, 'Link.ul', text)).toThrow(/isn't a plain file/);
        }
        expect(fs.readFileSync(path.join(dir, 'Latin.ul')).equals(latin)).toBe(true);
        expect(fs.readFileSync(path.join(dir, 'real'), 'utf8')).toBe('x : a;\n');
    });

    it('replaces a file whole, keeping its permissions, and leaves nothing behind when it fails', () => {
        const dir = tmp();
        const at = path.join(dir, 'A.ul');
        fs.writeFileSync(at, 'x : a;\n');
        fs.chmodSync(at, 0o600);
        const open = fs.openSync(at, 'r'); // someone reading it while it is replaced
        writeModule(dir, 'A.ul', 'x : b;\n');
        expect(fs.readFileSync(open, 'utf8')).toBe('x : a;\n'); // reads what it held, whole
        fs.closeSync(open);
        expect(fs.statSync(at).mode & 0o777).toBe(0o600);
        vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
            throw new Error('disk trouble');
        });
        expect(() => writeModule(dir, 'A.ul', 'x : c;\n')).toThrow('disk trouble');
        expect([fs.readdirSync(dir), fs.readFileSync(at, 'utf8')]).toEqual([['A.ul'], 'x : b;\n']);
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

describe('the drafts folder', () => {
    it('lists the drafts in it by reading alone, broken ones too, and nothing else', () => {
        const dir = tmp();
        const put = (file: string, text: string) => {
            fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
            fs.writeFileSync(path.join(dir, file), text);
        };
        const cid = 'bafybeicrykc6zhov5yohr5hdyvb2jsiip46gk3xeuilluqf6ek3pwbxwiy';
        put('good/dpm.json', JSON.stringify({ deps: [cid] })); // not installed: it is listed all the same
        put('good/Stances.ul', 'x : ;'); // it doesn't check either
        put('good/Ethics/Kant.ul', '');
        put(`good/deps/${cid}/Other.ul`, '');
        put('good/.git/Hidden.ul', '');
        put('broken/dpm.json', '{ oops');
        put('broken/Beliefs.ul', '');
        put('.new-1234/dpm.json', '{"deps":[]}'); // a draft still being made
        put('notes/readme.txt', '');
        const before = fs.readdirSync(dir, { recursive: true });
        const [broken, good, ...rest] = listDrafts(dir);
        expect(rest).toEqual([]);
        expect(good).toEqual({
            name: 'good',
            path: path.join(dir, 'good'),
            deps: [cid],
            modules: ['Ethics.Kant', 'Stances'],
        });
        expect(broken).toMatchObject({ name: 'broken', deps: [], modules: ['Beliefs'] });
        expect(broken!.error).toMatch(/dpm\.json/);
        expect(fs.readdirSync(dir, { recursive: true })).toEqual(before);
        expect(() => listDrafts(path.join(dir, 'gone'))).toThrow(/no folder/);
    });
});
