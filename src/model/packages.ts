// Packages, as Revival sees them. A package is a folder of Unilog modules, with the packages it depends on.

/** A package's files: each module's path in the package (Ethics/Kant.ul) and its text. */
export type Files = Record<string, string>;

/** A published package: fixed by its CID, so it can't be changed. Pinned ones are kept outside every tree. */
export interface Published {
    /** A short id that ties the sample together. A package has no name, only its CID, so it is never shown. */
    name: string;
    cid: string;
    deps: string[];
    pinned: boolean;
    files: Files;
}

/** A package folder on this computer: opened as a belief set, and written to. */
export interface Folder {
    /** The folder's name, until it is published. */
    name: string;
    /** The first part of its modules' names, so they can't clash with other packages' modules. */
    namespace: string;
    deps: string[];
    files: Files;
}

/** What Revival starts with: package folders on this computer, and published packages it has. */
export interface Library {
    folders: Folder[];
    packages: Published[];
}
