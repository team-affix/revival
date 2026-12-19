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
    /** Where it is on disk. A folder made in Revival, and not yet written to disk, has none. */
    path?: string;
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

/**
 * The part of Revival that can read the disk: in Node, outside the page (for now the dev server; later the desktop
 * app's main process). The page asks it for folders, and it says when a file in one of them changes.
 */
export interface Host {
    /** Reads a package folder, by its path on this computer. */
    open(path: string): Promise<Opened>;
    /** The sample folders, and the packages that stand in for those an IPFS node holds. */
    samples(): Promise<{ folders: Opened[]; pinned: Package[] }>;
    /** Calls `changed` with a folder's path whenever a file in it changes on disk. */
    watch(changed: (path: string) => void): void;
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
