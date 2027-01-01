// The page's side of the host (host/vite.ts): it asks the server Revival runs on to read folders from disk, and
// listens for changes to them. In the desktop app, the same questions go to its main process instead.
import {
    type Draft,
    type FolderList,
    type Host,
    type NodeLink,
    NoFolder,
    type NodeStatus,
    type Opened,
    type Package,
    type RebaseEvent,
    WriteConflict,
} from './model/packages';

/** Asks the host. Given up (`signal`), it fails with the signal's reason, and the host stops what it was doing. */
async function ask<T>(what: string, body: unknown, signal?: AbortSignal): Promise<T> {
    let res: Response;
    try {
        res = await fetch(`./@revival/${what}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            signal,
        });
    } catch {
        signal?.throwIfAborted();
        throw new Error("Revival can't reach the disk: start it with npm run dev.");
    }
    const data = (await res.json().catch(() => null)) as
        (T & { error?: string; gone?: boolean; conflict?: { file: string; now: string | null } }) | null;
    signal?.throwIfAborted();
    if (!data) throw new Error("This Revival can't read folders from disk: start it with npm run dev.");
    if (data.conflict) throw new WriteConflict(data.conflict.file, data.conflict.now);
    if (data.gone) throw new NoFolder(data.error);
    if (!res.ok) throw new Error(data.error ?? `The disk didn't answer (${res.status}).`);
    return data;
}

/** As `ask`, for what takes long: the host says it a line at a time, as it goes. */
async function askLines<T>(what: string, body: unknown, say: (line: T) => void, signal?: AbortSignal): Promise<void> {
    const res = await fetch(`./@revival/${what}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
    });
    if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? `The disk didn't answer (${res.status}).`);
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (rest + value).split('\n');
        rest = lines.pop() ?? '';
        for (const line of lines) if (line.trim()) say(JSON.parse(line) as T);
    }
    if (rest.trim()) say(JSON.parse(rest) as T);
}

export const serverHost: Host = {
    open: (path) => ask<Opened>('open', { path }),
    watch(changed) {
        if (typeof EventSource === 'undefined') return;
        const events = new EventSource('./@revival/events');
        events.onmessage = (e: MessageEvent<string>) => changed((JSON.parse(e.data) as { path: string }).path);
    },
    write: async (folder, file, text, was) => void (await ask<object>('write', { folder, file, text, was })),
    ping: () => ask<NodeLink>('ping', {}),
    node: (also, signal) => ask<NodeStatus>('node', { also }, signal),
    get: (cids, say, signal) => askLines('get', { cids }, say, signal),
    pin: (cid, signal) => ask<string[]>('pin', { cid }, signal),
    unpin: async (cid, signal) => void (await ask<object>('unpin', { cid }, signal)),
    create: (area, name, deps, signal) => ask<Opened>('create', { area, name, deps }, signal),
    setDeps: (folder, deps, signal) => ask<Opened>('deps', { folder, deps }, signal),
    pack: (folder, signal) => ask<Package>('pack', { folder }, signal),
    unpack: (cid, area, name, signal) => ask<Opened>('unpack', { cid, area, name }, signal),
    folders: (path) => ask<FolderList>('folders', path === undefined ? {} : { path }),
    drafts: (area) => ask<Draft[]>('drafts', { area }),
    makeFolder: async (parent, name) => (await ask<{ path: string }>('mkdir', { parent, name })).path,
    rebase: (root, from, to, say, signal) => askLines<RebaseEvent>('rebase', { root, from, to }, say, signal),
};
