// The page's side of the host (host/vite.ts): it asks the server Revival runs on to read folders from disk, and
// listens for changes to them. In the desktop app, the same questions go to its main process instead.
import type { Host, Opened, Package } from './model/packages';

async function ask<T>(what: string, body: unknown): Promise<T> {
    let res: Response;
    try {
        res = await fetch(`./@revival/${what}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });
    } catch {
        throw new Error("Revival can't reach the disk: start it with npm run dev.");
    }
    const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!data) throw new Error("This Revival can't read folders from disk: start it with npm run dev.");
    if (!res.ok) throw new Error(data.error ?? `The disk didn't answer (${res.status}).`);
    return data;
}

export const serverHost: Host = {
    open: (path) => ask<Opened>('open', { path }),
    samples: () => ask<{ folders: Opened[]; pinned: Package[] }>('samples', {}),
    watch(changed) {
        if (typeof EventSource === 'undefined') return;
        const events = new EventSource('./@revival/events');
        events.onmessage = (e: MessageEvent<string>) => changed((JSON.parse(e.data) as { path: string }).path);
    },
};
