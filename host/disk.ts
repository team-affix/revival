// Reads package folders from disk, through DPM's library. This runs in Node: in the Vite plugin for now, and later in
// the desktop app's main process. The app itself never touches the disk: it is given what this reads, and asks this
// to write. What it shows is always what is on disk.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEPS, isCid, readInstalled, readManifest, readPackageFolder } from '@team-affix/dpm';
import { namespaceOf, type Files, type Opened, type Package } from '../src/model/packages';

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
    return { folder: { name, path: at, namespace: namespaceOf(name, files), deps: [...tree.root], files }, packages };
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
    if (text === null) {
        if (fs.existsSync(at)) fs.rmSync(at);
        return;
    }
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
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
