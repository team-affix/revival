// A Vite plugin that answers the page's questions about the disk: the part of Revival that reads package folders,
// through DPM, and watches the ones it read. It works the same on the dev server and the preview server. The
// desktop app's main process will answer the same questions.
//
//   POST /@revival/open     { "path": "..." }  one package folder, with every package installed in it
//   POST /@revival/samples  {}                 the sample folders, and the pinned sample packages
//   GET  /@revival/events                      a stream: { "path": "..." } when a file in an opened folder changes
//
// It reads only what the page asks for, and keeps nothing: what is open lives in the page, until it is closed.
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Plugin } from 'vite';
import { readFolder, readPinned } from './disk';

/** Where the samples are: the folders to open, in order, and the packages that stand in for an IPFS node's pins. */
export interface Samples {
    open: string[];
    pinned: string;
}

export function host(samples: Samples): Plugin {
    const watching = new Map<string, fs.FSWatcher>();
    const listeners = new Set<ServerResponse>();
    const waits = new Map<string, ReturnType<typeof setTimeout>>();
    // A save often writes several times: say so once, when it has settled.
    const changed = (dir: string) => {
        clearTimeout(waits.get(dir));
        waits.set(
            dir,
            setTimeout(() => {
                for (const res of listeners) res.write(`data: ${JSON.stringify({ path: dir })}\n\n`);
            }, 150),
        );
    };
    const watch = (dir: string) => {
        if (watching.has(dir)) return;
        try {
            const w = fs.watch(dir, { recursive: true }, (_event, file) => {
                if (
                    file &&
                    String(file)
                        .split(path.sep)
                        .some((part) => part.startsWith('.'))
                )
                    return;
                changed(dir);
            });
            // A folder in it went while it was being looked at (deleted, or deps/ replaced by dpm install). Left
            // alone, this error would stop the server: instead, watch again once things settle, if it is still there.
            w.on('error', () => {
                w.close();
                watching.delete(dir);
                setTimeout(() => {
                    if (!fs.existsSync(dir)) return;
                    watch(dir);
                    changed(dir);
                }, 500);
            });
            watching.set(dir, w);
        } catch {
            // It can't be watched: a change shows when the folder is opened again.
        }
    };
    const home = (p: string) => (p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p);

    function answer(req: IncomingMessage, res: ServerResponse, next: () => void) {
        const url = (req.url ?? '').split('?')[0]!;
        if (!url.startsWith('/@revival/')) return next();
        if (url === '/@revival/events' && req.method === 'GET') {
            res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
            res.write(': listening\n\n');
            listeners.add(res);
            req.on('close', () => listeners.delete(res));
            return;
        }
        // Only JSON posts: a page from another site can't send one without asking first, and it isn't let.
        if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
            res.statusCode = 405;
            return res.end();
        }
        let body = '';
        req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
        req.on('end', () => {
            const send = (status: number, data: unknown) => {
                res.statusCode = status;
                res.setHeader('content-type', 'application/json');
                res.end(JSON.stringify(data));
            };
            try {
                if (url === '/@revival/open') {
                    const asked = (JSON.parse(body || '{}') as { path?: unknown }).path;
                    if (typeof asked !== 'string' || !asked.trim()) throw new Error('Give the path of a folder.');
                    const opened = readFolder(home(asked.trim()));
                    watch(opened.folder.path!);
                    return send(200, opened);
                }
                if (url === '/@revival/samples') {
                    const folders = samples.open.map((dir) => readFolder(dir));
                    for (const o of folders) watch(o.folder.path!);
                    return send(200, { folders, pinned: readPinned(samples.pinned) });
                }
                send(404, { error: `Revival can't answer ${url}` });
            } catch (e) {
                send(400, { error: (e as Error).message });
            }
        });
    }

    return {
        name: 'revival-host',
        configureServer: (server) => void server.middlewares.use(answer),
        configurePreviewServer: (server) => void server.middlewares.use(answer),
    };
}
