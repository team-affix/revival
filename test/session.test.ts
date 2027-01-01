import { describe, expect, it } from 'vitest';
import { type Host, type Opened, WriteConflict } from '../src/model/packages';
import { appendDecl, editAgain } from '../src/model/source';
import { type Change, createSession, NotSaved } from '../src/session/session';
import type { Problem } from '../src/unilog';

/** A session working in one draft, on a disk that is only `files`; `meanwhile` happens just before the next write. */
function draft(files: Record<string, string>, deps: string[] = []) {
    let meanwhile: (() => void) | undefined;
    const writes: string[] = [];
    let banner: Problem | undefined;
    const opened = (): Opened => ({ folder: { name: 'd', path: '/d', deps, files: { ...files } } });
    const host = {
        open: () => Promise.resolve(opened()),
        write: (_: string, file: string, text: string | null, was?: string | null) => {
            meanwhile?.();
            meanwhile = undefined;
            const now = files[file] ?? null;
            if (was !== undefined && was !== now) return Promise.reject(new WriteConflict(file, now));
            writes.push(file);
            if (text !== null) files[file] = text;
            return Promise.resolve();
        },
    } as unknown as Host;
    const session = createSession(host, (p) => (banner = p));
    session.work(session.takeIn(opened()));
    return {
        session,
        files,
        writes,
        banner: () => banner,
        before: (f: () => void) => (meanwhile = f),
        reread: () => session.reread('/d'),
    };
}
const add =
    (text: string): Change =>
    (now) =>
        now === null ? { lost: 'gone' } : { text: appendDecl(now, text) };
const names = (d: ReturnType<typeof draft>) => d.session.loaded.decls.map((x) => x.name).sort();

describe('saving', () => {
    it('makes the change to what the file holds now, when it changed just before', async () => {
        const d = draft({ 'A.ul': 'one : a;\n' });
        d.before(() => (d.files['A.ul'] = 'zero : z;\none : a;\n'));
        await d.session.save('A.ul', add('two : b;'));
        expect(d.files['A.ul']).toBe('zero : z;\none : a;\ntwo : b;\n');
        expect(names(d)).toEqual(['one', 'two', 'zero']);
    });
    it('writes nothing, and says why, when both changed the same thing', async () => {
        const before = 'one : a;\n';
        const d = draft({ 'A.ul': before });
        d.before(() => (d.files['A.ul'] = 'one : theirs;\n'));
        const mine: Change = (now) =>
            editAgain(before, { name: 'one', line: 1 }, { name: 'one', prop: 'mine', proof: '', desc: '' }, now ?? '');
        await expect(d.session.save('A.ul', mine)).rejects.toThrow(/changed on disk too/);
        expect(d.files['A.ul']).toBe('one : theirs;\n');
    });
    it('checks again what it writes after the file changed', async () => {
        const d = draft({ 'A.ul': 'one : a;\n' });
        d.before(() => (d.files['A.ul'] = 'other : a;\n'));
        await expect(d.session.save('A.ul', add('two = one;'))).rejects.toThrow(NotSaved);
        expect(d.writes).toEqual([]);
    });
    it("gives up on a file that never stays the same, and doesn't write over it", async () => {
        const d = draft({ 'A.ul': 'one : a;\n' });
        let n = 0;
        const change = () => {
            d.files['A.ul'] = `n${n++} : a;\n`;
            queueMicrotask(() => d.before(change));
        };
        d.before(change);
        await expect(d.session.save('A.ul', add('two : b;'))).rejects.toThrow(WriteConflict);
        expect(d.writes).toEqual([]);
    });
});

describe('what already did not check', () => {
    const stray = { 'Stray.ul': 'Shopping list: eggs, milk\n' };
    it('is said, and stops no save elsewhere', async () => {
        const d = draft({ 'A.ul': 'one : a;\n', ...stray });
        expect(d.banner()?.file).toBe('/p/d/Stray.ul');
        await d.session.save('A.ul', add('two : b;'));
        expect(names(d)).toEqual(['one', 'two']);
    });
    it('stops a save that would break another module', () => {
        const d = draft({ 'A.ul': 'one : a;\n', 'B.ul': 'import A;\ntwo = one;\n', ...stray });
        expect(d.session.check('A.ul', 'uno : a;\n').problem).toContain('B.ul');
    });
});

describe('a draft that depends on a package that is not here', () => {
    const CID = `bafybei${'a'.repeat(52)}`;
    it('is still written in, and says which package is unavailable when more of it is imported', async () => {
        const d = draft({ 'A.ul': 'import Gone;\none = Gone.g;\n', 'B.ul': 'two : b;\n' }, [CID]);
        expect(d.banner()).toBeUndefined();
        expect(d.session.problemsOf('d')).toEqual([]);
        expect(d.session.cutShort('d')).toBe(true);
        await d.session.save('A.ul', add('three : c;'));
        await d.session.save('B.ul', add('four : d;'));
        expect(d.files['A.ul']).toContain('three : c;');
        const said = "Gone can't be read. …aaaaaaaa unavailable.";
        await expect(d.session.save('B.ul', () => ({ text: 'import Gone;\n' }))).rejects.toThrow(said);
    });
});

it('says that a module is not found when everything the draft depends on is here', () => {
    const d = draft({ 'A.ul': 'import Gone;\none = Gone.g;\n' });
    expect(d.banner()?.message).toContain('Module Gone not found');
    expect(d.session.cutShort('d')).toBe(false);
});

describe('a module that stops checking', () => {
    it('is shown as it last did, beside the others as they are now', async () => {
        const d = draft({ 'A.ul': 'one : a;\n', 'B.ul': 'two : b;\n' });
        d.files['A.ul'] = 'one : a';
        d.files['B.ul'] = 'two : b;\nthree : c;\n';
        await d.reread();
        expect(names(d)).toEqual(['one', 'three', 'two']);
        expect(d.banner()?.file).toBe('/p/d/A.ul');
        expect(d.session.onDisk(d.session.mine).problems).not.toEqual([]);
        d.files['A.ul'] = 'uno : a;\n';
        await d.reread();
        expect(names(d)).toEqual(['three', 'two', 'uno']);
        expect(d.banner()).toBeUndefined();
    });
});

it("isn't what was packed any more once it changes", async () => {
    const d = draft({ 'A.ul': 'one : a;\n' });
    d.session.packed.set(d.session.mine, 'bafy');
    await d.reread();
    expect(d.session.packed.size).toBe(1);
    d.files['A.ul'] = 'one : b;\n';
    await d.reread();
    expect(d.session.packed.size).toBe(0);
});
