// The page's side of the host (host/vite.ts): it asks the server Revival runs on to read folders from disk, and
// listens for changes to them. In the desktop app, the same questions go to its main process instead.
import {
    type Draft,
    type FolderList,
    type Got,
    type Host,
    type NodeLink,
    type NodeStatus,
    type Opened,
    type Package,
    type RebaseEvent,
    WriteConflict,
} from './model/packages';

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
    const data = (await res.json().catch(() => null)) as
        (T & { error?: string; conflict?: { file: string; now: string | null } }) | null;
    if (!data) throw new Error("This Revival can't read folders from disk: start it with npm run dev.");
    if (data.conflict) throw new WriteConflict(data.conflict.file, data.conflict.now);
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
    write: async (folder, file, text, was) => void (await ask<object>('write', { folder, file, text, was })),
    ping: () => ask<NodeLink>('ping', {}),
    node: () => ask<NodeStatus>('node', {}),
    get: (cid) => ask<Got>('get', { cid }),
    create: (area, name, deps) => ask<Opened>('create', { area, name, deps }),
    setDeps: (folder, deps) => ask<Opened>('deps', { folder, deps }),
    pack: (folder) => ask<Package>('pack', { folder }),
    unpack: (cid, area, name) => ask<Opened>('unpack', { cid, area, name }),
    folders: (path) => ask<FolderList>('folders', path === undefined ? {} : { path }),
    drafts: (area) => ask<Draft[]>('drafts', { area }),
    makeFolder: async (parent, name) => (await ask<{ path: string }>('mkdir', { parent, name })).path,
    async rebase(root, from, to, say) {
        const res = await fetch('./@revival/rebase', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ root, from, to }),
        });
        if (!res.ok || !res.body) {
            const data = (await res.json().catch(() => null)) as { error?: string } | null;
            throw new Error(data?.error ?? `The disk didn't answer (${res.status}).`);
        }
        // One event per line, as the rebase goes.
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let rest = '';
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const lines = (rest + value).split('\n');
            rest = lines.pop() ?? '';
            for (const line of lines) if (line.trim()) say(JSON.parse(line) as RebaseEvent);
        }
        if (rest.trim()) say(JSON.parse(rest) as RebaseEvent);
    },
};
