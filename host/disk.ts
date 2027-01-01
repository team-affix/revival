// Reads package folders from disk, through DPM's library. This runs in Node: in the Vite plugin for now, and later in
// the desktop app's main process. The app itself never touches the disk: it is given what this reads, and asks this
// to write. What it shows is always what is on disk.
import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEPS, isCid, readInstalled, readManifest, readPackageFolder } from '@team-affix/dpm';
import {
    type Draft,
    type Files,
    type FolderList,
    NoFolder,
    type Opened,
    type Package,
    WriteConflict,
} from '../src/model/packages';
import { moduleOfPath } from '../src/model/source';

/** A package's Unilog files, as DPM sees the package: without deps/ and hidden entries. */
export function unilogFiles(dir: string): Files {
    const files: Files = {};
    for (const e of readPackageFolder(dir))
        if (!e.dir && e.path.endsWith('.ul')) files[e.path] = e.content.toString('utf8');
    return files;
}

const subfolders = (dir: string): string[] =>
    fs.existsSync(dir)
        ? fs
              .readdirSync(dir, { withFileTypes: true })
              .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
              .map((e) => e.name)
              .sort()
        : [];

/** Where a folder's unilog.json tells the unilog command to look for modules, if it says, and can be read. */
function rootsOf(dir: string): string[] | undefined {
    try {
        const { roots } = JSON.parse(fs.readFileSync(path.join(dir, 'unilog.json'), 'utf8')) as { roots?: unknown };
        return Array.isArray(roots) && roots.every((r) => typeof r === 'string') ? roots : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Reads one package folder: a DPM project, with its dependencies installed in deps/. Gives its own files, and every
 * package installed in it. A folder that isn't a DPM project, or whose dependencies aren't all installed, is an
 * error, as it is for DPM: run `dpm init`, or `dpm install`, in it.
 */
export function readFolder(dir: string): Opened {
    const at = path.resolve(dir);
    if (!fs.existsSync(at) || !fs.statSync(at).isDirectory()) throw new NoFolder(`There is no folder at ${at}`);
    const tree = readInstalled(at);
    const packages = Object.entries(tree.packages).map(([cid, { deps }]) => ({
        cid,
        deps: [...deps],
        files: unilogFiles(path.join(at, DEPS, cid)),
    }));
    const name = path.basename(at);
    const files = unilogFiles(at);
    const roots = rootsOf(at);
    return { folder: { name, path: at, deps: [...tree.root], files, ...(roots && { roots }) }, packages };
}

/** Reads a folder of published packages, each in a folder named by its CID: they stand in for an IPFS node's pins. */
export function readPinned(dir: string): Package[] {
    return subfolders(dir)
        .filter(isCid)
        .map((cid) => {
            const at = path.join(dir, cid);
            return { cid, deps: [...readManifest(at).deps], files: unilogFiles(at) };
        });
}

/**
 * A file's text, or null when there is no file. Revival only ever replaces a plain text file: anything else is an
 * error, since writing over a link would cut it, and text that isn't UTF-8 can't be taken in without losing some of it.
 */
function textAt(at: string): string | null {
    const stat = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile()) throw new Error(`${at} isn't a plain file, so Revival leaves it as it is.`);
    const bytes = fs.readFileSync(at);
    if (!isUtf8(bytes)) throw new Error(`${at} isn't UTF-8 text, so Revival leaves it as it is.`);
    return bytes.toString('utf8');
}

/**
 * Puts `text` in a file all at once: whatever happens meanwhile, the file holds either what it held or `text`,
 * never a part of it. It is written beside the file under a hidden name, which no package holds, then renamed.
 */
function replaceFile(at: string, text: string): void {
    const old = fs.statSync(at, { throwIfNoEntry: false });
    if (old) fs.accessSync(at, fs.constants.W_OK); // a rename would replace even a file that may not be written to
    const beside = path.join(path.dirname(at), `.revival-${randomUUID()}.tmp`);
    try {
        fs.writeFileSync(beside, text, { flag: 'wx', flush: true });
        if (old) fs.chmodSync(beside, old.mode);
        fs.renameSync(beside, at);
    } catch (e) {
        fs.rmSync(beside, { force: true });
        throw e;
    }
}

/**
 * Updates the "check" list of a package's unilog.json (what the unilog command checks) to go with its modules: a new
 * module file is added to it, unless a folder on the list holds it already, and a deleted one is taken off. A
 * package without a unilog.json, or with one Revival can't read, is left as it is.
 */
function updateChecked(dir: string, file: string, added: boolean): void {
    const at = path.join(dir, 'unilog.json');
    let config: { check?: unknown };
    try {
        config = JSON.parse(textAt(at) ?? '') as { check?: unknown };
    } catch {
        return;
    }
    const check = config.check;
    if (!Array.isArray(check) || !check.every((c) => typeof c === 'string')) return;
    const listed = check.map((c: string) => path.posix.normalize(c).replace(/\/$/, ''));
    if (added) {
        if (listed.some((c) => c === '.' || c === file || file.startsWith(`${c}/`))) return;
        check.push(file);
    } else {
        const i = listed.indexOf(file);
        if (i < 0) return;
        check.splice(i, 1);
    }
    replaceFile(at, JSON.stringify(config, null, 4) + '\n');
}

/**
 * Writes one module file of an open package folder, or deletes it (`text` null). Only a Unilog file of the package
 * itself: a relative path ending in .ul, outside deps/ and hidden folders. Its folders are made as needed.
 *
 * `was` is what the file is expected to hold: its text, or null when there should be no such file yet. If it holds
 * anything else, someone changed it meanwhile: nothing is written, and the WriteConflict says what it holds now.
 * Left out, the file is written whatever it holds.
 */
export function writeModule(dir: string, file: string, text: string | null, was?: string | null): void {
    const parts = file.split('/');
    if (
        !file.endsWith('.ul') ||
        path.isAbsolute(file) ||
        parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.')) ||
        parts[0] === DEPS
    )
        throw new Error(`Revival writes only a package's own .ul files, not ${file}`);
    const at = path.join(dir, ...parts);
    const now = textAt(at);
    if (was !== undefined && was !== now) throw new WriteConflict(file, now);
    if (text === null) {
        if (now !== null) fs.rmSync(at);
        updateChecked(dir, file, false);
        return;
    }
    fs.mkdirSync(path.dirname(at), { recursive: true });
    replaceFile(at, text);
    if (now === null) updateChecked(dir, file, true);
}

/**
 * A fresh copy of each sample folder, deps/ and all, in a new folder under the system's temporary folder: editing
 * the samples changes the copy, never Revival's own. Gives the copies' paths, in the same order.
 */
export function copySamples(dirs: readonly string[]): string[] {
    const into = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-samples-'));
    return dirs.map((dir) => {
        const to = path.join(into, path.basename(dir));
        fs.cpSync(dir, to, { recursive: true });
        return to;
    });
}

const isDir = (p: string) => {
    try {
        return fs.statSync(p).isDirectory();
    } catch {
        return false;
    }
};
const isPackage = (dir: string) => fs.existsSync(path.join(dir, 'dpm.json'));

/**
 * The folders in a folder, for the folder picker: the home folder when none is given. Hidden folders aren't shown,
 * nor a package's deps/ (what DPM installed: its packages are opened through the package that depends on them).
 */
export function listFolders(dir?: string): FolderList {
    const at = path.resolve(dir ?? os.homedir());
    if (!isDir(at)) throw new Error(`There is no folder at ${at}`);
    const pkg = isPackage(at);
    let names: string[];
    try {
        names = fs.readdirSync(at);
    } catch {
        throw new Error(`Revival can't look in ${at}: it isn't allowed to.`);
    }
    const folders = names
        .filter((n) => !n.startsWith('.') && !(pkg && n === DEPS) && isDir(path.join(at, n)))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
        .map((name) => ({ name, path: path.join(at, name), package: isPackage(path.join(at, name)) }));
    const root = path.parse(at).root;
    const crumbs = [{ name: root, path: root }];
    for (const part of path.relative(root, at).split(path.sep).filter(Boolean))
        crumbs.push({ name: part, path: path.join(crumbs[crumbs.length - 1]!.path, part) });
    return { path: at, home: os.homedir(), crumbs, package: pkg, folders };
}

/** A package folder's modules, by its files' names alone: nothing is read, and what DPM leaves out is left out. */
function moduleNames(dir: string): string[] {
    const out: string[] = [];
    const walk = (rel: string) => {
        for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
            if (e.name.startsWith('.') || (!rel && e.name === DEPS)) continue;
            const at = rel ? `${rel}/${e.name}` : e.name;
            if (e.isDirectory()) walk(at);
            else if (e.isFile() && at.endsWith('.ul')) out.push(moduleOfPath(at));
        }
    };
    walk('');
    return out.sort();
}

/**
 * The drafts in a drafts folder: each package folder right in it. It only looks: nothing is opened, installed or
 * changed. One that doesn't load is listed all the same, with why.
 */
export function listDrafts(area: string): Draft[] {
    return listFolders(area)
        .folders.filter((f) => f.package)
        .map(({ name, path: at }) => {
            const draft: Draft = { name, path: at, deps: [], modules: [] };
            try {
                draft.modules = moduleNames(at);
                draft.deps = [...readManifest(at).deps];
            } catch (e) {
                draft.error = (e as Error).message;
            }
            return draft;
        });
}

/** Makes a new, empty folder in `parent`, as the folder picker's New folder does: its path. */
export function makeFolder(parent: string, name: string): string {
    const n = name.trim();
    if (!n) throw new Error('Give the new folder a name.');
    if (n === '.' || n === '..' || n.startsWith('.') || /[/\\\0]/.test(n) || n.length > 255)
        throw new Error("A folder's name can't start with a dot, or have / or \\ in it.");
    if (!isDir(parent)) throw new Error(`There is no folder at ${parent}`);
    const dir = path.join(path.resolve(parent), n);
    if (fs.existsSync(dir)) throw new Error(`There is already a ${n} here.`);
    fs.mkdirSync(dir);
    return dir;
}
