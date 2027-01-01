// A Vite plugin that answers the page's questions about the disk: the part of Revival that reads package folders,
// through DPM, and watches the ones it read. It works the same on the dev server and the preview server. The
// desktop app's main process will answer the same questions.
//
//   POST /@revival/open     { path }                       one package folder: a draft
//   POST /@revival/folders  { path? }                      the folders in a folder (home when none): the folder picker
//   POST /@revival/drafts   { area }                       the drafts in the drafts folder, without opening them
//   POST /@revival/mkdir    { parent, name }               a new, empty folder: the folder picker's New folder
//   POST /@revival/write    { folder, file, text | null }  writes (or deletes) one module file of an open folder
//                           { was: text | null }         if it holds this (null: isn't there); else 409 { conflict }
//   POST /@revival/ping     {}                             the IPFS node: only whether it answers
//   POST /@revival/node     { also? }                      the IPFS node: whether it answers, its DPM packages
//   POST /@revival/get      { cids }                       a stream of packages and all they depend on, fetched if need be
//   POST /@revival/pin      { cid }                        pins a package and all it depends on in the node: their CIDs
//   POST /@revival/unpin    { cid }                        unpins that package, and only it
//   POST /@revival/create   { area, name, deps }  a new draft folder in the drafts folder
//   POST /@revival/deps     { folder, deps }               sets what an open folder depends on, and installs it
//   POST /@revival/pack     { folder }                     packs an open folder into the node: its new package
//   POST /@revival/unpack   { cid, area, name }            a new draft in the drafts folder, made from a package
//   POST /@revival/rebase   { root, from, to }             a stream of what the rebase does, one JSON per line
//   GET  /@revival/events                                  a stream: { path } when a file in an opened folder changes
//
// When the page gives up on a request (it goes away, or cancels it), what the node was asked for it is given up too.
//
// Every change is made on disk (or in the node), and the page reads the folder again to show it: what Revival
// shows is always what is on disk. It stores nothing of its own: what is open lives in the page, until it is closed.
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Plugin } from 'vite';
import { listDrafts, listFolders, makeFolder, readFolder, writeModule } from './disk';
import { type Got, NoFolder, type RebaseEvent, WriteConflict } from '../src/model/packages';
import { createDraft, getPackages, packDraft, pin, ping, rebase, setDeps, status, unpin, unpackDraft } from './node';
import { watchTree } from './watch';

/**
 * Whether a request comes from another site's page. Revival's routes read and write the user's files, and any page
 * open in their browser can send requests here, one their own IPFS node serves (http://<cid>.ipfs.localhost:8080)
 * included. A browser says which page is asking, and a page can't change what it says. A program that isn't a
 * browser says neither: it runs as the user already, and can touch their files without Revival.
 */
function foreign(req: IncomingMessage): boolean {
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin') return true;
    const origin = req.headers.origin;
    if (origin === undefined) return false;
    try {
        return new URL(origin).host !== req.headers.host;
    } catch {
        return true; // "null": a page with no site of its own, such as a file or a sandboxed frame
    }
}

export function host(): Plugin {
    const watching = new Set<string>();
    const opened = new Set<string>(); // every folder the page opened: the only ones Revival writes to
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
            // It went, or was replaced, while it was being watched: watch again once things settle, if it is there.
            const again = () => {
                watching.delete(dir);
                setTimeout(() => {
                    if (!fs.existsSync(dir)) return;
                    watch(dir);
                    changed(dir);
                }, 500);
            };
            watchTree(dir, () => changed(dir), again);
            watching.add(dir);
        } catch {
            // It can't be watched: a change shows when the folder is opened again.
        }
    };
    const home = (p: string) => (p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p);

    function answer(req: IncomingMessage, res: ServerResponse, next: () => void) {
        // On every answer, the page included. No other site may show Revival in a frame, where it could trick someone
        // into clicking in it; the rest of the policy is in index.html, which can't say this. And nothing is taken
        // for another type than it is sent as.
        res.setHeader('content-security-policy', "frame-ancestors 'none'");
        res.setHeader('x-content-type-options', 'nosniff');
        const url = (req.url ?? '').split('?')[0]!;
        if (!url.startsWith('/@revival/')) return next();
        if (foreign(req)) {
            res.statusCode = 403;
            res.setHeader('content-type', 'application/json');
            return res.end(JSON.stringify({ error: 'Only Revival itself can ask this.' }));
        }
        if (url === '/@revival/events' && req.method === 'GET') {
            res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
            res.write(': listening\n\n');
            listeners.add(res);
            req.on('close', () => listeners.delete(res));
            return;
        }
        // Only JSON posts. A form or a plain-text post is what another site's page can send without the browser asking
        // first (a CORS preflight): those are never answered, even if a browser didn't say where they come from.
        if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
            res.statusCode = 405;
            return res.end();
        }
        // Decoded whole: a character of several bytes can be split between two chunks.
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => void reply(url, Buffer.concat(chunks).toString('utf8'), res));
    }

    /** A folder the page opened: the only ones Revival writes to. */
    const openFolder = (p: unknown): string => {
        if (typeof p !== 'string' || !opened.has(p)) throw new Error(`${String(p)} isn't an open folder.`);
        return p;
    };
    const text = (v: unknown, what: string): string => {
        if (typeof v !== 'string') throw new Error(`Give ${what}.`);
        return v.trim();
    };
    const read = (dir: string) => {
        const o = readFolder(dir);
        opened.add(o.folder.path);
        watch(o.folder.path);
        return o;
    };

    async function reply(url: string, body: string, res: ServerResponse) {
        const send = (status: number, data: unknown) => {
            res.statusCode = status;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(data));
        };
        const gone = new AbortController();
        res.on('close', () => {
            if (!res.writableEnded) gone.abort();
        });
        const { signal } = gone;
        try {
            const q = JSON.parse(body || '{}') as Record<string, unknown>;
            if (url === '/@revival/open') {
                const asked = text(q.path, 'the path of a folder');
                if (!asked) throw new Error('Give the path of a folder.');
                return send(200, read(home(asked)));
            }
            if (url === '/@revival/folders')
                return send(200, listFolders(q.path === undefined ? undefined : text(q.path, 'a folder')));
            if (url === '/@revival/drafts') {
                const area = text(q.area, 'a drafts folder');
                if (!area) throw new Error('Choose a drafts folder first.');
                return send(200, listDrafts(home(area)));
            }
            if (url === '/@revival/mkdir')
                return send(200, { path: makeFolder(text(q.parent, 'a folder'), text(q.name, 'a name')) });
            if (url === '/@revival/write') {
                if (q.text !== null && typeof q.text !== 'string') throw new Error('Give the text to write.');
                if (q.was !== undefined && q.was !== null && typeof q.was !== 'string')
                    throw new Error('Give the text it replaces.');
                writeModule(openFolder(q.folder), text(q.file, 'a file'), q.text, q.was);
                return send(200, {});
            }
            if (url === '/@revival/ping') return send(200, await ping());
            const cids = (v: unknown): string[] => {
                if (!Array.isArray(v) || v.some((c) => typeof c !== 'string')) throw new Error('Give CIDs.');
                return v as string[];
            };
            if (url === '/@revival/node') return send(200, await status(cids(q.also ?? []), signal));
            if (url === '/@revival/get') {
                // Only once there is something to say: until then it can still fail as a whole.
                const say = (got: Got) => {
                    if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson' });
                    res.write(`${JSON.stringify(got)}\n`);
                };
                await getPackages(cids(q.cids), say, signal);
                return res.end();
            }
            if (url === '/@revival/pin') return send(200, await pin(text(q.cid, 'a CID'), signal));
            if (url === '/@revival/unpin') {
                await unpin(text(q.cid, 'a CID'), signal);
                return send(200, {});
            }
            const deps = (): string[] => {
                if (!Array.isArray(q.deps) || q.deps.some((d) => typeof d !== 'string'))
                    throw new Error('Give what it depends on.');
                return q.deps as string[];
            };
            if (url === '/@revival/create') {
                const dir = await createDraft(
                    home(text(q.area, 'a drafts folder')),
                    text(q.name, 'a name'),
                    deps(),
                    signal,
                );
                return send(200, read(dir));
            }
            if (url === '/@revival/deps') {
                const dir = openFolder(q.folder);
                await setDeps(dir, deps(), signal);
                return send(200, read(dir));
            }
            if (url === '/@revival/pack') return send(200, await packDraft(openFolder(q.folder), signal));
            if (url === '/@revival/unpack') {
                const dir = await unpackDraft(
                    text(q.cid, 'a CID'),
                    home(text(q.area, 'a drafts folder')),
                    text(q.name, 'a name'),
                    signal,
                );
                return send(200, read(dir));
            }
            if (url === '/@revival/rebase') {
                res.statusCode = 200;
                res.setHeader('content-type', 'application/x-ndjson');
                const say = (e: RebaseEvent) => res.write(`${JSON.stringify(e)}\n`);
                try {
                    await rebase(
                        text(q.root, 'a root'),
                        text(q.from, 'a package'),
                        text(q.to, 'a package'),
                        say,
                        signal,
                    );
                } catch (e) {
                    say({ k: 'error', message: (e as Error).message });
                }
                return res.end();
            }
            send(404, { error: `Revival can't answer ${url}` });
        } catch (e) {
            if (res.headersSent) return res.end(); // the page is gone
            if (e instanceof WriteConflict)
                return send(409, { error: e.message, conflict: { file: e.file, now: e.now } });
            send(400, { error: (e as Error).message, ...(e instanceof NoFolder && { gone: true }) });
        }
    }

    return {
        name: 'revival-host',
        // Vite lets any page on localhost or *.localhost read its answers, which is every page the user's IPFS node
        // serves. Revival's own page needs no such permission.
        config: () => ({ server: { cors: false }, preview: { cors: false } }),
        configureServer: (server) => void server.middlewares.use(answer),
        configurePreviewServer: (server) => void server.middlewares.use(answer),
    };
}
