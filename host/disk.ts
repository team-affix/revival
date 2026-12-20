// Reads package folders from disk, through DPM's library. This runs in Node: in the Vite plugin for now, and later in
// the desktop app's main process. The app itself never touches the disk: it is given what this reads, and asks this
// to write. What it shows is always what is on disk.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEPS, isCid, readInstalled, readManifest, readPackageFolder } from '@team-affix/dpm';
import { type Files, type FolderList, type Opened, type Package } from '../src/model/packages';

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

/**
 * Reads one package folder: a DPM project, with its dependencies installed in deps/. Gives its own files, and every
 * package installed in it. A folder that isn't a DPM project, or whose dependencies aren't all installed, is an
 * error, as it is for DPM: run `dpm init`, or `dpm install`, in it.
 */
export function readFolder(dir: string): Opened {
    const at = path.resolve(dir);
    if (!fs.existsSync(at) || !fs.statSync(at).isDirectory()) throw new Error(`There is no folder at ${at}`);
    const tree = readInstalled(at);
    const packages = Object.entries(tree.packages).map(([cid, { deps }]) => ({
        cid,
        deps: [...deps],
        files: unilogFiles(path.join(at, DEPS, cid)),
    }));
    const name = path.basename(at);
    const files = unilogFiles(at);
    return { folder: { name, path: at, deps: [...tree.root], files }, packages };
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
 * Keeps the "check" list of a package's unilog.json (what the unilog command checks) in step with its modules: a new
 * module file is added to it, unless a folder on the list holds it already, and a deleted one is taken off. A
 * package without a unilog.json, or with one Revival can't read, is left as it is.
 */
function keepChecked(dir: string, file: string, added: boolean): void {
    const at = path.join(dir, 'unilog.json');
    let config: { check?: unknown };
    try {
        config = JSON.parse(fs.readFileSync(at, 'utf8')) as { check?: unknown };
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
    fs.writeFileSync(at, JSON.stringify(config, null, 4) + '\n');
}

/**
 * Writes one module file of an open package folder, or deletes it (`text` null). Only a Unilog file of the package
 * itself: a relative path ending in .ul, outside deps/ and hidden folders. Its folders are made as needed.
 */
export function writeModule(dir: string, file: string, text: string | null): void {
    const parts = file.split('/');
    if (
        !file.endsWith('.ul') ||
        path.isAbsolute(file) ||
        parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.')) ||
        parts[0] === DEPS
    )
        throw new Error(`Revival writes only a package's own .ul files, not ${file}`);
    const at = path.join(dir, ...parts);
    const existed = fs.existsSync(at);
    if (text === null) {
        if (existed) fs.rmSync(at);
        keepChecked(dir, file, false);
        return;
    }
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
    if (!existed) keepChecked(dir, file, true);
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
