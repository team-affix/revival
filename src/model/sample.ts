// The sample Revival opens with: Unilog's examples, as packages. The CIDs are made up.
import type { Files, Library, Published } from './packages';

// Each package is a folder under sample/, as DPM would lay it out.
const sources = import.meta.glob<string>('/sample/**/*.ul', { query: '?raw', import: 'default', eager: true });

function filesOf(name: string): Files {
    const prefix = `/sample/${name}/`;
    const files: Files = {};
    for (const [path, text] of Object.entries(sources))
        if (path.startsWith(prefix)) files[path.slice(prefix.length)] = text;
    return files;
}

const published = (name: string, cid: string, deps: string[], pinned = false): Published => ({
    name,
    cid,
    deps,
    pinned,
    files: filesOf(name),
});

export const sample: Library = {
    folders: [
        {
            name: 'my-beliefs',
            namespace: 'Heron7f3a',
            deps: ['kant', 'murderer-at-the-door', 'logic-prelude'],
            files: filesOf('my-beliefs'),
        },
        {
            name: 'kant-vs-mill',
            namespace: 'Debate',
            deps: ['ethics-core', 'kant', 'mill', 'murderer-at-the-door'],
            files: filesOf('kant-vs-mill'),
        },
    ],
    packages: [
        published('ethics-core', 'bafybeigc0re7eth1cs', []),
        published('kant', 'bafybeik4ntl1ng1swr0ng', ['ethics-core']),
        published('murderer-at-the-door', 'bafybeimurd3r4tthed00r', []),
        published('logic-prelude', 'bafybeil0g1cpr3lud3', []),
        published('mill', 'bafybeim1llut1l1ty', ['ethics-core'], true),
        published('peano', 'bafybeip34n0ar1thm', [], true),
        published('quantifiers', 'bafybeiqu4nt1f1ers', ['logic-prelude'], true),
    ],
};
