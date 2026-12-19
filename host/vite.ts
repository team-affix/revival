// A Vite plugin that gives the app the package folders on disk, as the module 'virtual:revival/library'. They are
// read when the app is served or built. While it is served, a change to any of them, or to revival.json, reloads
// the page.
import path from 'node:path';
import type { Plugin } from 'vite';
import { readLibrary, readOpened } from './disk';

const ID = 'virtual:revival/library';
const RESOLVED = `\0${ID}`;

/** `config`: a revival.json, saying which folders to open and, if anywhere, where pinned packages are. */
export function library(config: string): Plugin {
    const file = path.resolve(config);
    const dirs = () => {
        const { open, pinned } = readOpened(file);
        return pinned ? [...open, pinned] : open;
    };
    const inside = (f: string) =>
        path.resolve(f) === file || dirs().some((d) => path.resolve(f).startsWith(d + path.sep));
    return {
        name: 'revival-library',
        resolveId: (id) => (id === ID ? RESOLVED : undefined),
        load(id) {
            if (id !== RESOLVED) return undefined;
            this.addWatchFile(file);
            return `export default ${JSON.stringify(readLibrary(readOpened(file)))};`;
        },
        configureServer(server) {
            server.watcher.add([file, ...dirs()]);
            const changed = (file: string) => {
                if (!inside(file)) return;
                const m = server.moduleGraph.getModuleById(RESOLVED);
                if (m) server.moduleGraph.invalidateModule(m);
                server.ws.send({ type: 'full-reload' });
            };
            for (const event of ['add', 'change', 'unlink', 'addDir', 'unlinkDir'] as const)
                server.watcher.on(event, changed);
        },
    };
}
