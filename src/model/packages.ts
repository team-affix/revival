// Packages, as Revival sees them: a draft is read from disk, every other from the IPFS node. A package is a folder of Unilog modules with a
// dpm.json listing the packages it depends on, by CID. It has no name: its CID is all there is to call it by.

/** A package's Unilog files: each module's path in the package (Ethics/Kant.ul) and its text. */
export type Files = Record<string, string>;

/** A published package, as the IPFS node gave it. */
export interface Package {
    cid: string;
    /** What its dpm.json says it depends on. */
    deps: string[];
    files: Files;
}

/** How many characters a CID's short form shows. */
export const CID_END = 8;
/**
 * A CID, short: its end. Every CID DPM makes starts with "bafybei", which only says how the CID is written (its
 * version, and the kind and length of its hash), so the start tells no two packages apart.
 */
export const shortCid = (cid: string): string => `…${cid.slice(-CID_END)}`;

/** A package folder on this computer, opened as a draft. It isn't published, so its folder name stands for it. */
export interface Folder {
    name: string;
    /** Where it is on disk. */
    path: string;
    /** What its dpm.json says it depends on. */
    deps: string[];
    files: Files;
    /** The "roots" of its unilog.json: where the unilog command looks for modules. Left out when it says none. */
    roots?: string[];
    /** Why it didn't load, when it didn't: its dpm.json isn't valid, say. Then nothing is known of what is in it. */
    lost?: string;
}

/** A folder as it was read from disk. What it depends on is only CIDs there: the packages come from the node. */
export interface Opened {
    folder: Folder;
}

/** What Revival has open, and every published package it has found: kept in memory only, while it runs. */
export interface Library {
    folders: Folder[];
    packages: Package[];
}

/** Whether the IPFS node Revival talks to (the one the dpm command talks to) answers. */
export interface NodeLink {
    /** Where the node is: its HTTP API. */
    api: string;
    /** Kubo's version, when it answers. */
    version?: string;
    /** Why it didn't answer. */
    error?: string;
}

/** What came of getting packages, as far as they have come. */
export interface Got {
    packages: Package[];
    /** The CIDs of those that couldn't be had. */
    missing: string[];
    /** Why, by CID, for those that failed for another reason than that the node doesn't have them. */
    why?: Record<string, string>;
}

/** Why a package is unavailable, as it is said after "Unavailable: ". */
export const NOT_LOCATED = 'could not be located';
export const NO_NODE = 'no IPFS node answers';

/** Where a published package stands: here to read, being fetched, or not to be had, and why. */
export type PackageState =
    | { k: 'ok' }
    /** The node is looking for it. */
    | { k: 'fetching' }
    /** `reason` goes after "Unavailable: ". Tried again when a package is pinned, when a draft's dependencies
     * change, when the node comes back, and when the user asks. */
    | { k: 'unavailable'; reason: string };

/** A package that isn't here, though a pinned package or a draft depends on it directly: only its CID is known. */
export interface AbsentPackage {
    cid: string;
    /** Whether it is pinned in the node. Undefined when the node didn't say. */
    pinned: boolean | undefined;
    state: Exclude<PackageState, { k: 'ok' }>;
    /** The pinned packages and drafts that depend on it directly: CIDs, and drafts' names. */
    neededBy: string[];
}

/** A package the IPFS node has. */
export interface NodePackage extends Package {
    /**
     * Whether it is pinned in the node. One that isn't is there because a pinned one or a draft depends on it: the
     * node may delete it in its garbage collection.
     */
    pinned: boolean;
}

/** The IPFS node, and what it holds. */
export interface NodeStatus extends NodeLink {
    /** Every DPM package pinned in it, those asked for too, and what they depend on, as far as the node has it. */
    packages: NodePackage[];
    /** Those it has that didn't load this time, and why. What is pinned but isn't a DPM package isn't listed. */
    unread?: { cid: string; error: string; pinned?: boolean }[];
    /**
     * Why the node, which answers, wouldn't list its pins: `packages` is empty then, whatever is pinned. Usually
     * dpm's secret for it doesn't allow pin/ls. Everything else may still work.
     */
    unlisted?: string;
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

/** A draft in the drafts folder, as listed without opening it. */
export interface Draft {
    /** Its folder's name. */
    name: string;
    path: string;
    /** What its dpm.json says it depends on, installed or not. */
    deps: string[];
    /** Its own modules' names. */
    modules: string[];
    /** Why it, or part of it, doesn't load: a dpm.json that isn't valid, say. */
    error?: string;
}

/** A file wasn't written, because it doesn't hold what the write expected to replace: someone changed it meanwhile. */
export class WriteConflict extends Error {
    constructor(
        readonly file: string,
        /** What the file holds now, or null when there is no such file. */
        readonly now: string | null,
    ) {
        super(now === null ? `${file} isn't there any more.` : `${file} was changed outside Revival.`);
        this.name = 'WriteConflict';
    }
}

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

/**
 * The part of Revival that can touch the disk and the IPFS node: in Node, outside the page (for now the dev server;
 * later the desktop app's main process). Every change is made there; the page then reads the folder again, so what
 * it shows is always what is on disk.
 *
 * What asks the node can take long. Each such call takes a `signal`: aborted, the call fails with its reason, and the
 * work behind it stops, leaving folders as they were.
 */
/** There is no folder where one was: it was moved or deleted, or is on a disk that isn't there now. */
export class NoFolder extends Error {}

export interface Host {
    /** Reads a package folder, by its path on this computer. Fails with NoFolder when nothing is there. */
    open(path: string): Promise<Opened>;
    /** Calls `changed` with a folder's path whenever a file in it changes on disk. */
    watch(changed: (path: string) => void): void;
    /**
     * Writes one module file of an open folder (`file` relative to it), or deletes it (`text` null). `was` is the
     * text it is expected to replace, or null when there should be no such file yet: if that isn't so, nothing is
     * written, and it fails with a WriteConflict. Left out, it writes whatever the file holds.
     */
    write(folder: string, file: string, text: string | null, was?: string | null): Promise<void>;
    /** Whether the IPFS node answers, and nothing more: quick, so it can be asked again and again. */
    ping(): Promise<NodeLink>;
    /**
     * Whether the IPFS node answers, and the DPM packages in it: those pinned, and those of `also` it has, all with
     * what they depend on, as far as it has that.
     */
    node(also: string[], signal?: AbortSignal): Promise<NodeStatus>;
    /**
     * Fetches packages and everything they depend on, over the network if the node lacks them: nothing is pinned. Says
     * each as it comes, or that it can't be had, and is done once that is said of them all. What it says first may be
     * empty: then every one of `cids` is being looked for.
     */
    get(cids: string[], say: (got: Got) => void, signal?: AbortSignal): Promise<void>;
    /** Pins a package and everything it depends on in the node, fetched if need be: all their CIDs. All or none. */
    pin(cid: string, signal?: AbortSignal): Promise<string[]>;
    /** Unpins a package. What it depends on stays pinned. */
    unpin(cid: string, signal?: AbortSignal): Promise<void>;
    /** A new draft in the drafts folder `area`: a package folder depending on `deps`, with no modules yet. */
    create(area: string, name: string, deps: string[], signal?: AbortSignal): Promise<Opened>;
    /** Sets what an open folder depends on, and installs it. */
    setDeps(folder: string, deps: string[], signal?: AbortSignal): Promise<Opened>;
    /** Packs an open folder into the node (dpm pack): the package it made. */
    pack(folder: string, signal?: AbortSignal): Promise<Package>;
    /** A new draft in `area`, made from a package (dpm unpack, then dpm install). */
    unpack(cid: string, area: string, name: string, signal?: AbortSignal): Promise<Opened>;
    /** The folders in a folder (the home folder when none is given), for the folder picker. */
    folders(path?: string): Promise<FolderList>;
    /** The drafts in the drafts folder `area`, without opening them. */
    drafts(area: string): Promise<Draft[]>;
    /** Makes a new, empty folder named `name` in `parent`: its path. */
    makeFolder(parent: string, name: string): Promise<string>;
    /** Rebases the package `root` from `from` to `to`, saying what it does as it goes. */
    rebase(root: string, from: string, to: string, say: (e: RebaseEvent) => void, signal?: AbortSignal): Promise<void>;
}
