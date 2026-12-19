#!/usr/bin/env node
// Makes the samples real DPM packages, with real CIDs, the way a user would: with Kubo and the dpm command.
//
//   1. Packs each package in samples/sources/, dependencies first (`dpm pack`), after writing its dpm.json with
//      the CIDs of what it depends on, and its unilog.json.
//   2. In each belief set in samples/sets/, writes dpm.json and unilog.json, then runs `dpm install`, which fetches
//      the whole tree into deps/<cid>/.
//   3. Gets each package in "pinned" into samples/pinned/<cid>/ (`ipfs get`): it stands in for what your IPFS node
//      holds, until Revival talks to Kubo itself.
//   4. Checks each set with `unilog check`.
//
// Which package depends on which is in samples/make.json. Needs Kubo: $IPFS_BIN, or ipfs on the PATH. It runs its
// own offline node in a temporary folder, so nothing leaves this computer and your own node is not touched.
//
//   node scripts/make-samples.mjs
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLES = path.join(ROOT, 'samples');
const IPFS = process.env.IPFS_BIN ?? 'ipfs';
const DPM = path.join(ROOT, 'node_modules', '.bin', 'dpm');
const UNILOG = path.join(ROOT, 'node_modules', '.bin', 'unilog');
const plan = JSON.parse(fs.readFileSync(path.join(SAMPLES, 'make.json'), 'utf8'));

const freePort = () =>
    new Promise((resolve, reject) => {
        const s = net.createServer().listen(0, '127.0.0.1', () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
        s.on('error', reject);
    });

/** The folders directly in a package that hold Unilog modules: the ones `unilog check` checks. */
const ownFolders = (dir) =>
    fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name !== 'deps' && !e.name.startsWith('.'))
        .map((e) => e.name)
        .sort();

function writeConfig(dir, deps) {
    fs.writeFileSync(path.join(dir, 'dpm.json'), JSON.stringify({ deps: [...deps].sort() }, null, 4) + '\n');
    const roots = deps.length ? ['.', 'deps/*'] : ['.'];
    fs.writeFileSync(path.join(dir, 'unilog.json'), JSON.stringify({ roots, check: ownFolders(dir) }, null, 4) + '\n');
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'revival-samples-'));
const env = { ...process.env, IPFS_PATH: path.join(home, 'ipfs'), DPM_HOME: path.join(home, 'dpm') };
const port = await freePort();
env.DPM_KUBO_API = `http://127.0.0.1:${port}`;
const ipfs = (...args) => execFileSync(IPFS, args, { env, encoding: 'utf8' }).trim();
const dpm = (dir, ...args) => execFileSync(DPM, args, { cwd: dir, env, encoding: 'utf8' }).trim();

ipfs('init', '--profile=test,unixfs-v1-2025');
ipfs('config', 'Addresses.API', `/ip4/127.0.0.1/tcp/${port}`);
const daemon = spawn(IPFS, ['daemon', '--offline'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
try {
    await new Promise((resolve, reject) => {
        daemon.once('exit', (code) => reject(new Error(`ipfs daemon stopped (${code})`)));
        daemon.stdout.on('data', (b) => String(b).includes('Daemon is ready') && resolve());
    });

    // 1. Packages, each after what it depends on.
    const cids = {};
    const pack = (label) => {
        if (cids[label]) return cids[label];
        const deps = plan.packages[label].map(pack);
        const dir = path.join(SAMPLES, 'sources', label);
        writeConfig(dir, deps);
        cids[label] = dpm(dir, 'pack');
        console.log(`${cids[label]}  ${label}`);
        return cids[label];
    };
    Object.keys(plan.packages).forEach(pack);

    // 2. Belief sets, with their dependencies installed.
    for (const [set, labels] of Object.entries(plan.sets)) {
        const dir = path.join(SAMPLES, 'sets', set);
        fs.rmSync(path.join(dir, 'deps'), { recursive: true, force: true });
        writeConfig(dir, labels.map(pack));
        dpm(dir, 'install');
        console.log(`installed ${set}: ${fs.readdirSync(path.join(dir, 'deps')).length} packages in deps/`);
    }

    // 3. Pinned packages.
    const pinned = path.join(SAMPLES, 'pinned');
    fs.rmSync(pinned, { recursive: true, force: true });
    fs.mkdirSync(pinned);
    for (const label of plan.pinned) ipfs('get', cids[label], '-o', path.join(pinned, cids[label]));
    console.log(`pinned: ${plan.pinned.length} packages`);
} finally {
    const stopped = new Promise((resolve) => daemon.once('exit', resolve));
    try {
        ipfs('shutdown');
    } catch {
        daemon.kill();
    }
    await stopped;
    fs.rmSync(home, { recursive: true, force: true });
}

// 4. Every set checks.
for (const set of Object.keys(plan.sets))
    console.log(
        `${set}: ${execFileSync(UNILOG, ['check', path.join(SAMPLES, 'sets', set)], { encoding: 'utf8' }).trim()}`,
    );
