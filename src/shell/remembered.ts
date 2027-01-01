// What the browser remembers between runs, besides the drafts folder (picker.ts):
// the drafts opened before, and the one last worked in. Revival has no file of
// its own. Storage that is blocked, or holds something else, reads as nothing.
const DRAFTS = 'revival.opened';
const LAST = 'revival.last';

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

/** The folders of the drafts opened before. They are read again each time, since another window may have changed them. */
export function rememberedDrafts(): string[] {
    try {
        const saved: unknown = JSON.parse(get(DRAFTS) ?? '[]');
        if (!Array.isArray(saved)) return [];
        return (saved as ({ path?: unknown } | null)[]).flatMap((k) => (typeof k?.path === 'string' ? [k.path] : []));
    } catch {
        return [];
    }
}
export const rememberDraft = (path: string): void =>
    set(DRAFTS, JSON.stringify([...new Set([...rememberedDrafts(), path])].map((p) => ({ path: p }))));

/** The folder of the draft last worked in. */
export const lastDraft = () => get(LAST) ?? '';
export const setLastDraft = (path: string) => set(LAST, path);
