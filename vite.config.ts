import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { library } from './host/vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
    // Relative asset paths, so the built app opens from any folder (and, later, from the desktop app's files).
    base: './',
    // The package folders the app opens, as a revival.json lists them: read from disk, through DPM. Yours, with
    // REVIVAL_CONFIG=path/to/revival.json; otherwise the samples'.
    plugins: [library(process.env.REVIVAL_CONFIG ?? here('samples/revival.json'))],
    resolve: {
        // Unilog reads files through Node's fs and path. In the browser it is given its files from memory
        // instead, so these two are small stand-ins.
        alias: { fs: here('src/unilog/fs.ts'), path: here('src/unilog/path.ts') },
    },
    build: { target: 'es2022' },
    test: { include: ['test/**/*.test.ts'] },
});
