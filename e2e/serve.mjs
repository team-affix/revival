// What the browser tests run Revival on: the built app on the preview server, with a real IPFS node of its own that
// holds the packages in test/fixtures/. Your own node is never found.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasKubo, startKubo } from '../scripts/kubo.mjs';
import { putPackages } from '../test/fixtures/node.mjs';

const port = process.argv[2] ?? '4174';
if (!hasKubo()) throw new Error('The browser tests need Kubo: set IPFS_BIN, or have ipfs on the PATH.');
const node = await startKubo();
await putPackages(node);
const { env } = node;
// A home folder of its own, empty, where the folder picker starts: the tests make their folders in it
// (e2e/fixtures.ts), and click their way to them.
const home = path.join(os.tmpdir(), 'revival-e2e-home');
fs.rmSync(home, { recursive: true, force: true });
fs.mkdirSync(home);
env.HOME = env.USERPROFILE = home;

// Vite itself, not through npx, so that stopping this stops it too.
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const server = spawn(process.execPath, [vite, 'preview', '--port', port, '--strictPort'], { env, stdio: 'inherit' });
const stop = async () => {
    server.kill();
    await node.stop();
    process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', stop);
