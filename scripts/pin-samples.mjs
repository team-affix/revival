#!/usr/bin/env node
// Adds the sample packages to an IPFS node, pinned (`dpm pack` on each), so that drafts can depend on them, be made
// from them, and be rebased. Each gets the CID it has in samples/: DPM gives the same files the same CID.
//
//   npm run samples:pin      into the node the dpm command talks to (`dpm node`): normally your own
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ClientConfig, pack } from '@team-affix/dpm/client';

const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'samples');
const folders = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).map((n) => [n, path.join(dir, n)]) : []);

/** Packs every sample package into `kubo`: the ones installed in the sample sets, and the pinned ones. */
export async function pinSamples(kubo) {
    const dirs = new Map([
        ...fs
            .readdirSync(path.join(SAMPLES, 'sets'))
            .flatMap((set) => folders(path.join(SAMPLES, 'sets', set, 'deps'))),
        ...folders(path.join(SAMPLES, 'pinned')),
    ]);
    for (const [cid, dir] of dirs) {
        const got = await pack(dir, kubo);
        if (got !== cid) throw new Error(`${dir} packed as ${got}, not ${cid}`);
    }
    return [...dirs.keys()];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const kubo = ClientConfig.load().kubo();
    const cids = await pinSamples(kubo);
    console.log(`pinned ${cids.length} sample packages in the node at ${kubo.api}:\n${cids.join('\n')}`);
}
