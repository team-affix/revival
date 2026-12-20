import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { copySamples, readFolder, writeModule } from '../host/disk';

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
        writeModule(dir, 'Heron/Stances.ul', 'x : a;\n');
        expect(fs.readFileSync(path.join(dir, 'Heron', 'Stances.ul'), 'utf8')).toBe('x : a;\n');
        writeModule(dir, 'Heron/Stances.ul', null);
        expect(fs.existsSync(path.join(dir, 'Heron', 'Stances.ul'))).toBe(false);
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
        writeModule(a!, 'Heron7f3a/New.ul', 'n : a;\n');
        expect(fs.existsSync('samples/sets/my-beliefs/Heron7f3a/New.ul')).toBe(false);
    });
});
