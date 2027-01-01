// The names a person gives packages, for themselves: a package has none of its own, only its CID. The browser keeps
// them, as it does where the drafts folder is. They are never written in a package, in the IPFS node or on disk, and
// never sent anywhere: nobody else sees them.
const KEY = 'revival.nicknames';
/** The most characters a nickname has. */
export const LONGEST = 40;

/** A nickname as it is saved: one line, no spaces around it, and not too long. Empty when nothing is left of it. */
const tidy = (name: string): string => [...name.replace(/[\s\p{Cc}]+/gu, ' ').trim()].slice(0, LONGEST).join('').trim();

export interface Nicknames {
    /** Every nickname, by CID. */
    all(): Map<string, string>;
    get(cid: string): string | undefined;
    /** Gives a package a nickname, or takes it away when `name` is blank. False when the browser can't save it. */
    set(cid: string, name: string): boolean;
    /** Takes a package's nickname away. False when the browser can't. */
    clear(cid: string): boolean;
}

/**
 * The nicknames in the browser's own storage. They are read again each time, since another window may have changed
 * them. Storage that is blocked, or holds something else, reads as no nicknames.
 */
export function nicknames(storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage): Nicknames {
    const all = (): Map<string, string> => {
        const out = new Map<string, string>();
        try {
            const saved: unknown = JSON.parse(storage().getItem(KEY) ?? '{}');
            if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return out;
            for (const [cid, name] of Object.entries(saved))
                if (typeof name === 'string' && tidy(name)) out.set(cid, tidy(name));
        } catch {
            // Blocked, or not JSON.
        }
        return out;
    };
    const set = (cid: string, name: string): boolean => {
        const names = all();
        if (tidy(name)) names.set(cid, tidy(name));
        else if (!names.delete(cid)) return true; // it had none
        try {
            storage().setItem(KEY, JSON.stringify(Object.fromEntries(names)));
            return true;
        } catch {
            return false; // blocked, or full
        }
    };
    return { all, get: (cid) => all().get(cid), set, clear: (cid) => set(cid, '') };
}
