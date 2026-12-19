// Reads package folders from disk, through DPM's library. This runs in Node: in the Vite plugin for now, and later in
// the desktop app's main process. The app itself never touches the disk; it is given what this reads.
import fs from 'node:fs';
import path from 'node:path';
import { DEPS, isCid, readInstalled, readManifest, readPackageFolder } from '@team-affix/dpm';
import { namespaceOf, type Files, type Folder, type Library, type Package } from '../src/model/packages';

/** A package's Unilog files, as DPM sees the package: without deps/ and hidden entries. */
function unilogFiles(dir: string): Files {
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

/** What to open: package folders, in the order they are shown, and where pinned packages are, if anywhere. */
export interface Opened {
    open: string[];
    pinned?: string;
}

/** Reads a revival.json, which says what to open. Its paths are relative to its own folder. */
export function readOpened(file: string): Opened {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Opened>;
    const at = (p: string) => path.resolve(path.dirname(file), p);
    if (
        !Array.isArray(data.open) ||
        !data.open.length ||
        !data.open.every((p) => typeof p === 'string') ||
        (data.pinned !== undefined && typeof data.pinned !== 'string')
    )
        throw new Error(`${file} must say what to open: { "open": [folder, ...], "pinned": folder (optional) }`);
    return { open: data.open.map(at), ...(data.pinned === undefined ? {} : { pinned: at(data.pinned) }) };
}

/**
 * Opens each package folder (a DPM project, with its dependencies installed in deps/), and finds every published
 * package: those installed in the folders, and those in `pinned` (each in a folder named by its CID). A folder
 * whose dependencies aren't all installed is an error, as it is for DPM: run `dpm install` in it.
 */
export function readLibrary({ open, pinned }: Opened): Library {
    const packages = new Map<string, Package>();
    const folders: Folder[] = open.map((dir) => {
        const name = path.basename(dir);
        const tree = readInstalled(dir);
        for (const [cid, { deps }] of Object.entries(tree.packages))
            if (!packages.has(cid))
                packages.set(cid, { cid, deps: [...deps], files: unilogFiles(path.join(dir, DEPS, cid)) });
        const files = unilogFiles(dir);
        return { name, namespace: namespaceOf(name, files), deps: [...tree.root], files };
    });
    if (pinned)
        for (const cid of subfolders(pinned)) {
            if (!isCid(cid) || packages.has(cid)) continue;
            const dir = path.join(pinned, cid);
            packages.set(cid, { cid, deps: [...readManifest(dir).deps], files: unilogFiles(dir) });
        }
    return { folders, packages: [...packages.values()].sort((a, b) => a.cid.localeCompare(b.cid)) };
}
