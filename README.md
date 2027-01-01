<img src="public/logo.svg" width="96" alt="">

# Revival

Revival is an app for writing your beliefs as [Unilog](https://github.com/team-affix/unilog) packages: stating
them, seeing what follows from them, and arguing with other people's, shared through
[DPM](https://github.com/team-affix/dpm). It has no AI built in, and nothing in it filters or ranks beliefs.

What version 1 does is in [the design](docs/design/revival-v1.md).

## Where it is

Steps 1 and 3 of the design's delivery plan, and most of step 5, in the browser for now:

- **The first screen.** Only while there is nothing to put on the map, Revival says what it is for and what there is to
  go on with: **New draft**, **Open a draft folder…**, **Open the samples**, and the packages pinned in your IPFS
  node, or why none show.
- **The map.** Everything on one page: every package you look at is a box, with its modules as boxes inside it, and
  their theorems inside those. A closed box says how much it holds, and opens where it is. Lines show what depends on
  what: between packages, modules and theorems, as far as they are open. Revival
  opens on it, with every draft it knows and every package your node has. On a
  phone, the tree and the map are two tabs.
- **The tree,** on the left: every draft and package, the modules in each, and the theorems in those. `Ethics.Core` is
  under `Ethics`, when its package has that module. One filter finds packages by nickname or CID, modules and theorems by
  name. A click shows the same pop-up as on the map.
- **Creating.** Right-click a module, in the tree or on the map, for **Create theorem under this** and **Create module
  under this**; a draft has the second. Right-click where there is nothing for **New draft**, **Open a draft folder…** and
  **Open the samples**. A long press does the same, and so do the Menu key and Shift+F10.
- **Comparing.** From the pop-up of a module that several packages hold: each of them is lit up on the map, and a
  panel says how they differ: what each adds, lacks or states differently.
- **Search.** Start typing anywhere, or click the magnifying glass in the header: the search opens over the header. It
  finds everything, by name, symbol or pattern: the open sets, the drafts in your drafts folder by name, and every
  package pinned in your IPFS node, with nothing open too. Up and down go through the results, Enter goes to
  one (the first, if none is chosen), Escape closes it, and Ctrl+K opens it too. Paste the CID of a
  package you don't have, and Revival offers to get it through your node, to look at: that doesn't pin it.
- **Reading.** A click on a theorem shows it in a plain sentence, and under that its proposition, proof and name
  exactly as Unilog has them; under More, the proposition laid out as a rule, one antecedent per line, and the proof step
  by step. Shift (or ctrl, or cmd) and a click, or shift and a drag to draw a box, selects several theorems at once,
  each with its own pop-up.
- **Modules.** Every module of the open sets and of the packages in your node. Looking at one gets what it needs and
  doesn't have, through your node. A draft's module can be deleted, with its file, unless another imports it.
  When a draft's `unilog.json` has the `unilog` command look for its modules elsewhere than Revival does, the map says
  so.
- **Packages.** **Pin** pins a package in your IPFS node, with everything it depends on; **Unpin** unpins that
  package alone, and what it depends on stays pinned. A package can have a nickname, which shows wherever the package does: only
  this browser has it, and it is never written in the package, in the node or on disk.
- **Writing.** New and edited theorems, checked by Unilog as they are typed, and new modules: each written to
  the folder on disk. A theorem or module you have started writing is there again, as you left it, when you come back
  to it: only **Cancel** throws it away. Until it is saved it lives in the window alone, so the browser asks before you
  close or reload it.
- **Drafts and packages.** A new draft (a package folder of your own) in your drafts folder; what a draft depends
  on; **Pack** (`dpm pack`), which puts it in your IPFS node as a package other drafts can depend on, if it checks; and **Unpack** on any package (`dpm unpack`), to make a new package from an old one.
- **Rebase.** Swap a package in another package's tree for a different one: every package in between is rebuilt
  with the new one, from the bottom up, each checked by Unilog before it is packed. The first that doesn't check
  stops the rebase.
- **Refutations.** A contradiction found in one draft added to another, as one implication that rests on no
  axioms.

**Revival is a viewer over the file system.** What it shows is what is on disk, with one exception: a module that stops
checking, halfway through an edit in another editor, say, is shown as it was when it last did, and a banner says what
is wrong with it. Every change it makes (a theorem, a module, a draft's dependencies) is written to the folder,
which Revival then reads again; and since it watches every folder it opened, a file saved in any other editor
shows the same way. If a file changed just before Revival writes to it, Revival makes its change to what the file holds
now and checks that; where both changed the same thing, it writes nothing, says so, and keeps what you typed. A change
is refused only for a problem it causes: one that was there already, in another module, doesn't stop it. The folders are real DPM projects, read through DPM's own library: their `dpm.json` files, the
packages `dpm install` put in their `deps/<cid>/`, and real CIDs.

**IPFS:** Revival talks to the Kubo node the `dpm` command talks to (`dpm node`, normally `ipfs daemon` on this
computer). The DPM packages pinned in it, and what they depend on as far as it has it, are listed beside the ones installed
in open folders. Pinning, packing,
drafts made from packages, drafts with dependencies and rebasing need it; viewing and writing don't, and Revival
says when no node answers. The footer shows whether it does, and where it is, checked every few seconds.

## Run it

Requires Node.js 22.12 or later.

```bash
npm ci
npm run dev        # http://localhost:5173
```

Revival opens on the map: every draft in your drafts folder or opened before, and every package pinned in your node, each a
closed box (one draft alone is opened). Opening it only reads. For anything else, right-click where there is
nothing, in the tree or on the map: **Open a draft folder…** to choose one in the folder picker (draft folders are marked
draft), **Open the samples**, or **New draft**. Open as many folders as you like: each is a
draft, beside the others. You never type a path: every folder, the drafts folder too, is chosen in the
folder picker, which starts in your home folder and can make a new folder.

**Close the draft** takes a draft off the map, and it stays off until you open it again. Its files stay as they are.

Revival has no settings file. The browser remembers your drafts folder (where **New draft** and **Unpack**
make folders), the drafts you opened, closed and used last, and the nicknames you give
packages. It remembers them for the address Revival is at, port included: at another, they aren't
there. The page asks the server it runs on to read and write folders, and to talk to your IPFS
node, and to list drafts and the folders the folder picker shows, so it needs `npm run dev` (or `npm run build` then
`npx vite preview`): in the desktop app, its main process will do this.

## Your own folders

A folder Revival opens is a DPM project (`dpm init` makes one), with its dependencies installed (`dpm install`).
**New draft** makes one for you, in your drafts folder. A new draft has no modules yet: right-click it, and
**Create module under this** makes one, named as you like. Write in Revival or in your editor (module `A.B` is the file `A/B.ul`): either way, it is the
files on disk. Revival keeps the draft's `unilog.json` listing its modules, so that `unilog check` checks them.

A draft becomes a package when you **Pack** it: its CID is what others depend on, and the draft stays open to keep
working in. To change a package, yours or anyone's, **Unpack** (`dpm unpack <cid>` in an empty
folder, then `dpm install`), change the draft, and pack it: a new package, with a new CID. To make a package
that depends on the old one use the new one instead, **Rebase** it, from its pop-up: choose the package to
swap out and what to swap it for. Each package in between is rebuilt and packed, so the rebase leaves new
packages in your node even if it stops partway: those are the ones that checked.

## The samples

`samples/` holds real DPM packages, made with Kubo and the `dpm` command:

| Path | What it is |
| --- | --- |
| `samples/sets/<folder>/` | The folders **Open the samples** opens: each a DPM project (`dpm.json`, `unilog.json`, its modules), with its dependencies installed by `dpm install` in `deps/<cid>/`. |
| `samples/pinned/<cid>/` | Packages that no sample folder depends on. With no IPFS node, they stand in for what one would hold. |
| `samples/sources/<label>/` | The published packages' own folders, before `dpm pack`. The label is only a folder name: a package has no name, and Revival never reads these. |
| `samples/make.json` | Which package depends on which, by label, for the script below. |

A package can hold any number of modules, and the samples have both kinds:

| Package (label) | Its modules |
| --- | --- |
| `logic` | `Logic.Prelude`, `Logic.Quantifiers` (which imports `Logic.Prelude`, in the same package) |
| `ethics-cases` | `Ethics.MurdererAtTheDoor`, `Ethics.Trolley` |
| `arithmetic` (pinned) | `Arithmetic.Peano`, `Arithmetic.Order` |
| `ethics-core`, `kant`, `mill` | one each: `Ethics.Core`, `Ethics.Kant`, `Ethics.Mill` |
| `my-beliefs` (a folder) | `Beliefs`, `Trolley` |
| `kant-vs-mill` (a folder) | `Debate.Clash` |

Depending on a package puts all of its modules in the set, whichever of them are imported: my-beliefs depends
on `logic` and imports neither of its modules, yet both are in its set; kant-vs-mill holds `Ethics.Trolley`,
though only `Ethics.MurdererAtTheDoor` is imported.

**Open the samples** opens a fresh copy of each folder in `samples/sets/`, in your system's temporary folder:
changing them never changes Revival's own. To pack them, make drafts from the sample packages, or rebase them, put
the sample packages in your IPFS node first (each gets the CID it has here):

```bash
npm run samples:pin      # dpm pack on each sample package, into the node dpm talks to
```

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

`npm run e2e` needs Playwright's Chromium once: `npx playwright install chromium`. With Kubo installed
(`$IPFS_BIN`, or `ipfs` on the PATH), it runs an offline IPFS node of its own holding the sample packages, and
tests packing, drafts made from packages and rebasing too; without Kubo, those tests are skipped.

## How it is built

TypeScript, built with Vite, with no UI framework: each part of the page is drawn from HTML strings, and the
layout is plain CSS. What is clicked shows in a pop-up beside it, placed by `src/shell/popups.ts`, or in a sheet along the
bottom of a phone's screen.

| Path | What it is |
| --- | --- |
| `src/unilog/` | Unilog as Revival uses it: loading a package's files from memory, proofs step by step, search. |
| `host/` | What runs in Node: reading and writing package folders through DPM's library (`host/disk.ts`); the IPFS node, through DPM: new drafts, dependencies, packing, unpacking and rebasing, with Unilog checking each rebuilt package (`host/node.ts`); and the Vite plugin that answers the page and says when an opened folder changes (`host/vite.ts`). The desktop app's main process will do the same. |
| `src/host.ts` | The page's side of that. |
| `src/model/` | Packages, modules, a theorem's place in its file and changes to it, what a change breaks, and refutations. No page code. |
| `src/session/` | What Revival has open, in memory: loading it with Unilog, checking and saving changes, the IPFS node's packages, and search. No page code. |
| `src/shell/` | The window: clicks and keys, where the pop-ups go, opening folders, the folder picker, search results and the footer. |
| `src/map/` | The map, with the tree, the menu of a right-click and the comparison of a module in several packages. `types.ts` says what its parts tell each other. |
| `src/theorems/`, `src/modules/`, `src/packages/` | What is known of each, its pop-up and its forms. |
| `src/ui/words.ts` | Propositions in words, laid out as rules, and proofs step by step. |
| `src/style.css`, `src/styles/` | The styles, one file for each part of the window. |
| `public/` | The logo, as SVG and as a PNG with a transparent background: ⊥ as the ground and stem of a sprout, its leaves an ∨, with ∴ in bloom. |
| `samples/` | Real DPM packages to open (above). `scripts/make-samples.mjs` makes them; `scripts/pin-samples.mjs` puts them in an IPFS node. |
| `test/`, `e2e/` | Unit tests and browser tests. |

Unilog and DPM are dependencies, from their GitHub releases. Unilog also runs in the page, where it reads files
through small stand-ins for Node's `fs` and `path` (`src/unilog/fs.ts`, `src/unilog/path.ts`). DPM's library uses
Node and runs only in `host/`: the page is given what it read.
