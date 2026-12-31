// Says when anything in a folder changes, however it is changed: Revival itself, and many editors, save a file by
// writing a new one and renaming it into place.
import fs from 'node:fs';
import path from 'node:path';

const isFolder = (at: string) => fs.lstatSync(at, { throwIfNoEntry: false })?.isDirectory() ?? false;
const hidden = (name: string) => name.split(path.sep).some((part) => part.startsWith('.'));

/**
 * Watches a folder and every folder in it, hidden ones left out, and calls `changed` when something in them does.
 * Throws when the folder can't be watched. If the folder itself goes, `lost` is called, and nothing after it.
 *
 * On macOS and Windows the system watches a whole tree. Elsewhere Node makes up for it by watching each file, and loses
 * one that is replaced by a rename: so there each folder is watched, which tells of everything in it.
 */
export function watchTree(dir: string, changed: () => void, lost: () => void): void {
    const watched = new Map<string, fs.FSWatcher>();
    let over = false;
    const end = () => {
        if (over) return;
        over = true;
        for (const w of watched.values()) w.close();
        lost();
    };
    if (process.platform === 'darwin' || process.platform === 'win32') {
        const w = fs.watch(dir, { recursive: true }, (_event, name) => {
            if (!name || !hidden(name)) changed();
        });
        watched.set(dir, w);
        w.on('error', end);
        return;
    }
    const id = fs.statSync(dir).ino;
    /** Stops watching a folder that went, or was replaced, and those that were in it. */
    const drop = (at: string) => {
        for (const [p, w] of watched)
            if (p === at || p.startsWith(at + path.sep)) {
                w.close();
                watched.delete(p);
            }
    };
    const look = (at: string) => {
        const w = fs.watch(at, (event, name) => {
            if (over) return;
            if (event === 'rename' && fs.statSync(dir, { throwIfNoEntry: false })?.ino !== id) return end();
            if (name === null) return changed();
            if (hidden(name)) return;
            if (event === 'rename') {
                drop(path.join(at, name));
                lookIn(path.join(at, name));
            }
            changed();
        });
        watched.set(at, w);
        w.on('error', () => (at === dir ? end() : drop(at)));
        for (const name of fs.readdirSync(at)) if (!hidden(name)) lookIn(path.join(at, name));
    };
    /** Watches what is at `at` if it is a folder. It may be gone by now, or not be Revival's to read. */
    const lookIn = (at: string) => {
        try {
            if (isFolder(at)) look(at);
        } catch {
            drop(at);
        }
    };
    look(dir);
}
