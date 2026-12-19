import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { host } from './host/vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
    // Relative asset paths, so the built app opens from any folder (and, later, from the desktop app's files).
    base: './',
    // Reads package folders from disk, through DPM, when the page asks; and the samples, when it asks for them.
    plugins: [
        host({
            open: [here('samples/sets/my-beliefs'), here('samples/sets/kant-vs-mill')],
            pinned: here('samples/pinned'),
        }),
    ],
    resolve: {
        // Unilog reads files through Node's fs and path. In the browser it is given its files from memory
        // instead, so these two are small stand-ins.
        alias: { fs: here('src/unilog/fs.ts'), path: here('src/unilog/path.ts') },
    },
    build: { target: 'es2022' },
    test: { include: ['test/**/*.test.ts'] },
});
