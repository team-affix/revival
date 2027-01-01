// Puts the packages in test/fixtures/packages/ in a test's own IPFS node, each under the CID its folder is named by.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Kubo } from '@team-affix/dpm';
import { pack } from '@team-affix/dpm/client';

const PACKAGES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'packages');

/**
 * Every one of them, into `node` (scripts/kubo.mjs). Those another of them depends on aren't pinned: they are in the
 * node, as what `dpm pack` was told of a package's dependencies is.
 */
export async function putPackages({ api, ipfs }) {
    const kubo = new Kubo(api);
    const used = new Set();
    const all = fs.readdirSync(PACKAGES);
    for (const cid of all) {
        const dir = path.join(PACKAGES, cid);
        const got = await pack(dir, kubo);
        if (got !== cid) throw new Error(`${dir} packed as ${got}`);
        for (const d of JSON.parse(fs.readFileSync(path.join(dir, 'dpm.json'), 'utf8')).deps) used.add(d);
    }
    for (const cid of used) ipfs('pin', 'rm', cid);
    return all;
}
