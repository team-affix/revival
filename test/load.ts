// Loads a sample package's tree with Unilog, as Revival does: every module of every package in it.
import { sample } from '../src/model/sample';
import type { Files } from '../src/model/packages';
import { load } from '../src/unilog';

const all = [...sample.folders, ...sample.packages];

export function tree(root: string, extra: Files = {}) {
    const names: string[] = [];
    const visit = (n: string) => {
        if (names.includes(n)) return;
        names.push(n);
        all.find((p) => p.name === n)!.deps.forEach(visit);
    };
    visit(root);
    const files: Files = {};
    for (const n of names) {
        const own = { ...all.find((p) => p.name === n)!.files, ...(n === root ? extra : {}) };
        for (const [f, t] of Object.entries(own)) files[`/p/${n}/${f}`] = t;
    }
    const L = load(
        files,
        names.map((n) => `/p/${n}`),
    );
    return { ...L, byKey: new Map(L.decls.map((d) => [d.key, d])) };
}
