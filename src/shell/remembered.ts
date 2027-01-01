// What the browser remembers between runs, besides the drafts folder (picker.ts) and nicknames (src/model/nicknames.ts):
// the drafts opened before, which of them were taken off the map, the one last worked in, and whether every package is
// shown. Revival keeps no file of its own. Storage that is blocked, or holds something else, reads as nothing.
const DRAFTS = 'revival.opened';
const LAST = 'revival.last';
const ALL = 'revival.all';

/** A draft's folder, as it is remembered. */
export interface Kept {
    path: string;
    /** It was taken off the map: it stays off until it is opened again. */
    off?: boolean;
    /** A copy of a sample, in the system's temporary folder: it may be cleared away at any time. */
    sample?: boolean;
}

const get = (key: string): string | null => {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
};
const set = (key: string, value: string) => {
    try {
        localStorage.setItem(key, value);
    } catch {
        // No storage: it is forgotten when Revival closes.
    }
};

/** The drafts opened before. They are read again each time, since another window may have changed them. */
export function keptDrafts(): Kept[] {
    try {
        const kept: unknown = JSON.parse(get(DRAFTS) ?? '[]');
        if (!Array.isArray(kept)) return [];
        return (kept as unknown[]).flatMap((k) => {
            const { path, off, sample } = (k ?? {}) as Record<string, unknown>;
            return typeof path === 'string' ? [{ path, ...(off ? { off } : {}), ...(sample ? { sample } : {}) }] : [];
        }) as Kept[];
    } catch {
        return [];
    }
}
/** Remembers a draft, or something else about one. */
export function keepDraft(path: string, about: Partial<Kept> = {}): void {
    const all = keptDrafts();
    const was = all.find((k) => k.path === path);
    if (was) Object.assign(was, about);
    else all.push({ path, ...about });
    set(DRAFTS, JSON.stringify(all));
}
export const forgetDraft = (path: string): void =>
    set(DRAFTS, JSON.stringify(keptDrafts().filter((k) => k.path !== path)));

/** The folder of the draft last worked in. */
export const lastDraft = () => get(LAST) ?? '';
export const setLastDraft = (path: string) => set(LAST, path);

/** Whether the map shows every package there is: it does until that is turned off. */
export const showsAll = () => get(ALL) !== 'no';
export const setShowsAll = (all: boolean) => set(ALL, all ? 'yes' : 'no');
