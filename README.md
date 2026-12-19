# Revival

Revival is an app for keeping your beliefs as [Unilog](https://github.com/team-affix/unilog) packages: stating
them, seeing what follows from them, and arguing with other people's, shared through
[DPM](https://github.com/team-affix/dpm). It has no AI built in, and nothing in it filters or ranks beliefs.

What version 1 does is in [the design](docs/design/revival-v1.md).

## Where it is

Steps 1 and 3 of the design's delivery plan, in the browser for now:

- **The viewer.** Belief sets side by side as a live graph of theorems, in module circles inside package boxes: each open set's draft (its editable folder) is a dashed box, with arrows to the boxes of the packages it depends on, each drawn once, or as cards; the modules graph (what each module imports) and the packages graph (what each package
  depends on); search by name, symbol or pattern.
- **Reading.** A theorem's proposition laid out as a rule, one antecedent per line, and its proof step by step.
- **Writing.** New and edited theorems, checked by Unilog as they are typed; new modules and packages.
- **Refutations.** A contradiction found in one belief set kept in another, as one implication that rests on no
  axioms.

**What is real:** the folders Revival opens are real DPM projects on disk, in `samples/`, read through DPM's own
library: their `dpm.json` files, the packages `dpm install` put in their `deps/<cid>/`, and real CIDs. Everything
shown (which packages there are, what each depends on, which modules each holds, what each module imports) comes
from those files. Revival watches each folder it opened: save a file there, in any editor, and it shows the change.

**What isn't yet:** Revival doesn't write to disk (edits last in memory, until the folder changes on disk or
Revival is closed), doesn't talk to IPFS (`samples/pinned/` stands in for what your IPFS node holds), and doesn't
run DPM itself. Those come with the desktop app.

## Run it

Requires Node.js 22.12 or later.

```bash
npm ci
npm run dev        # http://localhost:5173
```

Revival starts with nothing open. Type the path of a package folder to open it, or press **Open the samples**.
Open as many folders as you like: each opens as a belief set, beside the others.

Revival keeps nothing between runs, and has no settings file. What you open lives in memory until you close it or
Revival (the width of the side panel is the one thing the browser remembers). The page asks the server it runs on
to read folders from disk, so it needs `npm run dev` (or `npm run build` then `npx vite preview`): in the desktop
app, its main process will do this, with a folder picker.

## Your own folders

A folder Revival opens is a DPM project (`dpm init` makes one), with its dependencies installed (`dpm install`).
Until Revival writes to disk, write your modules (`<Namespace>/<Module>.ul`) in your editor: Revival shows each
save as you make it.

## The samples

`samples/` holds real DPM packages, made with Kubo and the `dpm` command:

| Path | What it is |
| --- | --- |
| `samples/sets/<folder>/` | The folders **Open the samples** opens: each a DPM project (`dpm.json`, `unilog.json`, its modules), with its dependencies installed by `dpm install` in `deps/<cid>/`. |
| `samples/pinned/<cid>/` | Packages on this computer that no open folder depends on. They stand in for what your IPFS node holds. |
| `samples/sources/<label>/` | The published packages' own folders, before `dpm pack`. The label is only a folder name: a package has no name, and Revival never reads these. |
| `samples/make.json` | Which package depends on which, by label, for the script below. |

A package can hold any number of modules, and the samples have both kinds:

| Package (label) | Its modules |
| --- | --- |
| `logic` | `Logic.Prelude`, `Logic.Quantifiers` (which imports `Logic.Prelude`, in the same package) |
| `ethics-cases` | `Ethics.MurdererAtTheDoor`, `Ethics.Trolley` |
| `arithmetic` (pinned) | `Arithmetic.Peano`, `Arithmetic.Order` |
| `ethics-core`, `kant`, `mill` | one each: `Ethics.Core`, `Ethics.Kant`, `Ethics.Mill` |
| `my-beliefs` (a folder) | `Heron7f3a.Beliefs`, `Heron7f3a.Trolley` |
| `kant-vs-mill` (a folder) | `Debate.Clash` |

Depending on a package puts all of its modules in the set, whichever of them are imported: my-beliefs depends
on `logic` and imports neither of its modules, yet both are in its set; kant-vs-mill holds `Ethics.Trolley`,
though only `Ethics.MurdererAtTheDoor` is imported.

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
| `host/` | What runs in Node: reading package folders from disk through DPM's library (`host/disk.ts`), and the Vite plugin that answers the page's questions about the disk and says when an opened folder changes (`host/vite.ts`). The desktop app's main process will do the same. |
| `src/host.ts` | The page's side of that: open a folder by its path, open the samples, hear about changes. |
| `src/model/` | Packages, a theorem's place in its file, and refutations. No page code. |
| `src/ui/app.ts` | The window: belief sets, the graphs, the side panel, the forms, search, and opening folders. |
| `src/ui/graph.ts` | The force-directed graph, in SVG, with no library. |
| `src/ui/words.ts` | Propositions in words, laid out as rules, and proofs step by step. |
| `src/style.css` | All the styles. |
| `samples/` | Real DPM packages to open (above). `scripts/make-samples.mjs` makes them. |
| `test/`, `e2e/` | Unit tests and browser tests. |

Unilog and DPM are dependencies, from their GitHub releases. Unilog also runs in the page, where it reads files
through small stand-ins for Node's `fs` and `path` (`src/unilog/fs.ts`, `src/unilog/path.ts`). DPM's library uses
Node and runs only in `host/`: the page is given what it read.
