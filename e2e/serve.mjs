// What the browser tests run Revival on: the built app on the preview server, with an IPFS node of its own that
// holds the sample packages, when Kubo is installed. Without Kubo the tests that need a node are skipped, and
// Revival is pointed at a port where nothing answers, so it never finds your own node.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort, hasKubo, startKubo } from '../scripts/kubo.mjs';
import { pinSamples } from '../scripts/pin-samples.mjs';

const port = process.argv[2] ?? '4174';
let node = null;
let env = { ...process.env };
if (hasKubo()) {
    node = await startKubo();
    env = node.env;
    const { Kubo } = await import('@team-affix/dpm');
    await pinSamples(new Kubo(node.api));
} else env.DPM_KUBO_API = `http://127.0.0.1:${await freePort()}`;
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
    await node?.stop();
    process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', stop);
