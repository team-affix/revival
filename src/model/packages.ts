// Packages, as Revival sees them: read from disk, through DPM. A package is a folder of Unilog modules with a
// dpm.json listing the packages it depends on, by CID. It has no name: its CID is all there is to call it by.

/** A package's Unilog files: each module's path in the package (Ethics/Kant.ul) and its text. */
export type Files = Record<string, string>;

/** A published package that is on this computer: installed in an open folder's deps/<cid>/, or pinned. */
export interface Package {
    cid: string;
    /** What its dpm.json says it depends on. */
    deps: string[];
    files: Files;
}

/** A package folder on this computer, opened as a belief set. It isn't published, so its folder name stands for it. */
export interface Folder {
    name: string;
    /** Where it is on disk. */
    path: string;
    /** The first part of its modules' names, so they can't clash with other packages' modules. */
    namespace: string;
    /** What its dpm.json says it depends on. */
    deps: string[];
    files: Files;
}

/** A folder as it was read from disk, with every package installed in its deps/. */
export interface Opened {
    folder: Folder;
    packages: Package[];
}

/** What Revival has open, and every published package it has found: kept in memory only, while it runs. */
export interface Library {
    folders: Folder[];
    packages: Package[];
}

/** The IPFS node Revival talks to: the one the dpm command talks to. */
export interface NodeStatus {
    /** Where the node is: its HTTP API. */
    api: string;
    /** Kubo's version, when it answers. */
    version?: string;
    /** Why it didn't answer. */
    error?: string;
    /** Every DPM package it keeps (pins). */
    packages: Package[];
}

/** What a rebase says as it goes. */
export type RebaseEvent =
    /** The packages it will rebuild, in order: each after everything it depends on. */
    | { k: 'plan'; order: string[] }
    /** Checking one of them with Unilog, its dependencies swapped. */
    | { k: 'check'; cid: string }
    /** It checked, and was packed: `made` is the new package. */
    | { k: 'made'; cid: string; made: string }
    /** It didn't check: the rebase stops here. Packages made before it stay in the node. */
    | { k: 'failed'; cid: string; message: string }
    /** Every one checked: `root` is the new root, and `made` maps each old package to its new one. */
    | { k: 'done'; root: string; made: Record<string, string> }
    /** It couldn't start, or the node failed. */
    | { k: 'error'; message: string };

/**
 * The part of Revival that can touch the disk and the IPFS node: in Node, outside the page (for now the dev server;
 * later the desktop app's main process). Every change is made there; the page then reads the folder again, so what
 * it shows is always what is on disk.
 */
/** A folder on this computer, as the folder picker shows it: where it is, and the folders in it. */
export interface FolderList {
    path: string;
    /** The user's home folder: where the picker starts. */
    home: string;
    /** Each folder from the top of the disk down to this one, to go back up to. */
    crumbs: { name: string; path: string }[];
    /** Whether it is a package folder: one with a dpm.json. */
    package: boolean;
    folders: { name: string; path: string; package: boolean }[];
}

export interface Host {
    /** Reads a package folder, by its path on this computer. */
    open(path: string): Promise<Opened>;
    /** A fresh copy of the sample folders, and the packages that stand in for those an IPFS node holds. */
    samples(): Promise<{ folders: Opened[]; pinned: Package[] }>;
    /** Calls `changed` with a folder's path whenever a file in it changes on disk. */
    watch(changed: (path: string) => void): void;
    /** Writes one module file of an open folder (`file` relative to it), or deletes it (`text` null). */
    write(folder: string, file: string, text: string | null): Promise<void>;
    /** Whether the IPFS node answers, and the DPM packages it keeps. */
    node(): Promise<NodeStatus>;
    /** A new draft in the drafts folder `area`: a package folder depending on `deps`, with one module. */
    create(area: string, name: string, namespace: string, deps: string[]): Promise<Opened>;
    /** Sets what an open folder depends on, and installs it. */
    setDeps(folder: string, deps: string[]): Promise<Opened>;
    /** Packs an open folder into the node (dpm pack): the package it made. */
    pack(folder: string): Promise<Package>;
    /** A new draft in `area`, made from a package (dpm unpack, then dpm install). */
    unpack(cid: string, area: string, name: string): Promise<Opened>;
    /** The folders in a folder (the home folder when none is given), for the folder picker. */
    folders(path?: string): Promise<FolderList>;
    /** Makes a new, empty folder named `name` in `parent`: its path. */
    makeFolder(parent: string, name: string): Promise<string>;
    /** Rebases the package `root` from `from` to `to`, saying what it does as it goes. */
    rebase(root: string, from: string, to: string, say: (e: RebaseEvent) => void): Promise<void>;
}

/**
 * A folder's namespace: the first folder its modules are in (Heron7f3a for Heron7f3a/Beliefs.ul). A folder with no
 * modules yet gets one made from its name (my-beliefs: MyBeliefs).
 */
export function namespaceOf(folder: string, files: Files): string {
    const first = Object.keys(files)
        .map((f) => f.split('/'))
        .filter((parts) => parts.length > 1)
        .map((parts) => parts[0]!)
        .sort()[0];
    if (first) return first;
    const made = folder
        .split(/[^A-Za-z0-9]+/)
        .filter(Boolean)
        .map((w) => w[0]!.toUpperCase() + w.slice(1))
        .join('');
    return /^[A-Za-z]/.test(made) ? made : `Beliefs${made}`;
}
