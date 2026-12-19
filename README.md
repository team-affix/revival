# Revival

Revival is an app for keeping your beliefs as [Unilog](https://github.com/team-affix/unilog) packages: stating
them, seeing what follows from them, and arguing with other people's, shared through
[DPM](https://github.com/team-affix/dpm). It has no AI built in, and nothing in it filters or ranks beliefs.

What version 1 does is in [the design](docs/design/revival-v1.md).

## Where it is

Steps 1 and 3 of the design's delivery plan, in the browser for now:

- **The viewer.** Belief sets side by side as a live graph of theorems, nested in module circles, or as cards;
  the packages graph; search by name, symbol or pattern.
- **Reading.** A theorem's proposition laid out as a rule, one antecedent per line, and its proof step by step.
- **Writing.** New and edited theorems, checked by Unilog as they are typed; new modules and packages.
- **Refutations.** A contradiction found in one belief set kept in another, as one implication that rests on no
  axioms.

The packages are samples from Unilog's examples, with made-up CIDs, and changes are kept in the browser.
Reading and writing package folders on disk, and DPM, come with the desktop app.

## Run it

Requires Node.js 22.12 or later.

```bash
npm ci
npm run dev        # http://localhost:5173, reloading as you edit
npm run build      # the app, built into dist/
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
| `src/model/` | Packages, the sample, a theorem's place in its file, and refutations. No page code. |
| `src/ui/app.ts` | The window: belief sets, the graphs, the side panel, the forms, search, and what is kept. |
| `src/ui/graph.ts` | The force-directed graph, in SVG, with no library. |
| `src/ui/words.ts` | Propositions in words, laid out as rules, and proofs step by step. |
| `src/style.css` | All the styles. |
| `sample/` | The sample packages, one folder each, as DPM lays them out. |
| `test/`, `e2e/` | Unit tests and browser tests. |

Unilog is a dependency, from its GitHub release. In the browser it reads files through small stand-ins for
Node's `fs` and `path` (`src/unilog/fs.ts`, `src/unilog/path.ts`).
