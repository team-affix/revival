// A Kubo node of its own, for a script or the browser tests: offline unless told otherwise, in a temporary folder, on a free port. Your
// own node is never touched. Needs Kubo: $IPFS_BIN, or ipfs on the PATH.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const IPFS = process.env.IPFS_BIN ?? 'ipfs';

/** Whether Kubo is installed. In CI it has to be: a test that needs it would be skipped, and nobody would know. */
export function hasKubo() {
    try {
        execFileSync(IPFS, ['version'], { stdio: 'ignore' });
        return true;
    } catch (e) {
        if (process.env.CI) throw new Error(`CI needs Kubo, and can't run '${IPFS}'`, { cause: e });
        return false;
    }
}

export const freePort = () =>
    new Promise((resolve, reject) => {
        const s = net.createServer().listen(0, '127.0.0.1', () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
        s.on('error', reject);
    });

/**
 * Starts the node. Gives `env`, for the dpm command and DPM's library to use it (DPM_KUBO_API, and a DPM_HOME of
 * its own), `api`, and `stop()`, which stops it and deletes its folder. `halt()` stops it and keeps its folder, and
 * `start()` starts it again as it was. An `online` one knows no other node, and listens on this computer only:
 * `ipfs swarm connect` connects it to another.
 */
export async function startKubo({ online = false } = {}) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-kubo-'));
    const port = await freePort();
    const env = {
        ...process.env,
        IPFS_PATH: path.join(home, 'ipfs'),
        DPM_HOME: path.join(home, 'dpm'),
        DPM_KUBO_API: `http://127.0.0.1:${port}`,
    };
    const ipfs = (...args) => execFileSync(IPFS, args, { env, encoding: 'utf8' }).trim();
    ipfs('init', '--profile=test,unixfs-v1-2025');
    ipfs('config', 'Addresses.API', `/ip4/127.0.0.1/tcp/${port}`);
    if (online) {
        ipfs('bootstrap', 'rm', '--all');
        ipfs('config', '--json', 'Addresses.Swarm', '["/ip4/127.0.0.1/tcp/0"]');
        ipfs('config', 'Routing.Type', 'none');
    }
    let daemon;
    async function start() {
        daemon = spawn(IPFS, ['daemon', ...(online ? [] : ['--offline'])], {
            env,
            stdio: ['ignore', 'pipe', 'inherit'],
        });
        await new Promise((resolve, reject) => {
            daemon.once('exit', (code) => reject(new Error(`ipfs daemon stopped (${code})`)));
            daemon.stdout.on('data', (b) => String(b).includes('Daemon is ready') && resolve());
        });
    }
    async function halt() {
        if (!daemon) return;
        const stopped = new Promise((resolve) => daemon.once('exit', resolve));
        try {
            ipfs('shutdown');
        } catch {
            daemon.kill();
        }
        await stopped;
        daemon = undefined;
    }
    await start();
    return {
        env,
        api: env.DPM_KUBO_API,
        ipfs,
        start,
        halt,
        async stop() {
            await halt();
            fs.rmSync(home, { recursive: true, force: true });
        },
    };
}
