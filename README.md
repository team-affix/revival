# Revival

Revival is an app for keeping your beliefs as [Unilog](https://github.com/team-affix/unilog) packages: stating
them, seeing what follows from them, and arguing with other people's, shared through
[DPM](https://github.com/team-affix/dpm). It has no AI built in, and nothing in it filters or ranks beliefs.

What version 1 does is in [the design](docs/design/revival-v1.md).

## Where it is

Steps 1 and 3 of the design's delivery plan, in the browser for now:

- **The viewer.** Belief sets side by side as a live graph of theorems, in module circles inside package
  circles, or as cards; the modules graph (what each module imports) and the packages graph (what each package
  depends on); search by name, symbol or pattern.
- **Reading.** A theorem's proposition laid out as a rule, one antecedent per line, and its proof step by step.
- **Writing.** New and edited theorems, checked by Unilog as they are typed; new modules and packages.
- **Refutations.** A contradiction found in one belief set kept in another, as one implication that rests on no
  axioms.

**What is real:** the folders Revival opens are real DPM projects on disk, in `samples/`, read through DPM's own
library: their `dpm.json` files, the packages `dpm install` put in their `deps/<cid>/`, and real CIDs. Everything
shown (which packages there are, what each depends on, which modules each holds, what each module imports) comes
from those files. While `npm run dev` runs, saving a file there reloads the page with it.

**What isn't yet:** Revival doesn't write to disk (edits are kept in the browser, until a file on disk changes),
doesn't talk to IPFS (it opens the folders `samples/revival.json` lists, and `samples/pinned/` stands in for what
your IPFS node holds), and doesn't run DPM itself. Those come with the desktop app.

## Run it

Requires Node.js 22.12 or later.

```bash
npm ci
npm run dev        # http://localhost:5173, reloading as you edit the code or the sample folders
npm run build      # the app, built into dist/, with the sample folders read into it
```

## Your own folders

By default Revival opens the samples. To open your own package folders instead, write a `revival.json` that lists
them, and start Revival with `REVIVAL_CONFIG` set to it:

```json
{ "open": ["beliefs", "../elsewhere/debate"] }
```

```bash
REVIVAL_CONFIG=~/revival/revival.json npm run dev          # PowerShell: $env:REVIVAL_CONFIG="..."; npm run dev
```

- `open`: the folders to open, side by side, the first one in front. Paths are relative to the `revival.json`.
  Each must be a DPM project (`dpm init` makes one), with its dependencies installed (`dpm install`).
- `pinned` (optional): a folder of packages that no open folder depends on, each in a folder named by its CID,
  to browse. Leave it out for none.

Until Revival writes to disk, write your modules (`<Namespace>/<Module>.ul`) in your editor: Revival shows each
save as you make it.

## The samples

`samples/` holds real DPM packages, made with Kubo and the `dpm` command:

| Path | What it is |
| --- | --- |
| `samples/revival.json` | Which folders Revival opens, in order, and where pinned packages are. |
| `samples/sets/<folder>/` | The folders Revival opens: each a DPM project (`dpm.json`, `unilog.json`, its modules), with its dependencies installed by `dpm install` in `deps/<cid>/`. |
| `samples/pinned/<cid>/` | Packages on this computer that no open folder depends on. They stand in for what your IPFS node holds. |
| `samples/sources/<label>/` | The published packages' own folders, before `dpm pack`. The label is only a folder name: a package has no name, and Revival never reads these. |
| `samples/make.json` | Which package depends on which, by label, for the script below. |

To change a published package, edit it in `samples/sources/`, then make the samples again. Its CID changes, and
so do the CIDs of everything that depends on it:

```bash
IPFS_BIN=/path/to/ipfs npm run samples   # needs Kubo; runs its own offline node, then checks each set with Unilog
```

## Check it

```bash
npm run typecheck
npm run lint
npm test           # unit tests (Vitest)
npm run e2e        # browser tests (Playwright): builds the app and drives it in Chromium
```

`npm run e2e` needs Playwright's Chromium once: `npx playwright install chromium`.

## How it is built

TypeScript, built with Vite, with no UI framework: each part of the page is drawn from HTML strings, and the
layout (the side panel beside the graph, or above and below it on a narrow window) is plain CSS.

| Path | What it is |
| --- | --- |
| `src/unilog/` | Unilog as Revival uses it: loading a package's files from memory, proofs step by step, search. |
| `host/` | What runs in Node: reading package folders from disk through DPM's library (`host/disk.ts`), and the Vite plugin that gives them to the app (`host/vite.ts`). The desktop app's main process will do the same. |
| `src/model/` | Packages, a theorem's place in its file, and refutations. No page code. |
| `src/ui/app.ts` | The window: belief sets, the graphs, the side panel, the forms, search, and what is kept. |
| `src/ui/graph.ts` | The force-directed graph, in SVG, with no library. |
| `src/ui/words.ts` | Propositions in words, laid out as rules, and proofs step by step. |
| `src/style.css` | All the styles. |
| `samples/` | Real DPM packages to open (above). `scripts/make-samples.mjs` makes them. |
| `test/`, `e2e/` | Unit tests and browser tests. |

Unilog and DPM are dependencies, from their GitHub releases. Unilog also runs in the page, where it reads files
through small stand-ins for Node's `fs` and `path` (`src/unilog/fs.ts`, `src/unilog/path.ts`). DPM's library uses
Node and runs only in `host/`: the page is given what it read.
