// Loads a draft's tree from test/fixtures/ with Unilog, as Revival does: every module of every package in it.
import fs from 'node:fs';
import path from 'node:path';
import { readFolder } from '../host/disk';
import type { Files, Library } from '../src/model/packages';
import { moduleOfPath } from '../src/model/source';
import { load } from '../src/unilog';

const PACKAGES = 'test/fixtures/packages';
/** The fixtures, as Revival has them once both drafts are open: the packages are what the node would give. */
export const library: Library = {
    folders: ['my-beliefs', 'kant-vs-mill'].map((name) => readFolder(`test/fixtures/drafts/${name}`).folder),
    packages: fs.readdirSync(PACKAGES).map((cid) => {
        const { deps, files } = readFolder(path.join(PACKAGES, cid)).folder;
        return { cid, deps, files };
    }),
};
const all = [
    ...library.folders.map((f) => ({ id: f.name, ...f })),
    ...library.packages.map((p) => ({ id: p.cid, ...p })),
];

/** `root`: a folder's name, or a package's CID. */
export function tree(root: string, extra: Files = {}) {
    const ids: string[] = [];
    const visit = (n: string) => {
        if (ids.includes(n)) return;
        ids.push(n);
        all.find((p) => p.id === n)!.deps.forEach(visit);
    };
    visit(root);
    const files: Files = {};
    for (const n of ids) {
        const own = { ...all.find((p) => p.id === n)!.files, ...(n === root ? extra : {}) };
        for (const [f, t] of Object.entries(own)) files[`/p/${n}/${f}`] = t;
    }
    const L = load(
        files,
        ids.map((n) => `/p/${n}`),
    );
    return { ...L, byKey: new Map(L.decls.map((d) => [d.key, d])) };
}

/** The CID of the package that holds a module: packages have no names, so tests find them by what they hold. */
export const holding = (module: string): string =>
    library.packages.find((p) => Object.keys(p.files).some((f) => moduleOfPath(f) === module))!.cid;
