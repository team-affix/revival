// Revival's window: belief sets side by side in a graph (or as cards), a side panel for what is selected, and
// forms for writing theorems, modules and packages. Everything about a theorem (whether it checks, axiom or
// inference, what it proves, what it rests on) comes from Unilog; this draws it and edits it.
import { refutation } from '../model/refutation';
import type {
    Files,
    Folder,
    FolderList,
    Host,
    NodeLink,
    NodeStatus,
    Opened,
    Package,
    RebaseEvent,
} from '../model/packages';
import { CID_END, shortCid } from '../model/packages';
import {
    appendDecl,
    declText,
    editDistance,
    importsOf,
    moduleOfPath,
    replaceSpan,
    spanOf,
    withImport,
    type Theorem,
} from '../model/source';
import * as Unilog from '../unilog';
import { ForceGraph, type GraphGroup, type GraphLink, type GraphNode, type GroupLink, type Placed } from './graph';
import { $, esc, field } from './html';
import { atomsOf, reading, statement, steps } from './words';

type View = 'beliefs' | 'modules' | 'packages';
type Mode = 'graph' | 'cards';
type Kind = 'all' | 'axiom' | 'inference';
type Scope = { kind: 'all' } | { kind: 'module' | 'package' | 'browse'; name: string };
type FormMode = 'new' | 'edit' | 'module' | 'open' | 'package' | 'deps';

/** A belief set as Unilog loaded it: every module of every package in its tree. */
interface Load extends Omit<Unilog.Loaded, 'decls'> {
    decls: Theorem[];
    files: Files;
    /** The packages in it: its root, then what it depends on. */
    names: string[];
    byKey: Map<string, Theorem>;
    usedBy: Map<string, string[]>;
}

interface TheoremNode extends GraphNode {
    t: 'theorem';
    d: Theorem;
    /** The package that holds it: an open folder's name, or a CID. */
    pkg: string;
    key: string;
}
/** A module with no theorems yet: a placeholder in its circle. */
interface EmptyNode extends GraphNode {
    t: 'empty';
    /** The open folder it is in. */
    ws: string;
    module: string;
}
type TNode = TheoremNode | EmptyNode;
interface PkgNode extends GraphNode {
    t: 'pkg';
    count: number;
    title: string;
    sub: string;
    status: string;
}

/** A module in the modules graph: its id is `<package>::<module>`, since two packages could hold the same name. */
interface ModNode extends GraphNode {
    t: 'mod';
    pkg: string;
    module: string;
    count: number;
    status: string;
}

export function startApp(host: Host): void {
    // Revival keeps nothing between runs. It starts with nothing open; what is opened lives here, in memory, until
    // it is closed or Revival is.
    const packages: Package[] = []; // every published package found so far, installed in an opened folder or pinned
    const byName = new Map<string, Package>();
    const addPackages = (ps: Package[]) => {
        for (const p of ps)
            if (!byName.has(p.cid)) {
                byName.set(p.cid, p);
                packages.push(p);
            }
    };
    // Package folders on this computer, each as it was last read from disk: the drafts Revival opens, each as a
    // belief set, and writes to. Every one is opened the same way: Revival doesn't know whose is whose. What they
    // depend on is fixed by its CID. Nothing here is ever changed in place: a change is written to disk, and the
    // folder is read again.
    const locals = new Map<string, Folder>();
    let FIRST = ''; // the first folder opened, which gets the accent colour
    let MINE = ''; // the root of the belief set being worked in: one of the open ones, or none while none is open
    const isLocal = (n: string) => locals.has(n);
    const local = (n: string): Folder => {
        const l = locals.get(n);
        if (!l) throw new Error(`No package folder ${n}`);
        return l;
    };
    const published = (n: string) => {
        const p = byName.get(n);
        if (!p) throw new Error(`No package ${n}`);
        return p;
    };
    const filesOf = (n: string): Files => (isLocal(n) ? local(n).files : published(n).files);
    const editable = () => isLocal(MINE);
    const known = (n: string) => isLocal(n) || byName.has(n);
    const base = (name: string) => `/p/${name}`;
    const PALETTE = ['var(--p1)', 'var(--p2)', 'var(--p3)', 'var(--p4)', 'var(--p5)', 'var(--p6)', 'var(--p7)'];

    const state = {
        files: {} as Files, // the files of the package being worked in
        open: [] as string[], // the belief sets open side by side: each a root package
        loads: new Map<string, Load>(), // root -> its last load that checked
        view: 'beliefs' as View,
        mode: 'graph' as Mode,
        scope: { kind: 'all' } as Scope,
        kindFilter: 'all' as Kind,
        sel: null as string | null, // selected theorem's key: the one clicked last, when several are
        also: [] as string[], // the other theorems selected with it (shift, ctrl or cmd and a click, or a box)
        alsoFor: null as string | null, // the sel they were selected with: once sel changes otherwise, they aren't
        modSel: null as string | null, // selected module (or name part, like Ethics), from a region's label
        setSel: false, // whether the belief set being worked in is chosen: its name was clicked
        pkgSel: null as string | null,
        modGraphSel: null as string | null, // selected module in the modules graph: "<package>::<module>"

        loaded: null as unknown as Load, // the last load that checked, or nothing's while nothing is open
        browse: new Map<string, Load>(), // package name -> its load, for packages outside the tree
        form: null as { mode: FormMode; key?: string } | null, // while a form is open
        lastModule: null as string | null, // where the last theorem or module was added
        shown: new Map<string, Theorem>(), // the theorems the graph shows, by graph id
        node: null as NodeStatus | null, // the IPFS node, once asked
        link: null as NodeLink | null, // whether it answered when last checked: the footer
        packed: new Map<string, string>(), // folder -> the CID it was last packed as, while Revival runs
    };
    const writing = () => !!state.form && (state.form.mode === 'new' || state.form.mode === 'edit');
    /** The theorems selected, in the order they were chosen: the last is state.sel. */
    const chosen = (): string[] => {
        if (!state.sel) return [];
        const L = currentLoad();
        const also = state.alsoFor === state.sel ? state.also.filter((k) => k !== state.sel && L.byKey.has(k)) : [];
        return [...also, state.sel];
    };
    /** Whether a click adds to what is selected, or takes away from it: with shift, ctrl or cmd held. */
    const adding = (e?: Event) =>
        !!e && ((e as MouseEvent).shiftKey || (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey);
    // Graph ids say which package holds a theorem: "<package>::Module.name". Each package is drawn once, so each of
    // its theorems is too, however many open sets hold it. `L` is the load the key is from.
    const gid = (k: string, L: Load = currentLoad()) => {
        const d = L.byKey.get(k);
        return `${d ? pkgOf(d) : MINE}::${k}`;
    };
    const splitId = (id: string): [string, string] => {
        const i = id.indexOf('::');
        return [id.slice(0, i), id.slice(i + 2)];
    };
    let draft: { file: string; text: string; key: string } | null = null; // the form's result, once it checks

    // ---------- Packages and loading ----------

    /** What a package's dpm.json says it depends on, whether or not Revival has it. */
    const wants = (n: string) => (isLocal(n) ? local(n).deps : published(n).deps);
    /** What it depends on, of the packages Revival has: a node can keep a package without what it depends on. */
    const depsOf = (n: string) => wants(n).filter(known);
    /** The packages in a tree: the package and everything it depends on, transitively. */
    function treeOf(root: string): string[] {
        const seen: string[] = [];
        const visit = (n: string) => {
            if (!seen.includes(n)) {
                seen.push(n);
                depsOf(n).forEach(visit);
            }
        };
        visit(root);
        return seen;
    }
    const cidOf = (name: string): string => (isLocal(name) ? '' : published(name).cid);
    const pkgOfFile = (file: string) => file.split('/')[2] ?? '';
    const pkgOf = (d: Theorem) => pkgOfFile(d.file);
    const localPath = (file: string) => file.split('/').slice(3).join('/');
    const relFile = (file: string) => {
        const name = pkgOfFile(file);
        return name === MINE
            ? localPath(file)
            : isLocal(name)
              ? `${name}/${localPath(file)}`
              : `deps/${cidOf(name)}/${localPath(file)}`;
    };
    // A package has no name of its own, only its CID, so Revival shows it by its CID, with the modules it holds
    // beside it. An open folder isn't published, so it has no CID yet: its folder name stands for it.
    const modulesOf = (name: string) => Object.keys(filesOf(name)).map(moduleOfPath).sort();
    /** A whole CID, with the end that its short form shows standing out. */
    const wholeCid = (cid: string) =>
        `<code class="cid">${esc(cid.slice(0, -CID_END))}<b>${esc(cid.slice(-CID_END))}</b></code>`;
    // An open folder is a draft: a package that can still be edited, and has no CID until it is published.
    const tagOf = (name: string) => (isLocal(name) ? 'draft' : shortCid(cidOf(name)));
    const titleOf = (name: string) => (isLocal(name) ? name : tagOf(name));
    /** The modules a package holds itself, not those of the packages it depends on. */
    const holds = (name: string, most = 3) => {
        const ms = modulesOf(name);
        return ms.length > most ? `${ms.slice(0, most - 1).join(', ')} + ${ms.length - most + 1} more` : ms.join(', ');
    };
    /** Where a package comes in the order Revival gives colours: the first open folder, the published packages,
     * then the other folders. */
    const colorIndex = (name: string): number =>
        name === FIRST
            ? -1
            : isLocal(name)
              ? packages.length + [...locals.keys()].filter((n) => n !== FIRST).indexOf(name)
              : packages.findIndex((p) => p.cid === name);
    const colorOf = (name: string): string =>
        name === FIRST ? 'var(--accent)' : PALETTE[colorIndex(name) % PALETTE.length]!;

    /** Loads a tree with Unilog: every module in every package of it is held, not only what is imported. */
    function loadTree(root: string, mine: Files = state.files): Load {
        const names = treeOf(root);
        const files: Files = {};
        for (const n of names)
            for (const [f, t] of Object.entries(n === MINE ? mine : filesOf(n))) files[`${base(n)}/${f}`] = t;
        const loaded = Unilog.load(files, names.map(base));
        const decls: Theorem[] = loaded.decls.map((d) => ({ ...d, ...spanOf(files[d.file] ?? '', d) }));
        const usedBy = new Map<string, string[]>();
        for (const d of decls) for (const u of d.uses) (usedBy.get(u) || usedBy.set(u, []).get(u)!).push(d.key);
        return { ...loaded, decls, files, names, byKey: new Map(decls.map((d) => [d.key, d])), usedBy };
    }

    /** What is shown while nothing is open: no packages, no theorems. */
    const nothing = (): Load => ({
        ...Unilog.load({}, []),
        decls: [],
        files: {},
        names: [],
        byKey: new Map(),
        usedBy: new Map(),
    });

    function reload(): boolean {
        const L = loadTree(MINE);
        if (L.problems.length && state.loaded) {
            showBanner(L.problems.find((p) => p.file && pkgOfFile(p.file) === MINE) || L.problems[0]!);
            return false; // keep showing the last state that checked
        }
        state.loaded = L;
        state.loads.set(MINE, L);
        if (L.problems.length) showBanner(L.problems[0]!);
        else $('banner').hidden = true;
        return true;
    }

    function showBanner(p: Unilog.Problem) {
        const where = p.file ? `${relFile(p.file)}${p.line ? `, line ${p.line}` : ''}` : '';
        $('banner').innerHTML =
            `<b>${esc(where)} doesn't check.</b> Revival is showing the last version that did, and won't write to the file until it checks again.\n${esc(clean(p.message))}`;
        $('banner').hidden = false;
    }
    const clean = (msg: string) => msg.replace(/^\/p\/[^:]+:\d+:\d+: /, '').replace(/\n {2}/g, '\n');

    function browseLoad(name: string): Load {
        let L = state.browse.get(name);
        if (!L) state.browse.set(name, (L = loadTree(name)));
        return L;
    }
    /** What a published package needs that Revival doesn't have: its modules that import from it can't be read. */
    const lacking = (n: string) => [...new Set(treeOf(n).flatMap(wants))].filter((d) => !known(d));
    const getting = new Set<string>(); // packages being looked at, whose missing dependencies are being fetched
    const notFound = new Map<string, string>(); // those whose dependencies couldn't all be had, and why

    /** Looking at a package gets what it lacks, once: through the IPFS node, as `dpm install` would. */
    async function getMissing(n: string) {
        if (isLocal(n) || getting.has(n) || notFound.has(n) || !lacking(n).length) return;
        getting.add(n);
        try {
            const got = await host.get(n);
            addPackages(got.packages);
            state.browse.clear();
            if (got.missing.length)
                notFound.set(n, state.node?.error ? 'no IPFS node answers' : 'nobody your IPFS node can reach has it');
        } catch (e) {
            notFound.set(n, (e as Error).message);
        }
        getting.delete(n);
        // If its theorems are what is shown, there are new ones to frame.
        redraw(state.view === 'beliefs' && state.scope.kind === 'browse' && state.scope.name === n);
    }
    /** Draws Revival again after something arrived. A form stays as it is. */
    function redraw(fit = false) {
        if (state.form) return;
        // In the packages panel too (a rebase, a draft from a package): then only the graph is drawn.
        if (document.querySelector('#pside form')) renderPkgGraph(false);
        else render(fit);
    }

    /** Why some of a published package isn't shown, if so: what it depends on is missing, or it doesn't check. */
    function unread(n: string): string {
        const L = browseLoad(n);
        if (!L.problems.length) return '';
        const read = new Set(L.decls.filter((d) => pkgOf(d) === n).map((d) => d.module));
        const not = modulesOf(n).filter((m) => !read.has(m));
        if (!not.length) return '';
        const lacks = lacking(n);
        const tags = lacks.map((d) => `<code title="${esc(d)}">${esc(shortCid(d))}</code>`).join(', ');
        if (getting.has(n)) return `Getting what it depends on (${tags})…`;
        const what = `Revival can't read ${not.map((m) => `<b>${esc(m)}</b>`).join(', ')}: `;
        if (!lacks.length) return `${what}${esc(clean(L.problems[0]!.message))}`;
        return (
            `${what}what it depends on (${tags}) isn't on this computer` +
            (notFound.has(n)
                ? `, and couldn't be fetched: ${esc(notFound.get(n)!)}. <button type="button" class="linkish" data-act="get" data-pkg="${esc(n)}">Try again</button>`
                : '.')
        );
    }
    const currentLoad = (): Load => (state.scope.kind === 'browse' ? browseLoad(state.scope.name) : state.loaded);
    /** An open belief set's load: the one being worked in is reloaded on every edit; the others load once. */
    function loadOf(r: string): Load {
        let L = state.loads.get(r);
        if (!L) state.loads.set(r, (L = loadTree(r)));
        return L;
    }

    /** Works in another belief set: opens it beside the others if it isn't open yet. */
    function activate(r: string) {
        if (!state.open.includes(r)) state.open.push(r);
        if (r === MINE) return;
        MINE = r;
        state.files = filesOf(r);
        state.loaded = loadOf(r);
        $('banner').hidden = true;
        state.sel = null;
        state.modSel = null;
        state.setSel = false;
        if (state.scope.kind !== 'all') state.scope = { kind: 'all' };
        if (state.loaded.problems[0]) showBanner(state.loaded.problems[0]);
    }

    // What a click shows first is short. The rest waits behind More, which stays open, for each kind of thing, once
    // it has been opened.
    const moreOpen = new Set<string>();
    const more = (kind: string, html: string) =>
        html
            ? `<details class="more" data-more="${kind}"${moreOpen.has(kind) ? ' open' : ''}><summary>More</summary>${html}</details>`
            : '';

    // ---------- Scopes ----------

    const underModule = (d: Theorem, m: string) => d.module === m || d.module.startsWith(`${m}.`);
    function inScope(d: Theorem) {
        const s = state.scope;
        if (s.kind === 'module') return underModule(d, s.name);
        if (s.kind === 'package' || s.kind === 'browse') return pkgOf(d) === s.name;
        return true;
    }

    const dot = (n: string) => `<i class="dot" style="--c:${colorOf(n)}"></i>`;
    /** A package in a list: its short CID, and the modules it holds under it. */
    const pkgName = (n: string) =>
        `<em class="pk"><code>${esc(titleOf(n))}</code><small>${esc(holds(n, 2)) || 'no modules'}</small></em>`;

    function renderScopes() {
        const L = state.loaded;
        const count = (f: (d: Theorem) => boolean) => L.decls.filter(f).length;
        const s = state.scope;
        const on = (k: Scope['kind'], n?: string) =>
            s.kind === k && (n === undefined || ('name' in s && s.name === n)) ? ' on' : '';
        const mineMods = Object.keys(state.files).map(moduleOfPath).sort();
        const deps = L.names.filter((n) => n !== MINE);
        // Opening and creating start here, and only here. A set's name shows all of it, and its panel.
        const sets =
            `<h3>Belief sets</h3>` +
            state.open
                .map(
                    (r) =>
                        `<button type="button" data-ws="${esc(r)}" class="ws${r === MINE ? ' cur' : ''}${r === MINE && s.kind === 'all' ? ' on' : ''}"${r === MINE ? ' aria-current="true"' : ''}>${dot(r)}${esc(titleOf(r))} <span>${loadOf(r).decls.length}</span></button>`,
                )
                .join('') +
            `<button type="button" class="add" data-act="open-ws">+ Open or create</button>`;
        // A package looked at on its own, from a search or the Packages view: no open set has it.
        const looking =
            s.kind === 'browse'
                ? `<h3>Looking at</h3><button type="button" class="on" data-act="pkg-of" data-pkg="${esc(s.name)}" title="${esc(cidOf(s.name))}">${dot(s.name)}${pkgName(s.name)}</button>`
                : '';
        if (!MINE) return void ($('scopes').innerHTML = sets + looking);
        $('scopes').innerHTML =
            sets +
            looking +
            `<h3>Modules</h3>` +
            mineMods
                .map(
                    (m) =>
                        `<button type="button" data-scope="module" data-name="${esc(m)}" class="${on('module', m)}">${dot(MINE)}${esc(m)} <span>${count((d) => d.module === m)}</span></button>`,
                )
                .join('') +
            (editable() ? `<button type="button" class="add" data-act="new-module">+ New module</button>` : '') +
            (deps.length
                ? `<details class="deps" data-more="deps"${moreOpen.has('deps') || s.kind === 'package' ? ' open' : ''}><summary>Dependencies <span>${deps.length}</span></summary>` +
                  deps
                      .map(
                          (n) =>
                              `<button type="button" data-scope="package" data-name="${esc(n)}" class="${on('package', n)}" title="${esc(cidOf(n))}">${dot(n)}${pkgName(n)} <span>${count((d) => pkgOf(d) === n)}</span></button>`,
                      )
                      .join('') +
                  `</details>`
                : '');
    }

    function renderHead() {
        const kinds: [Kind, string][] = [
            ['all', 'All'],
            ['axiom', 'Axioms'],
            ['inference', 'Inferences'],
        ];
        // Which kinds to show is a list's question: the graph shows them all, each drawn as what it is.
        $('kinds').hidden = state.mode !== 'cards';
        $('kinds').innerHTML = kinds
            .map(
                ([k, l]) =>
                    `<button type="button" data-kind="${k}" class="${state.kindFilter === k ? 'on' : ''}">${l}</button>`,
            )
            .join('');
        for (const b of $('modes').children) b.classList.toggle('on', (b as HTMLElement).dataset.mode === state.mode);
        $('stage').classList.toggle('off', state.mode !== 'graph');
        $('cards').hidden = state.mode !== 'cards';
        if (state.scope.kind === 'browse') void getMissing(state.scope.name);
        const why = state.scope.kind === 'browse' ? unread(state.scope.name) : '';
        $('unread').hidden = !why;
        $('unread').innerHTML = why;
    }

    /** What the selected theorem rests on, and what uses it, transitively. */
    function related(L: Load = currentLoad()): Map<string, 'rests on' | 'uses it'> {
        const rel = new Map<string, 'rests on' | 'uses it'>();
        const d = state.sel ? L.byKey.get(state.sel) : undefined;
        if (!d || chosen().length > 1) return rel;
        const down = (k: string) => {
            for (const u of L.byKey.get(k)?.uses || [])
                if (!rel.has(u)) {
                    rel.set(u, 'rests on');
                    down(u);
                }
        };
        const up = (k: string) => {
            for (const u of L.usedBy.get(k) || [])
                if (!rel.has(u)) {
                    rel.set(u, 'uses it');
                    up(u);
                }
        };
        down(d.key);
        up(d.key);
        return rel;
    }

    // ---------- Theorems graph ----------

    const tgraph = new ForceGraph<TNode>($<SVGSVGElement>('stage'), {
        linkDistance: 34,
        charge: 320,
        anchor: 0.2,
        collide: 16,
        labelRoom: 30,
        renderNode(g, n, make) {
            if (n.t === 'empty') {
                make('circle', { class: 'body', r: n.r }, g);
                make('text', { class: 'plus', y: 4.5 }, g).textContent = '+';
                make('text', { class: 'label', y: n.r + 14 }, g).textContent = 'no theorems yet';
                return;
            }
            const d = n.d;
            if (d.prop === 'false') {
                make('circle', { class: 'body', r: n.r }, g);
                make('text', { class: 'falsum', y: 5 }, g).textContent = '⊥';
            } else if (d.kind === 'axiom') make('circle', { class: 'body', r: n.r }, g);
            else {
                make('circle', { class: 'body', r: n.r - 1.5 }, g);
                make('text', { class: 'therefore', y: 4.5 }, g).textContent = '∴';
            }
            make('text', { class: 'label', y: n.r + 14 }, g).textContent = d.name;
        },
        onClick: graphClick,
        onGroupClick: groupClick,
        onBoxSelect: boxChosen,
        onHover: tip,
    });

    const radius = (d: Theorem, L: Load) => 9 + 2.4 * Math.sqrt((L.usedBy.get(d.key) || []).length);

    interface Region {
        path: string;
        mod: boolean;
        kids: Region[];
    }
    /** A package's box in a graph, round its modules. */
    const pkgRegion = (pkg: string) => `#pkg:${pkg}`;
    /**
     * Places items round a centre one (if there is one), far enough apart for their sizes. Returns where each one
     * goes, and how far they reach from the middle.
     */
    function arrange<I>(items: I[], centre: I | null, sizeOf: (i: I) => number) {
        const mid = centre ?? (items.length === 1 ? items[0]! : null);
        const ring = items.filter((i) => i !== mid);
        const at = new Map<I, { x: number; y: number }>();
        if (mid != null) at.set(mid, { x: 0, y: 0 });
        const R = ring.length
            ? Math.max(200 + 40 * ring.length, (mid != null ? sizeOf(mid) : 0) + Math.max(...ring.map(sizeOf)) + 40)
            : 0;
        let halfW = mid != null ? sizeOf(mid) : 0,
            halfH = halfW;
        ring.forEach((t, i) => {
            const a = (i / ring.length) * 2 * Math.PI - Math.PI / 2 + (mid != null ? 0.5 : 0);
            const x = R * Math.cos(a) * 1.3,
                y = R * Math.sin(a);
            at.set(t, { x, y });
            halfW = Math.max(halfW, Math.abs(x) + sizeOf(t));
            halfH = Math.max(halfH, Math.abs(y) + sizeOf(t));
        });
        return { at, halfW, halfH };
    }
    /**
     * One package's regions: its modules, nested by their dotted names. Ethics.Kant and Ethics.Core, in one package,
     * are circles inside an Ethics circle; a name part with a single module under it, and no theorems of its own, is
     * folded into that module (Logic.Prelude is one circle). Returns the regions, where each module's theorems
     * gather (from the package's middle), and how far they reach.
     */
    function packageRegions(pkg: string, mods: string[], count: (module: string) => number) {
        interface Trie {
            path: string;
            kids: Map<string, Trie>;
            mod: boolean;
        }
        const fold = (t: Trie): Region => {
            const kids = [...t.kids.values()].map(fold);
            return !t.mod && kids.length === 1 && t.path ? kids[0]! : { path: t.path, mod: t.mod, kids };
        };
        const root: Trie = { path: '', kids: new Map(), mod: false };
        for (const m of mods) {
            let t = root;
            m.split('.').forEach((part, i, parts) => {
                if (!t.kids.has(part))
                    t.kids.set(part, { path: parts.slice(0, i + 1).join('.'), kids: new Map(), mod: false });
                t = t.kids.get(part)!;
            });
            t.mod = true;
        }
        const groups: GraphGroup[] = [];
        const anchors = new Map<string, { x: number; y: number }>();
        const spread = (t: Region) => (t.kids.length > 1 || t.mod ? 40 + 20 * t.kids.length : 0);
        // Roughly how big a region will be, so that regions start far enough apart.
        const size = (t: Region): number => {
            const own = 24 + 16 * Math.sqrt(t.mod ? count(t.path) : 0);
            return t.kids.length ? Math.max(own, spread(t) * 1.2 + Math.max(...t.kids.map(size)) + 20) : own;
        };
        const visit = (t: Region, parent: Region | null, x: number, y: number) => {
            groups.push({
                id: `${pkg}::${t.path}`,
                parent: parent ? `${pkg}::${parent.path}` : pkgRegion(pkg),
                label: parent ? t.path.slice(parent.path.length + 1) : t.path,
                style: `--c:${colorOf(pkg)}`,
                cls: `${t.mod ? 'module' : 'part'}${isLocal(pkg) ? ' mine' : ''}`,
            });
            anchors.set(t.path, { x, y });
            const rr = spread(t);
            t.kids.forEach((k, i) => {
                const a = (i / t.kids.length) * 2 * Math.PI - Math.PI / 2 + 0.3;
                visit(k, t, x + rr * Math.cos(a) * 1.2, y + rr * Math.sin(a));
            });
        };
        const top = arrange(fold(root).kids, null, size);
        for (const [t, a] of top.at) visit(t, null, a.x, a.y);
        return { groups, anchors, halfW: top.halfW, halfH: top.halfH };
    }

    /**
     * Where each package's box goes: the open folders (or the package being browsed) in a row at the top, and what
     * they depend on in rows below, each package in the row of its longest path from the top, so that every arrow
     * points down. A row is ordered by where what depends on each of its packages is, which keeps arrows short.
     */
    function packagePlaces(pkgs: string[], top: string[], sizeOf: (p: string) => { w: number; h: number }) {
        const depth = new Map<string, number>();
        const walk = (p: string, d: number) => {
            if (!known(p) || (depth.get(p) ?? -1) >= d) return;
            depth.set(p, d);
            for (const c of depsOf(p)) walk(c, d + 1);
        };
        for (const r of top) walk(r, 0);
        const byDepth = new Map<number, string[]>();
        for (const p of pkgs) {
            const d = depth.get(p) ?? 0;
            (byDepth.get(d) ?? byDepth.set(d, []).get(d)!).push(p);
        }
        const rows = [...byDepth.keys()].sort((a, b) => a - b).map((d) => byDepth.get(d)!);
        const place = new Map<string, number>(); // across its row, from 0 to 1
        rows.forEach((row, i) => {
            const key = (p: string) => {
                if (i === 0) return top.includes(p) ? top.indexOf(p) : top.length + colorIndex(p);
                const ups = pkgs
                    .filter((q) => place.has(q) && known(q) && depsOf(q).includes(p))
                    .map((q) => place.get(q)!);
                return ups.length ? ups.reduce((a, b) => a + b, 0) / ups.length : 2;
            };
            const keys = new Map(row.map((p) => [p, key(p)]));
            row.sort((a, b) => keys.get(a)! - keys.get(b)! || colorIndex(a) - colorIndex(b));
            row.forEach((p, j) => place.set(p, (j + 0.5) / row.length));
        });
        // Where each box starts: the graph then moves it into its row by the size it really is.
        const gapX = 60,
            gapY = 130; // room for the arrows
        const heights = rows.map((row) => Math.max(...row.map((p) => sizeOf(p).h)));
        const out = new Map<string, { x: number; y: number }>();
        let y = -(heights.reduce((a, b) => a + b, 0) + gapY * (rows.length - 1)) / 2;
        rows.forEach((row, i) => {
            const ws = row.map((p) => sizeOf(p).w);
            let x = -(ws.reduce((a, b) => a + b, 0) + gapX * (row.length - 1)) / 2;
            row.forEach((p, j) => {
                out.set(p, { x: x + ws[j]! / 2, y: y + heights[i]! / 2 });
                x += ws[j]! + gapX;
            });
            y += heights[i]! + gapY;
        });
        return { at: out, rows };
    }

    /**
     * The graph. Every package is drawn once, as a box round its modules: an open folder, whose theorems can be
     * edited, as a dashed box; each package it depends on as a smaller box of its own, with an arrow from what depends
     * to what it depends on. Two open folders that depend on one package point to the same box, so a theorem is drawn
     * once however many sets hold it. The complete view draws every open belief set; narrower views draw what is in
     * scope in the set being worked in (or in the package being browsed), and what links to it.
     */
    function renderGraph(fit = false) {
        const s = state.scope;
        const browse = s.kind === 'browse';
        const views =
            s.kind === 'all'
                ? state.open.map((r) => ({ r, L: r === MINE ? state.loaded : loadOf(r) }))
                : [{ r: browse ? s.name : MINE, L: currentLoad() }];
        const shown = new Map<string, { d: Theorem; L: Load; ghost: boolean }>();
        // The set being worked in goes first: a theorem two sets hold is sized by how much it is used there.
        for (const { L } of [...views].sort((a, b) => Number(b.r === MINE) - Number(a.r === MINE))) {
            const core = L.decls.filter(inScope);
            const keys = new Set(core.map((d) => d.key));
            for (const d of core) {
                const id = gid(d.key, L);
                if (shown.get(id)?.ghost !== false) shown.set(id, { d, L, ghost: false });
            }
            // Theorems outside the scope that link to it come along, small, so the links have somewhere to go.
            for (const d of core)
                for (const k of [...d.uses, ...(L.usedBy.get(d.key) || [])]) {
                    const g = L.byKey.get(k);
                    if (g && !keys.has(k) && !shown.has(gid(k, L))) shown.set(gid(k, L), { d: g, L, ghost: true });
                }
        }
        // Modules of an open folder with no theorems yet still get a circle, with a placeholder in it.
        const empties = new Map<string, string[]>();
        if (!browse)
            for (const { r, L } of views) {
                const ms = modulesOf(r).filter(
                    (m) =>
                        !L.decls.some((d) => d.module === m && pkgOf(d) === r) &&
                        (s.kind === 'all' || (s.kind === 'module' && (m === s.name || m.startsWith(`${s.name}.`)))),
                );
                if (ms.length) empties.set(r, ms);
            }

        const modules = new Map<string, Set<string>>();
        const count = new Map<string, number>();
        const add = (p: string, m: string) => (modules.get(p) ?? modules.set(p, new Set()).get(p)!).add(m);
        for (const { d } of shown.values()) {
            add(pkgOf(d), d.module);
            count.set(`${pkgOf(d)}::${d.module}`, (count.get(`${pkgOf(d)}::${d.module}`) ?? 0) + 1);
        }
        for (const [r, ms] of empties) for (const m of ms) add(r, m);
        const pkgs = [...modules.keys()];
        const inner = new Map(
            pkgs.map((p) => [p, packageRegions(p, [...modules.get(p)!].sort(), (m) => count.get(`${p}::${m}`) ?? 0)]),
        );
        // A box is a little bigger than its modules: room for its name, and for theorems to move.
        const { at, rows } = packagePlaces(
            pkgs,
            views.map((v) => v.r),
            (p) => ({
                w: 2 * inner.get(p)!.halfW + (isLocal(p) ? 90 : 60),
                h: 2 * inner.get(p)!.halfH + (isLocal(p) ? 130 : 90),
            }),
        );
        // A theorem gathers in its module, from the middle of its package's box, wherever the box moves to.
        const anchor = (p: string, m: string) => {
            const a = inner.get(p)!.anchors.get(m) ?? { x: 0, y: 0 };
            return { x: a.x, y: a.y, s: 1, in: pkgRegion(p) };
        };

        const groups: GraphGroup[] = [];
        const groupLinks: GroupLink[] = [];
        for (const p of rows.flat()) {
            const row = rows.findIndex((r) => r.includes(p));
            groups.push(
                isLocal(p)
                    ? {
                          id: pkgRegion(p),
                          row,
                          at: at.get(p),
                          box: true,
                          label: titleOf(p),
                          style: `--c:${colorOf(p)}`,
                          cls: `ws${p === MINE ? ' cur' : ''}`,
                          what: p === MINE ? 'the draft being worked in' : 'work in this draft',
                      }
                    : {
                          id: pkgRegion(p),
                          row,
                          at: at.get(p),
                          rect: true,
                          label: titleOf(p),
                          style: `--c:${colorOf(p)}`,
                          cls: 'pkg',
                          what: 'show this package in the Packages view',
                      },
                ...inner.get(p)!.groups,
            );
            if (known(p))
                for (const c of depsOf(p))
                    if (modules.has(c)) groupLinks.push({ source: pkgRegion(p), target: pkgRegion(c) });
        }

        const nodes: TNode[] = [],
            links: GraphLink[] = [];
        for (const [id, { d, L, ghost }] of shown) {
            const p = pkgOf(d);
            nodes.push({
                t: 'theorem',
                id,
                d,
                pkg: p,
                key: d.key,
                group: `${p}::${d.module}`,
                r: ghost ? 7 : radius(d, L),
                anchor: anchor(p, d.module),
                labelWidth: d.name.length * 7,
                cls: `t ${d.kind === 'axiom' ? 'ax' : 'inf'}${d.prop === 'false' ? ' contra' : ''}${isLocal(p) ? ' mine' : ''}${ghost ? ' ghost' : ''}${browse ? ' outside' : ''}`,
                style: `--c:${colorOf(p)}`,
                aria: `${d.prop === 'false' ? 'Contradiction' : d.kind === 'axiom' ? 'Axiom' : 'Inference'} ${d.name}: ${d.prop}, in ${titleOf(p)}`,
            });
            // Links across modules pull gently, so each module's theorems stay together in their region.
            for (const u of d.uses) {
                const target = gid(u, L);
                if (shown.has(target))
                    links.push({
                        source: id,
                        target,
                        strength: target === `${p}::${u}` && L.byKey.get(u)?.module === d.module ? undefined : 0.03,
                    });
            }
        }
        for (const [r, ms] of empties)
            for (const m of ms)
                nodes.push({
                    t: 'empty',
                    id: `${r}::+${m}`,
                    ws: r,
                    module: m,
                    group: `${r}::${m}`,
                    r: 10,
                    anchor: anchor(r, m),
                    labelWidth: 100,
                    cls: 'empty',
                    style: `--c:${colorOf(r)}`,
                    aria: `${m}: a module with no theorems yet`,
                });
        state.shown = new Map([...shown].map(([id, v]) => [id, v.d]));
        tgraph.setData(nodes, links, groups, { fit, groupLinks });
        highlightGraph();
    }

    /** The open set that holds a package: the one being worked in if it can, or else the first that does. */
    const setHolding = (pkg: string) =>
        state.loaded.names.includes(pkg) ? MINE : state.open.find((r) => loadOf(r).names.includes(pkg));

    /** A click in the graph. A theorem only another open set holds moves the work there, unless a form is open. */
    function graphClick(id: string | null, e?: Event): void {
        if (!id) {
            if (!state.form && !adding(e)) select(null);
            return;
        }
        const [pkg, key] = splitId(id);
        if (adding(e) && !state.form) {
            // Several at once: only theorems of the set being worked in.
            if (currentLoad().byKey.has(key) && gid(key) === id) toggleChosen(key);
            return;
        }
        if (key.startsWith('+')) {
            if (state.form) return;
            activate(pkg);
            render();
            return selectModule(key.slice(1));
        }
        // A click on a node only opens its pop-up: the view stays where it is.
        if (currentLoad().byKey.has(key) && gid(key) === id) return pick(key, false);
        if (writing()) {
            $('f-status').className = 'status bad';
            $('f-status').textContent =
                `${key} isn't in ${titleOf(MINE)}'s belief set, so a proof there can't use it. Open it and use "Edit a copy" to write your own version.`;
            return;
        }
        if (state.form) return;
        const r = setHolding(pkg);
        if (!r) return;
        activate(r);
        render();
        select(key, false);
    }

    function groupClick(id: string): void {
        if (state.form) return;
        if (id.startsWith('#pkg:')) {
            const p = id.slice('#pkg:'.length);
            if (isLocal(p) && state.open.includes(p)) {
                activate(p);
                state.sel = null;
                state.modSel = null;
                state.setSel = true;
                return render();
            }
            state.pkgSel = p;
            return setView('packages');
        }
        const [pkg, path] = splitId(id);
        if (state.scope.kind !== 'browse') {
            const r = isLocal(pkg) ? pkg : setHolding(pkg);
            if (r && r !== MINE) {
                activate(r);
                render();
            }
        }
        selectModule(path);
    }

    /** A module's region in the graph, or a name part's (like Ethics): in the package that holds what is under it. */
    function regionOf(m: string): string {
        const d = currentLoad().decls.find((x) => underModule(x, m));
        return `${d ? pkgOf(d) : MINE}::${m}`;
    }

    function highlightGraph() {
        const L = currentLoad();
        const off = new Set<string>();
        if (state.kindFilter !== 'all') for (const [id, d] of state.shown) if (d.kind !== state.kindFilter) off.add(id);
        tgraph.markGroup(state.sel || !state.modSel ? null : regionOf(state.modSel));
        if (!state.sel && state.modSel) {
            // A module is selected: its theorems stay lit, and so does what they link to.
            const m = state.modSel;
            const lit = new Set(L.decls.filter((d) => underModule(d, m)).map((d) => gid(d.key)));
            return tgraph.highlight('', lit, off);
        }
        const rel = new Set([...related(L).keys()].map((k) => gid(k)));
        const also = new Set(chosen().map((k) => gid(k)));
        tgraph.highlight(state.sel ? gid(state.sel) : null, rel, off, also);
    }

    function tip(n: ((TNode | PkgNode | ModNode) & Placed) | null, e: Event) {
        const t = $('tip');
        // What has a pop-up open says it there: no tooltip on top of it.
        const open =
            n &&
            ((n.t === 'pkg' && n.id === state.pkgSel) ||
                (n.t === 'mod' && n.id === state.modGraphSel) ||
                (n.t === 'theorem' && chosen().some((k) => gid(k) === n.id)));
        if (!n || open) {
            t.hidden = true;
            return;
        }
        if (n.t === 'mod')
            t.innerHTML = `<b>${esc(n.module)}</b><small>${n.count} theorems · in ${esc(titleOf(n.pkg))} · ${esc(n.status)}</small>`;
        else if (n.t === 'pkg')
            t.innerHTML = `<b>${esc(isLocal(n.id) ? n.id : cidOf(n.id))}</b><small>Holds ${esc(holds(n.id, 99) || 'no modules')} · ${n.count} theorems · ${esc(n.status)}${isLocal(n.id) ? ' · not published' : ''}</small>`;
        else if (n.t === 'empty')
            t.innerHTML = `<b>${esc(n.module)}</b><small>A module of ${esc(titleOf(n.ws))} with no theorems yet. Click to see it.</small>`;
        else {
            const d = n.d;
            const usable = state.loaded.byKey.has(n.key) && gid(n.key, state.loaded) === n.id;
            t.innerHTML =
                `<b>${reading(d.view || d.prop)}</b>${d.desc ? `<p>${esc(d.desc)}</p>` : ''}<small>${d.prop === 'false' ? 'Contradiction' : d.kind === 'axiom' ? 'Axiom' : '∴ Inference'} · ${esc(d.key)} · in ${esc(titleOf(n.pkg))}</small>` +
                (writing()
                    ? usable
                        ? `<em>Click to use it in the proof</em>`
                        : `<em>Not in ${esc(titleOf(MINE))}'s belief set</em>`
                    : '');
        }
        t.hidden = false;
        let x: number, y: number;
        if (e instanceof MouseEvent) {
            x = e.clientX;
            y = e.clientY;
        } else {
            const r = (e.target as Element).getBoundingClientRect();
            x = r.right;
            y = r.bottom;
        }
        const w = t.offsetWidth,
            h = t.offsetHeight;
        t.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - w - 8))}px`;
        t.style.top = `${y + 16 + h > innerHeight ? y - h - 12 : y + 16}px`;
    }

    // ---------- Cards ----------

    function renderCards() {
        const L = currentLoad();
        const browse = state.scope.kind === 'browse';
        let list = L.decls.filter(inScope);
        if (state.kindFilter !== 'all') list = list.filter((d) => d.kind === state.kindFilter);
        const groups = new Map<string, Theorem[]>();
        for (const d of list) (groups.get(d.module) || groups.set(d.module, []).get(d.module)!).push(d);
        const mineFirst = (m: string) => (pkgOf(groups.get(m)![0]!) === MINE ? 0 : 1);
        const order = [...groups.keys()].sort((a, b) => mineFirst(a) - mineFirst(b) || a.localeCompare(b));
        const rel = related(L);
        $('cards').className = state.sel && !browse ? 'dim' : '';
        $('cards').innerHTML =
            (order.length === 0 ? `<p class="empty">Nothing here yet.</p>` : '') +
            order
                .map((m) => {
                    const ds = groups.get(m)!;
                    const pkg = pkgOf(ds[0]!);
                    const where = pkg === MINE ? MINE : `${browse ? 'pinned' : 'deps'}/${tagOf(pkg)}`;
                    return (
                        `<section class="mod"><div class="mod-head">${dot(pkg)}<b>${esc(m)}</b><span>${esc(where)}</span></div><div class="grid">` +
                        ds.map((d) => card(d, browse, rel)).join('') +
                        `</div></section>`
                    );
                })
                .join('');
    }

    function card(d: Theorem, browse: boolean, rel: Map<string, string>) {
        const cls = browse ? 'browse' : d.kind === 'axiom' ? 'ax' : 'inf';
        const kind = browse
            ? `Outside the set · ${d.kind}`
            : d.kind === 'axiom'
              ? 'Axiom'
              : `∴ Inference · rests on ${d.restsOn.length}`;
        const r = rel.get(d.key);
        return (
            `<button type="button" class="card ${cls}${chosen().includes(d.key) ? ' sel' : ''}${r ? ' rel' : ''}" style="--c:${colorOf(pkgOf(d))}" data-key="${esc(d.key)}"${r ? ` data-rel="${r}"` : ''}>` +
            `<span class="kind">${esc(kind)}</span><span class="say">${reading(d.view || d.prop)}</span>` +
            (d.desc ? `<span class="desc">${esc(d.desc)}</span>` : '') +
            `<span class="nm">${esc(d.name)}</span></button>`
        );
    }

    // ---------- Side panel: a module ----------

    function selectModule(m: string) {
        state.setSel = false;
        state.modSel = state.modSel === m && !state.sel ? null : m;
        state.sel = null;
        highlightGraph();
        renderSide();
    }

    /** A module, or a name part like Ethics with modules under it: where it comes from, what it imports, its theorems. */
    function renderModuleSide(m: string) {
        const L = currentLoad();
        const decls = L.decls.filter((d) => underModule(d, m));
        const mods = [...new Set(decls.map((d) => d.module))].sort();
        const own = decls.filter((d) => d.module === m);
        const mineFile = state.scope.kind !== 'browse' ? fileOfModule(m) : undefined;
        const isModule = own.length > 0 || (mods.length === 1 && mods[0] === m) || !!mineFile;
        const pkgs = decls.length ? [...new Set(decls.map(pkgOf))] : [MINE];
        const ax = decls.filter((d) => d.kind === 'axiom').length;
        const pkgLine = (p: string) =>
            `${dot(p)}${p === MINE ? `${esc(titleOf(MINE))} (this draft)` : isLocal(p) ? esc(p) : `<code>${esc(tagOf(p))}</code>`}`;
        const link = (d: Theorem) =>
            `<li><button type="button" data-key="${esc(d.key)}">${dot(pkgOf(d))}<span>${reading(d.view || d.prop)}<small>${esc(d.name)}${d.kind === 'axiom' ? '' : ' · ∴'}</small></span></button></li>`;
        const mineModule =
            isModule && pkgs.length === 1 && pkgs[0] === MINE && state.scope.kind !== 'browse' && editable();
        const scoped = state.scope.kind === 'module' && state.scope.name === m;
        const actions = () =>
            `<div class="btn-row">${scoped ? '' : `<button type="button" class="primary" data-act="scope-module" data-name="${esc(m)}">Show only ${isModule ? 'this module' : 'these modules'}</button>`}` +
            (mineModule
                ? `<button type="button" class="ghost" data-act="new-in" data-name="${esc(m)}">+ New theorem here</button>`
                : '') +
            `</div>`;
        const theorems = `<h3>${decls.length} theorem${decls.length === 1 ? '' : 's'}</h3><ul class="links">${decls.map(link).join('')}</ul>`;
        let body = '';
        if (isModule) {
            const d0 = own[0] || decls[0];
            const file = d0 ? d0.file : `${base(MINE)}/${mineFile}`;
            const text = L.files[file] ?? '';
            const lines = text.split('\n');
            const head: string[] = [];
            for (const l of lines) {
                if (/^\s*#/.test(l)) head.push(l.replace(/^\s*# ?/, ''));
                else if (l.trim()) break;
                else if (head.length) head.push('');
            }
            // The comment at the top of the file describes the module, unless it is the first theorem's description.
            const firstDesc = own.length ? own.reduce((a, b) => (a.line < b.line ? a : b)).desc : '';
            const about = head.join('\n').trim();
            const imports = importsOf(text);
            const importedBy = [
                ...new Set(L.decls.filter((d) => importsOf(L.files[d.file] ?? '').includes(m)).map((d) => d.module)),
            ];
            const modBtn = (x: string) =>
                `<button type="button" class="chip" data-module="${esc(x)}">${esc(x)}</button>`;
            body =
                (about && about !== firstDesc ? `<p class="desc">${esc(about)}</p>` : '') +
                actions() +
                more(
                    'module',
                    `<dl class="facts"><dt>Package</dt><dd>${pkgs.map(pkgLine).join('<br>')}</dd><dt>File</dt><dd><code>${esc(relFile(file))}</code></dd>` +
                        `<dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${decls.length - ax}</dd></dl>` +
                        `<h3>Imports</h3>${imports.length ? `<div class="chips">${imports.map(modBtn).join('')}</div>` : '<p class="note">Nothing.</p>'}` +
                        `<h3>Imported by</h3>${importedBy.length ? `<div class="chips">${importedBy.map(modBtn).join('')}</div>` : '<p class="note">No module in what is loaded.</p>'}` +
                        theorems,
                );
        } else {
            body =
                `<div class="chips">${mods.map((x) => `<button type="button" class="chip" data-module="${esc(x)}">${esc(x.slice(m.length + 1))}</button>`).join('')}</div>` +
                actions() +
                more(
                    'module',
                    `<dl class="facts"><dt>Packages</dt><dd>${pkgs.map(pkgLine).join('<br>')}</dd><dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${decls.length - ax}</dd></dl>` +
                        theorems,
                );
        }
        $('side').innerHTML =
            `<div class="side-head"><span class="badge mod">${isModule ? 'Module' : 'Modules'}</span><span class="grow"></span>` +
            `<button type="button" class="x" data-act="close" aria-label="Close">×</button></div>` +
            `<h2><code class="modname">${esc(m)}</code></h2>` +
            body;
    }

    // ---------- New module ----------

    /** Adding a module to this package: a new file, named by its module name, with an optional description. */
    function openModuleForm() {
        state.form = { mode: 'module' };
        if (state.view !== 'beliefs') setView('beliefs');
        const none = !Object.keys(state.files).length;
        $('side').innerHTML = `<form id="form" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>New module in ${esc(titleOf(MINE))}</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      ${none ? '<p class="reading">Theorems are written in modules. This package has none yet.</p>' : ''}
      <label for="m-name">Name</label>
      <input id="m-name" placeholder="Stances">
      <p class="reading" id="m-file"></p>
      <label for="m-desc">Description <span>optional, kept as a comment at the top of the file</span></label>
      <textarea id="m-desc" rows="3" placeholder="What this module is for"></textarea>
      <p class="status" id="m-status" aria-live="polite"></p>
      <div class="actions"><button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="m-add" disabled>Add module</button></div>
    </form>`;
        $('form').addEventListener('input', checkModuleForm);
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void addModule();
        });
        document.body.classList.add('composing');
        checkModuleForm();
        const i = field('m-name');
        i.focus();
        i.selectionStart = i.selectionEnd = i.value.length;
    }

    let moduleDraft: { name: string; file: string; text: string } | null = null;
    function checkModuleForm() {
        const name = field('m-name').value.trim();
        const st = $('m-status');
        const set = (cls: string, text: string) => {
            st.className = `status ${cls}`;
            st.textContent = text;
        };
        moduleDraft = null;
        field('m-add').disabled = true;
        const parts = name.split('.');
        const file = `${parts.join('/')}.ul`;
        $('m-file').textContent = parts.every((p) => p) ? `File: ${file}` : '';
        if (!name) return set('', 'Give it a name.');
        const bad = parts.find((p) => !/^[A-Za-z0-9_']+$/.test(p));
        if (bad !== undefined)
            return set(
                'bad',
                bad
                    ? `'${bad}' can't be part of a module name: use letters, digits, _ and ', with dots between parts.`
                    : 'A module name has no empty parts: no dot at the start or end, and no two dots together.',
            );
        const taken = Object.keys(state.files).includes(file) || state.loaded.decls.some((d) => d.module === name);
        if (taken) return set('bad', `There is already a module ${name}.`);
        const desc = field('m-desc').value.trim();
        const text = desc
            ? `${desc
                  .split('\n')
                  .map((l) => `# ${l.trim()}`.trimEnd())
                  .join('\n')}\n`
            : '';
        const L = check(file, text);
        if (L.problems.length) return set('bad', clean(L.problems[0]!.message));
        moduleDraft = { name, file, text };
        field('m-add').disabled = false;
        set('ok', 'Ready.');
    }

    async function addModule() {
        if (!moduleDraft) return;
        const { name, file, text } = moduleDraft;
        moduleDraft = null;
        field('m-add').disabled = true;
        try {
            await save(file, text);
        } catch (e) {
            $('m-status').className = 'status bad';
            $('m-status').textContent = writeFailed(e);
            return;
        }
        state.form = null;
        moduleDraft = null;
        document.body.classList.remove('composing');
        state.sel = null;
        state.modSel = name;
        state.lastModule = name;
        render();
    }

    // ---------- Side panel: a theorem ----------

    // Each theorem selected besides the one clicked last has a pop-up of its own, beside it: they are made here, and
    // put away when it is no longer selected.
    const alsoPops = new Map<string, HTMLElement>();
    function renderAlso(keys: string[], L: Load) {
        for (const [k, el] of alsoPops)
            if (!keys.includes(k)) {
                el.remove();
                alsoPops.delete(k);
            }
        let after: Element = $('side');
        for (const k of keys) {
            let el = alsoPops.get(k);
            if (!el) {
                el = document.createElement('aside');
                el.className = 'also-pop';
                el.dataset.key = k;
                alsoPops.set(k, el);
            }
            after.after(el);
            after = el;
            el.innerHTML = theoremPop(L.byKey.get(k)!, L, true);
        }
    }

    function renderSide(): void {
        if (state.form) return renderAlso([], currentLoad()); // the form stays as it is while it is open
        $('side').scrollTop = 0;
        const L = currentLoad();
        const keys = chosen();
        renderAlso(keys.length > 1 ? keys.slice(0, -1) : [], L);
        if (!state.sel && state.modSel) return renderModuleSide(state.modSel);
        const d = state.sel ? L.byKey.get(state.sel) : undefined;
        if (!d) return renderSetSide();
        $('side').innerHTML = theoremPop(d, L, keys.length > 1);
    }

    /**
     * A theorem's pop-up. First, the theorem as Unilog has it: its proposition and its proof, as written, and its
     * name; the laid-out readings, and the rest, are under More. One of `several` selected closes on its own.
     */
    function theoremPop(d: Theorem, L: Load, several: boolean): string {
        const browse = state.scope.kind === 'browse';
        const pkg = pkgOf(d);
        const mine = pkg === MINE && !browse && editable();
        const contra = d.prop === 'false';
        // Where a copy, or a refutation, can go: the package folders that are open.
        const targets = state.open.filter(isLocal);
        const link = (k: string) => {
            const x = L.byKey.get(k);
            return `<li><button type="button" data-key="${esc(k)}">${x ? dot(pkgOf(x)) : ''}<span>${x ? reading(x.view || x.prop) : esc(k)}<small>${esc(k)}</small></span></button></li>`;
        };
        const rests = d.restsOn.filter((k) => k !== d.key);
        const usedBy = L.usedBy.get(d.key) || [];
        const source =
            (d.desc
                ? `${d.desc
                      .split('\n')
                      .map((l) => `# ${l}`.trimEnd())
                      .join('\n')}\n`
                : '') + d.src;
        const written = d.parts?.prop;
        const proof = d.parts ? d.parts.proof : d.kind === 'inference' ? d.src : '';
        const box = (label: string, code: string, note = '') =>
            `<h3>${label}</h3><div class="formal"><code>${esc(code)}</code><button type="button" data-copy="${esc(code)}">Copy</button></div>${note}`;
        const copies = mine
            ? ''
            : targets
                  .map(
                      (t) =>
                          `<button type="button" class="ghost" data-act="copy-in" data-ws="${esc(t)}">Edit a copy in ${esc(titleOf(t))}</button>`,
                  )
                  .join('');
        return (
            `<div class="side-head"><span class="badge ${contra ? 'contra' : browse ? 'browse' : d.kind === 'axiom' ? 'ax' : 'inf'}" style="--c:${colorOf(pkg)}">${browse ? 'Outside the set · ' : ''}${contra ? '⊥ Contradiction' : d.kind === 'axiom' ? 'Axiom' : '∴ Inference'}</span>` +
            `<span class="grow"></span>${mine ? `<button type="button" class="ghost small" data-act="edit">Edit</button>` : ''}` +
            (several
                ? `<button type="button" class="x" data-act="unchoose" data-key="${esc(d.key)}" aria-label="Close this one">×</button></div>`
                : `<button type="button" class="x" data-act="close" aria-label="Close">×</button></div>`) +
            `<div class="fields">` +
            box(
                'Proposition',
                written || d.prop,
                written ? '' : `<p class="note">Not written in the file: Unilog works it out from the proof.</p>`,
            ) +
            (d.kind === 'inference' ? box('Proof', proof) : '') +
            box('Name', d.name) +
            `</div>` +
            (contra && !browse ? refuteSection(d, L, rests, targets) : '') +
            more(
                // Alone, More stays open for every theorem once opened; with several, each pop-up has its own.
                several ? `theorem:${d.key}` : 'theorem',
                (d.desc ? `<h3>Description</h3><p class="desc">${esc(d.desc)}</p>` : '') +
                    `<h3>Proposition, laid out</h3><div class="laid-out">${statement(d)}</div>` +
                    (d.proof
                        ? `<h3>Proof, step by step</h3><div class="steps">${steps(d.proof, (k) => L.byKey.get(k))}</div>`
                        : '') +
                    `<dl class="facts"><dt>Module</dt><dd>${esc(d.module)}</dd>` +
                    `<dt>Package</dt><dd>${dot(pkg)}${isLocal(pkg) ? `${esc(pkg)}${mine ? ' (this draft)' : ''}` : `<code>${esc(tagOf(pkg))}</code>`}</dd><dt>File</dt><dd><code>${esc(relFile(d.file))}:${d.line}</code></dd></dl>` +
                    (d.kind === 'axiom'
                        ? ''
                        : `<h3>Rests on ${rests.length} axiom${rests.length === 1 ? '' : 's'}</h3><ul class="links">${rests.map(link).join('')}</ul>`) +
                    `<h3>Used by ${usedBy.length}</h3>` +
                    (usedBy.length
                        ? `<ul class="links">${usedBy.map(link).join('')}</ul>`
                        : `<p class="note">Nothing uses it yet.</p>`) +
                    `<div class="btn-row"><button type="button" class="ghost" data-copy="${esc(source)}">Copy source</button>${copies}</div>`,
            )
        );
    }

    /** The belief set being worked in, once its name is clicked: what it is, and what can be done with it. */
    function renderSetSide() {
        if (!MINE || !state.setSel) return void ($('side').innerHTML = '');
        const r = MINE,
            L = state.loaded,
            all = L.decls;
        const ax = all.filter((x) => x.kind === 'axiom').length;
        const own = all.filter((d) => pkgOf(d) === r).length;
        const contras = all.filter((d) => d.prop === 'false');
        const l = locals.get(r);
        const link = (d: Theorem) =>
            `<li><button type="button" data-key="${esc(d.key)}">${dot(pkgOf(d))}<span>${esc(d.name)}<small>${esc(d.key)} · rests on ${d.restsOn.length} axiom${d.restsOn.length === 1 ? '' : 's'}</small></span></button></li>`;
        $('side').innerHTML =
            `<div class="side-head"><span class="badge root" style="--c:${colorOf(r)}">${l ? 'Draft' : 'Belief set'}</span><span class="grow"></span>` +
            `<button type="button" class="x" data-act="close" aria-label="Close">×</button></div>` +
            `<h2>${esc(titleOf(r))}</h2>` +
            (contras.length
                ? `<p class="note contra-note">It proves <b>false</b>: what ${contras.length === 1 ? 'this rests' : 'these rest'} on can't all be true together.</p><ul class="links">${contras.map(link).join('')}</ul>`
                : '') +
            `<div class="btn-row">` +
            (l
                ? `<button class="ghost" type="button" data-act="pack" data-ws="${esc(r)}" title="dpm pack: its package goes into the IPFS node, where other drafts can depend on it">Pack</button>` +
                  `<button class="ghost" type="button" data-act="deps" data-ws="${esc(r)}">Dependencies</button>`
                : '') +
            `<button class="ghost" type="button" data-act="close-ws" data-ws="${esc(r)}">Close</button>` +
            `</div>` +
            packedLine(r) +
            more(
                'set',
                `<dl class="facts">${l ? `<dt>Folder</dt><dd><code>${esc(l.path)}</code></dd>` : ''}` +
                    `<dt>Theorems</dt><dd>${all.length}: ${own} its own, ${all.length - own} from what it depends on</dd>` +
                    `<dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${all.length - ax}</dd>` +
                    `<dt>Depends on</dt><dd>${
                        depsOf(r)
                            .map((m) => esc(titleOf(m)))
                            .join('; ') || 'nothing'
                    }</dd></dl>` +
                    `<div class="legend"><span><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-ax"/></svg>Axiom</span><span><svg viewBox="-10 -10 20 20"><circle r="7" class="lg-inf"/><text y="3.5">∴</text></svg>Inference</span><span><svg viewBox="-10 -10 20 20"><circle r="8" class="lg-contra"/><text y="3.5">⊥</text></svg>Contradiction</span></div>`,
            );
    }

    /** On a contradiction: what keeping a refutation of it in each of the open package folders would say. */
    function refuteSection(d: Theorem, S: Load, rests: string[], targets: string[]) {
        const R = refutation(d, S.byKey);
        const intro =
            `<p class="note contra-note">This set proves <b>false</b>, so the ${rests.length} axiom${rests.length === 1 ? '' : 's'} it rests on can't all be true together. ` +
            `Any belief set can keep that as one theorem: <i>if all of these, then false</i>. It is true by logic alone, so keeping it believes none of them, and needs no import or dependency.</p>`;
        const premises = `<ol class="premises">${R.hyps
            .map((k) => {
                const x = S.byKey.get(k);
                return `<li>${x ? reading(x.view || x.prop) : esc(k)}<small>${esc(k)}</small></li>`;
            })
            .join('')}</ol>`;
        const others = targets.filter((t) => t !== MINE);
        const buttons = others
            .map(
                (t) =>
                    `<button type="button" class="primary small" data-act="refute" data-ws="${esc(t)}">Keep it in ${esc(titleOf(t))}</button>`,
            )
            .join('');
        return (
            intro +
            `<div class="refute"><span>These can't all be true:</span>${premises}` +
            (others.length
                ? `<div class="btn-row">${buttons}</div>`
                : `<p class="note">Open another draft beside this one to keep it there.</p>`) +
            `</div>`
        );
    }

    /** Keeps a refutation of the selected contradiction in belief set t: opens New theorem there, filled in. */
    function keepRefutation(t: string) {
        const S = currentLoad(),
            src = MINE;
        const d = state.sel ? S.byKey.get(state.sel) : undefined;
        if (!d) return;
        const R = refutation(d, S.byKey);
        const hyp = (k: string) => S.byKey.get(k)!;
        activate(t);
        render();
        const mods = modulesOf(t);
        const tm = state.lastModule && mods.includes(state.lastModule) ? state.lastModule : mods[0];
        const pkgs = [...new Set(R.hyps.map((k) => pkgOf(hyp(k))))].map((p) =>
            isLocal(p) ? p : `${modulesOf(p).join(', ')} (${cidOf(p)})`,
        );
        const first = R.hyps[0] ?? '';
        const one = R.hyps.length === 1;
        const name = one ? `not_${hyp(first).name}` : `${d.name}_refuted`;
        const desc = one
            ? `${hyp(first).key}, from ${pkgs[0]}, is false: on its own it proves false (${d.key}, in ${titleOf(src)}).`
            : `These ${R.hyps.length} beliefs can't all be true: together they prove false (${d.key}, in ${titleOf(src)}). They come from ${pkgs.join(', ')}.`;
        openForm('new', { name, parts: { prop: R.prop, proof: R.proof }, prop: R.prop, desc }, tm);
    }

    // ---------- Writing a theorem: new, or editing one ----------

    const fileOfModule = (mod: string) => Object.keys(state.files).find((f) => moduleOfPath(f) === mod);

    /** New theorem, in the set being worked in (or, when browsing outside every set, in the first open one). */
    function openNew() {
        if (!state.open.length) return; // nothing to write in: + Open or create first
        if (!editable()) {
            const t = state.open.find(isLocal) || FIRST;
            loadOf(t);
            activate(t);
            render();
        }
        openForm('new');
    }

    /** What a new theorem starts from: a theorem to copy, or a refutation to keep. */
    interface Start {
        name: string;
        prop: string;
        desc: string;
        parts: { prop: string; proof: string } | null;
    }

    function openForm(mode: 'new' | 'edit', from?: Start, inModule?: string) {
        const d = mode === 'edit' && state.sel ? state.loaded.byKey.get(state.sel) : undefined;
        if (mode === 'edit' && !d?.parts) {
            alert(
                'This theorem shares its lines with another, so Revival cannot edit it on its own. Edit the file in a text editor.',
            );
            return;
        }
        const mods = Object.keys(state.files).map(moduleOfPath);
        if (!d && !mods.length) return openModuleForm(); // a theorem needs a module to go in
        state.form = { mode, key: d?.key };
        if (state.view !== 'beliefs') setView('beliefs');
        const selMod = state.sel ? state.loaded.byKey.get(state.sel)?.module : undefined;
        // It goes where the person is looking: the module they picked, are viewing, or last added to.
        const prefer = [
            inModule,
            state.modSel,
            state.scope.kind === 'module' ? state.scope.name : undefined,
            selMod,
            state.lastModule,
        ].find((m): m is string => !!m && mods.includes(m));
        const curMod = d ? d.module : prefer || mods[0];
        $('side').innerHTML = `<form id="form" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>${mode === 'new' ? `New theorem in ${esc(titleOf(MINE))}` : 'Edit theorem'}</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      <label for="f-name">Name</label>
      <input id="f-name" placeholder="lying_harms_trust">
      <label for="f-prop">Proposition <span>what it claims. Given a proof, Unilog can work it out.</span></label>
      <input id="f-prop" placeholder="\\X. lies X => harms_trust X">
      <div class="ins-row"><button type="button" data-ins="\\X. ">for every X</button><button type="button" data-ins=" => ">if … then</button><button type="button" data-ins=" => false">not</button></div>
      <p class="reading" id="f-reading"></p>
      <div id="f-infer"></div>
      <label for="f-proof">Proof <span>leave empty for an axiom</span></label>
      <textarea id="f-proof" rows="2" placeholder="Empty: an axiom"></textarea>
      <div id="f-imports"></div>
      <label for="f-desc">Description <span>optional, kept as a comment above it</span></label>
      <textarea id="f-desc" rows="2" placeholder="What it means, in your words"></textarea>
      <label for="f-module">Module</label>
      ${d ? `<p class="fixed" id="f-module" data-value="${esc(d.module)}">${esc(d.module)} <span>${esc(localPath(d.file))}</span></p>` : `<select id="f-module">${mods.map((m) => `<option${m === curMod ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>`}
      <div id="f-symbols"></div>
      <p class="status" id="f-status" aria-live="polite"></p>
      <details class="gen"><summary>Source Revival will write</summary><pre class="src" id="f-src"></pre></details>
      <div class="actions">${mode === 'edit' ? '<button type="button" class="ghost danger" data-act="delete">Delete</button><span class="grow"></span>' : ''}
        <button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="f-add" disabled>${mode === 'new' ? 'Add theorem' : 'Save'}</button></div>
    </form>`;
        if (d?.parts) {
            field('f-name').value = d.name;
            field('f-prop').value = d.parts.prop;
            field('f-proof').value = d.parts.proof;
            field('f-desc').value = d.desc;
        }
        if (from) {
            // A copy of a theorem from another package, to change here. Its proof may need that module imported.
            field('f-name').value = state.loaded.byKey.has(`${formModule()}.${from.name}`)
                ? `my_${from.name}`
                : from.name;
            field('f-prop').value = from.parts?.prop || from.prop;
            field('f-proof').value = from.parts?.proof || '';
            field('f-desc').value = from.desc;
        }
        $('form').addEventListener('input', checkForm);
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void saveForm();
        });
        document.body.classList.add('composing');
        checkForm();
        field('f-name').focus();
    }

    function closeForm() {
        state.form = null;
        draft = null;
        document.body.classList.remove('composing');
        renderSide();
    }

    const formModule = (): string => {
        const el = $('f-module');
        return el instanceof HTMLSelectElement ? el.value : (el.dataset.value ?? '');
    };

    /** The file with the theorem being edited replaced by `text` (or removed, for null), or with `text` added at the end. */
    function withDecl(file: string, text: string | null): string {
        const cur = state.files[file] ?? '';
        if (state.form?.mode === 'edit' && state.form.key) {
            const d = state.loaded.byKey.get(state.form.key);
            if (d) return replaceSpan(cur, d, text);
        }
        return text === null ? cur : appendDecl(cur, text);
    }

    const check = (file: string, text: string) => loadTree(MINE, { ...state.files, [file]: text });

    function checkForm() {
        const name = field('f-name').value.trim(),
            prop = field('f-prop').value.trim(),
            proof = field('f-proof').value.trim(),
            desc = field('f-desc').value;
        const mod = formModule();
        const file = fileOfModule(mod) ?? '';
        const st = $('f-status');
        draft = null;
        field('f-add').disabled = true;
        $('f-reading').innerHTML = prop ? reading(prop) : '';
        $('f-symbols').innerHTML = '';
        $('f-infer').innerHTML = '';
        $('f-imports').innerHTML = '';
        $('f-src').textContent = name && (prop || proof) ? declText(name, prop, proof, desc) : '';
        const set = (cls: string, text: string) => {
            st.className = `status ${cls}`;
            st.textContent = text;
        };
        if (!name && !prop && !proof)
            return set('', 'Give it a name, then a proposition, a proof, or both. Unilog checks it as you type.');
        if (!/^[a-z0-9][A-Za-z0-9_']*$/.test(name))
            return set('bad', "A name starts with a lowercase letter or a digit, then letters, digits, _ or '.");
        const key = `${mod}.${name}`;
        if (key !== state.form?.key && state.loaded.byKey.has(key))
            return set('bad', `${mod} already has a theorem named ${name}.`);
        if (!prop && !proof) return set('', 'Now the proposition, or a proof for Unilog to work it out from.');
        if (prop) {
            const perr = Unilog.propositionError(prop);
            if (perr) return set('bad', perr.replace(/^<query>:/, 'At '));
            symbols(prop);
        }
        const text = withDecl(file, declText(name, prop, proof, desc));
        const L = check(file, text);
        const err = L.problems[0];
        if (err) {
            set('bad', clean(err.message));
            if (proof) {
                suggestImports(proof, file, mod);
                if (prop) {
                    // The proof may check on its own and prove something other than what was written.
                    const alt = check(file, withDecl(file, declText(name, '', proof, desc)));
                    const p = !alt.problems.length && alt.byKey.get(key)?.prop;
                    if (p) inferred(p, 'The proof checks, but it proves something else:', 'Use that instead');
                }
            }
            return;
        }
        const d = L.byKey.get(key);
        if (!d) return set('bad', `${key} didn't load.`);
        draft = { file, text, key };
        field('f-add').disabled = false;
        if (!prop) {
            inferred(d.prop, 'Unilog works out that it proves:', 'Fill it in');
            symbols(d.prop);
        }
        if (d.kind === 'axiom') set('ok', 'Unilog: an axiom. It has no proof, so it is held without argument.');
        else if (!d.restsOn.length)
            set(
                'ok',
                'Unilog: an inference that rests on no axioms. It is true by logic alone, whatever anyone believes.',
            );
        else
            set(
                'ok',
                `Unilog: an inference. The proof checks, and it rests on ${d.restsOn.length} axiom${d.restsOn.length === 1 ? '' : 's'}: ${d.restsOn.join(', ')}.`,
            );
    }

    function inferred(prop: string, label: string, button: string) {
        $('f-infer').innerHTML =
            `<div class="infer"><span>${esc(label)}</span><b>${reading(prop)}</b><code>${esc(prop)}</code>` +
            `<button type="button" class="ghost small" data-fill="${esc(prop)}">${esc(button)}</button></div>`;
    }

    function knownAtoms() {
        const n = new Map<string, number>();
        for (const d of state.loaded.decls) {
            try {
                for (const a of atomsOf(Unilog.syntax(d.prop))) n.set(a, (n.get(a) || 0) + 1);
            } catch {
                // A proposition Unilog printed always parses; skip it if not.
            }
        }
        return n;
    }
    function symbols(prop: string) {
        const known = knownAtoms();
        let atoms: string[];
        try {
            atoms = [...atomsOf(Unilog.syntax(prop))];
        } catch {
            return;
        }
        $('f-symbols').innerHTML = atoms
            .map((a) => {
                if (known.has(a)) return `<span>${esc(a)} · in ${known.get(a)}</span>`;
                const near = [...known.keys()].find((k) => editDistance(k, a) <= 2 && k !== a);
                return `<span class="new">${esc(a)} · new${near ? `: did you mean ${esc(near)}?` : ', used nowhere else'}</span>`;
            })
            .join('');
    }

    /** Modules the proof names but the module being written in doesn't import, each with a button to import it. */
    function suggestImports(proof: string, file: string, mod: string) {
        const L = state.loaded;
        const imported = new Set([mod, ...importsOf(state.files[file] ?? '')]);
        const modules = new Set(L.decls.map((d) => d.module));
        const want = new Map<string, Set<string>>(); // module -> the names that need it
        const need = (m: string, tok: string) => (want.get(m) || want.set(m, new Set()).get(m)!).add(tok);
        for (const tok of proof.match(/[A-Za-z0-9_'.]+/g) || []) {
            const parts = tok.split('.');
            if (parts.length > 1) {
                const m = parts.slice(0, -1).join('.');
                if (modules.has(m) && !imported.has(m)) need(m, tok);
                continue;
            }
            const has = L.decls.filter((d) => d.name === tok);
            if (has.length && !has.some((d) => imported.has(d.module))) for (const d of has) need(d.module, tok);
        }
        $('f-imports').innerHTML = [...want]
            .map(
                ([m, names]) =>
                    `<div class="imp"><span><code>${esc([...names].join(', '))}</code> is in <b>${esc(m)}</b>, which ${esc(mod)} doesn't import.</span>` +
                    `<button type="button" class="ghost small" data-import="${esc(m)}">Import ${esc(m)}</button></div>`,
            )
            .join('');
    }

    async function addImport(m: string) {
        const file = fileOfModule(formModule());
        if (!file) return;
        const text = withImport(state.files[file] ?? '', m);
        const L = check(file, text);
        const bad = (msg: string) => {
            $('f-status').className = 'status bad';
            $('f-status').textContent = msg;
        };
        if (L.problems.length) return bad(`Importing ${m} doesn't check: ${clean(L.problems[0]!.message)}`);
        try {
            await save(file, text);
        } catch (e) {
            return bad(writeFailed(e));
        }
        checkForm();
        $('f-status').insertAdjacentHTML(
            'afterbegin',
            `<span class="done">Added <code>import ${esc(m)};</code> to ${esc(file)}.</span>\n`,
        );
    }

    /**
     * A click on a theorem: while writing one, it puts the name in the proof; otherwise it selects it. From anywhere
     * but the graph itself (`reveal`), the graph brings it into view if it is out of view.
     */
    function pick(key: string, reveal = true) {
        if (!state.form) return select(key, reveal);
        if (!writing()) return;
        const d = currentLoad().byKey.get(key);
        if (!d) return;
        const f = field('f-proof');
        const s = f.selectionStart ?? f.value.length,
            e = f.selectionEnd ?? s;
        const before = f.value.slice(0, s),
            after = f.value.slice(e);
        const ins =
            (before && !/[\s(]$/.test(before) ? ' ' : '') + d.name + (after && !/^[\s)]/.test(after) ? ' ' : '');
        f.value = before + ins + after;
        f.focus();
        f.selectionStart = f.selectionEnd = s + ins.length;
        tgraph.flash(gid(key));
        checkForm();
    }

    async function saveForm() {
        if (!draft) return;
        const { file, text, key } = draft;
        const wasNew = state.form?.mode === 'new';
        draft = null;
        field('f-add').disabled = true;
        try {
            await save(file, text);
        } catch (e) {
            $('f-status').className = 'status bad';
            $('f-status').textContent = writeFailed(e);
            return;
        }
        state.form = null;
        draft = null;
        document.body.classList.remove('composing');
        state.sel = key;
        state.lastModule = key.slice(0, key.lastIndexOf('.'));
        const saved = state.loaded.byKey.get(key);
        if (state.scope.kind === 'browse' || !saved || !inScope(saved)) state.scope = { kind: 'all' };
        render();
        tgraph.reveal(gid(key));
        if (wasNew) tgraph.flash(gid(key));
        const el = document.querySelector(`.card[data-key="${CSS.escape(key)}"]`);
        if (el) {
            el.classList.add('flash');
            el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
    }

    async function deleteTheorem(btn: HTMLElement) {
        const d = state.form?.key ? state.loaded.byKey.get(state.form.key) : undefined;
        if (!d) return;
        const users = state.loaded.usedBy.get(d.key) || [];
        const say = (text: string) => {
            $('f-status').className = 'status bad';
            $('f-status').textContent = text;
        };
        if (users.length)
            return say(
                `Can't delete it: ${users.join(', ')} ${users.length === 1 ? 'uses' : 'use'} it. Change or delete ${users.length === 1 ? 'that' : 'those'} first.`,
            );
        if (btn.dataset.sure !== 'yes') {
            btn.dataset.sure = 'yes';
            btn.textContent = 'Click again to delete';
            return;
        }
        const file = localPath(d.file);
        const text = withDecl(file, null);
        const L = check(file, text);
        if (L.problems.length) return say(clean(L.problems[0]!.message));
        try {
            await save(file, text);
        } catch (e) {
            return say(writeFailed(e));
        }
        state.form = null;
        state.sel = null;
        document.body.classList.remove('composing');
        render();
    }

    // ---------- Opening belief sets, and new packages ----------

    /** Takes in a folder as it was read from disk. One opened before keeps its name; a new one gets its folder's
     * name, or, if an open folder already has that, the name with a number after it. */
    function takeIn(o: Opened): string {
        addPackages(o.packages);
        let name = [...locals.values()].find((f) => f.path === o.folder.path)?.name;
        if (!name) {
            const base = o.folder.name.replace(/[^\w.-]+/g, '-') || 'folder';
            name = base;
            for (let i = 2; known(name); i++) name = `${base}-${i}`;
        }
        locals.set(name, { ...o.folder, name });
        FIRST ||= name;
        return name;
    }
    /** Whether a folder read again differs from what Revival has. */
    const changedOnDisk = (o: Opened) => {
        const was = [...locals.values()].find((f) => f.path === o.folder.path);
        return (
            !was ||
            JSON.stringify([was.deps, was.files]) !== JSON.stringify([o.folder.deps, o.folder.files]) ||
            o.packages.some((p) => !byName.has(p.cid))
        );
    };
    /** Reads an open folder again, after it changed on disk: true if anything in it did. */
    async function reread(path: string): Promise<boolean> {
        const o = await host.open(path);
        if (!changedOnDisk(o)) return false;
        takeIn(o);
        refresh();
        return true;
    }
    /**
     * Writes a module file of the draft being worked in (or deletes it: `text` null), then reads the folder again:
     * Revival shows what is on disk, and nothing else. Throws if it can't be written.
     */
    async function save(file: string, text: string | null): Promise<void> {
        const at = local(MINE).path;
        await host.write(at, file, text);
        await reread(at);
    }
    const writeFailed = (e: unknown) => `Revival couldn't write it to disk: ${(e as Error).message}`;
    /** After a folder changed: every belief set is loaded again, as it is needed. */
    function refresh() {
        state.loads.clear();
        state.browse.clear();
        if (!MINE) return;
        state.files = filesOf(MINE);
        reload();
        if (!state.loads.has(MINE)) state.loads.set(MINE, state.loaded);
    }
    const openStatus = (text: string, bad = false) => {
        const el = document.getElementById('o-status');
        if (!el) return;
        el.className = `status${bad ? ' bad' : ''}`;
        el.textContent = text;
    };
    /** Opens folders, each as a belief set beside the others, and works in the first. */
    function show(names: string[]) {
        for (const n of names) if (!state.open.includes(n)) state.open.push(n);
        refresh();
        state.form = null;
        document.body.classList.remove('composing');
        activate(names[0]!);
        state.scope = { kind: 'all' };
        state.sel = null;
        state.modSel = null;
        if (state.view !== 'beliefs') setView('beliefs', true);
        else render(true);
    }
    async function openPath(path: string) {
        openStatus('Opening…');
        try {
            show([takeIn(await host.open(path))]);
        } catch (e) {
            openStatus((e as Error).message, true);
        }
    }
    async function openSamples() {
        openStatus('Opening the samples…');
        try {
            const { folders, pinned } = await host.samples();
            addPackages(pinned);
            show(folders.map(takeIn));
        } catch (e) {
            openStatus((e as Error).message, true);
        }
    }

    const closedRow = (n: string) =>
        `<li><button type="button" data-act="open-pkg" data-pkg="${esc(n)}">${dot(n)}<span>${esc(titleOf(n))}<small>${esc(locals.get(n)?.path ?? '')}</small></span></button></li>`;
    const closedSets = () => [...locals.keys()].filter((n) => !state.open.includes(n));

    function openOpenPanel() {
        state.form = { mode: 'open' };
        if (state.view !== 'beliefs') setView('beliefs');
        const closed = closedSets();
        $('side').innerHTML = `<div id="form" class="open-panel">
      <div class="side-head"><h2>Open or create</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      <div class="btn-row"><button type="button" class="primary" data-act="pick-open">Open a draft folder…</button><button type="button" class="ghost" data-act="new-pkg">+ New draft</button><button type="button" class="ghost" data-act="open-samples">Open the samples</button></div>
      <p class="status" id="o-status" aria-live="polite"></p>
      ${closed.length ? `<h3>Opened before, now closed</h3><ul class="links">${closed.map(closedRow).join('')}</ul>` : ''}
      ${nodeLine()}</div>`;
        document.querySelector<HTMLElement>('[data-act="pick-open"]')?.focus();
    }
    async function pickAndOpen() {
        const dir = await pickFolder(
            {
                title: 'Open a draft folder',
                choose: 'Open',
                can: (l) => (l.package ? true : 'Choose a draft folder: they are marked draft.'),
            },
            pickerAt ?? (draftsArea() || undefined),
        );
        if (dir) await openPath(dir);
    }

    // ---------- The folder picker: how every folder is chosen. Nobody types a path. ----------

    // Where the picker was last: it opens there again, until Revival closes.
    let pickerAt: string | undefined;

    interface Pick {
        title: string;
        /** The choose button's text. */
        choose: string;
        /** Whether this folder can be chosen: true, or why not. */
        can: (l: FolderList) => true | string;
        /** Whether to offer + New folder. */
        newFolder?: boolean;
    }
    /**
     * Asks for a folder, in a dialog over the window: it starts at `start` (or the home folder), and each folder in
     * it is a click away. Gives the folder chosen, or null.
     */
    function pickFolder(p: Pick, start?: string): Promise<string | null> {
        const opener = document.activeElement as HTMLElement | null;
        return new Promise((done) => {
            const back = document.createElement('div');
            back.id = 'picker';
            back.className = 'picker-back';
            back.innerHTML = `<div class="picker" role="dialog" aria-modal="true" aria-labelledby="picker-title">
          <div class="side-head"><h2 id="picker-title">${esc(p.title)}</h2><button type="button" class="x" data-pick="cancel" aria-label="Close">×</button></div>
          <nav class="crumbs" aria-label="Where you are"></nav>
          <ul class="picker-list"></ul>
          <p class="status" aria-live="polite"></p>
          <div class="actions">${p.newFolder ? `<button type="button" class="ghost" data-pick="new">+ New folder</button>` : ''}<span class="grow"></span><button type="button" class="ghost" data-pick="cancel">Cancel</button><button type="button" class="primary" data-pick="choose" disabled>${esc(p.choose)}</button></div>
        </div>`;
            document.body.append(back);
            const q = <T extends HTMLElement>(sel: string) => back.querySelector<T>(sel)!;
            const say = (text: string, cls = '') => {
                q('.status').className = `status ${cls}`;
                q('.status').textContent = text;
            };
            let list: FolderList | undefined;
            const draw = (l: FolderList) => {
                list = l;
                pickerAt = l.path;
                back.dataset.path = l.path;
                q('.crumbs').innerHTML =
                    `<button type="button" class="home" data-go="${esc(l.home)}">Home</button>` +
                    l.crumbs
                        .map(
                            (c, i) =>
                                `<button type="button" data-go="${esc(c.path)}"${i === l.crumbs.length - 1 ? ' aria-current="true"' : ''}>${esc(c.name)}</button>`,
                        )
                        .join('<span aria-hidden="true">›</span>');
                q('.picker-list').innerHTML = l.folders.length
                    ? l.folders
                          .map(
                              (f) =>
                                  `<li><button type="button" data-go="${esc(f.path)}" data-name="${esc(f.name)}"><span class="folder" aria-hidden="true"></span>${esc(f.name)}${f.package ? `<span class="tag">draft</span>` : ''}</button></li>`,
                          )
                          .join('')
                    : `<li class="none">No folders in here.</li>`;
                const ok = p.can(l);
                q<HTMLButtonElement>('[data-pick="choose"]').disabled = ok !== true;
                say(ok === true ? '' : ok);
            };
            const go = async (to?: string) => {
                try {
                    draw(await host.folders(to));
                } catch (e) {
                    // Where it would start is gone: start at home instead.
                    if (!list && to !== undefined) return go();
                    say((e as Error).message, 'bad');
                }
            };
            const newFolder = () => {
                if (!list || back.querySelector('.new-folder')) return;
                const row = document.createElement('li');
                row.innerHTML = `<form class="new-folder" autocomplete="off" spellcheck="false"><span class="folder" aria-hidden="true"></span><input aria-label="The new folder's name" value="drafts"><button type="submit" class="primary small">Make it</button></form>`;
                q('.picker-list').prepend(row);
                const input = row.querySelector('input')!;
                input.select();
                row.querySelector('form')!.addEventListener('submit', (e) => {
                    e.preventDefault();
                    host.makeFolder(list!.path, input.value).then(
                        (made) => go(made),
                        (err: Error) => say(err.message, 'bad'),
                    );
                });
            };
            const close = (chosen: string | null) => {
                back.remove();
                document.removeEventListener('keydown', key, true);
                opener?.focus();
                done(chosen);
            };
            const key = (e: KeyboardEvent) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                close(null);
            };
            document.addEventListener('keydown', key, true);
            back.addEventListener('click', (e) => {
                if (e.target === back) return close(null);
                const b = (e.target as Element).closest<HTMLElement>('[data-go], [data-pick]');
                if (!b) return;
                if (b.dataset.go) return void go(b.dataset.go);
                if (b.dataset.pick === 'cancel') close(null);
                if (b.dataset.pick === 'choose' && list) close(list.path);
                if (b.dataset.pick === 'new') newFolder();
            });
            void go(start).then(() =>
                back.querySelector<HTMLElement>('.picker-list button, [data-pick="cancel"]')?.focus(),
            );
        });
    }

    // ---------- Drafts: new ones, their dependencies, packing them, and drafts made from packages ----------

    // The drafts folder: where Revival makes new drafts. The browser remembers it; Revival keeps no file of its own.
    const AREA = 'revival.drafts';
    const draftsArea = () => {
        try {
            return localStorage.getItem(AREA) ?? '';
        } catch {
            return '';
        }
    };
    const keepArea = (area: string) => {
        try {
            localStorage.setItem(AREA, area);
        } catch {
            // No storage: it is asked again next time.
        }
    };
    const areaNow = () => {
        const area = draftsArea();
        return area ? `<code id="x-area">${esc(area)}</code>` : `<span id="x-area" class="none">Not chosen yet</span>`;
    };
    const areaField = () =>
        `<label>Drafts folder <span>where new drafts go</span></label>
      <div class="picked">${areaNow()}<button type="button" class="ghost small" data-act="pick-area">Choose…</button></div>`;
    async function pickArea() {
        const dir = await pickFolder(
            {
                title: 'Choose the drafts folder',
                choose: 'Use this folder',
                newFolder: true,
                can: (l) => (l.package ? "That's a draft, so it can't hold drafts: choose another folder." : true),
            },
            draftsArea() || pickerAt,
        );
        if (!dir) return;
        keepArea(dir);
        const el = document.getElementById('x-area');
        if (el) el.outerHTML = areaNow();
        if (state.form?.mode === 'package') checkPackageForm();
    }

    /** The IPFS node, in a line: shown only when it doesn't answer, since then packing and rebasing can't work. */
    function nodeLine(): string {
        const n = state.node;
        if (!n) return `<p class="note node-line" data-state="asking" hidden></p>`;
        if (n.error)
            return `<p class="note node-line bad" data-state="bad">No IPFS node answers, so drafts can't be packed. Start one (<code>ipfs daemon</code>). <button type="button" class="linkish" data-act="node">Ask again</button></p>`;
        return `<p class="note node-line" data-state="ok" data-packages="${n.packages.length}" hidden></p>`;
    }
    /** Asks the node what it keeps: its packages join the others. Then draws Revival again if that changed anything, unless `draw` is false. */
    async function askNode(draw = true) {
        const was = state.node;
        const held = packages.length;
        try {
            state.node = await host.node();
        } catch (e) {
            state.node = { api: '', error: (e as Error).message, packages: [] };
        }
        addPackages(state.node.packages);
        if (packages.length !== held) state.browse.clear();
        if (!$('results').hidden) search(field('q').value); // there may be more to find
        for (const el of document.querySelectorAll('.node-line')) el.outerHTML = nodeLine();
        const { api, error } = state.node;
        const same = was && packages.length === held && was.api === api && !was.error === !error;
        if (!same && !error) notFound.clear(); // it may be able to get them now
        if (draw && !same) redraw();
    }

    /** The footer: whether the IPFS node answers, and where it is. Why it doesn't is in its tooltip. */
    function drawLink() {
        const { api, version, error } = state.link!;
        const el = $('link');
        const text = !error
            ? `Connected to Kubo ${version} at ${api}`
            : api
              ? `Not connected to Kubo at ${api}`
              : "Can't check the IPFS node";
        el.dataset.state = error ? 'bad' : 'ok';
        el.title = error ?? '';
        if (el.textContent !== text) el.textContent = text; // it is read aloud when it changes, and only then
    }
    /**
     * Checks that the node answers, now and every few seconds. When that changes (it was started or stopped, or dpm
     * was pointed at another), asks it again what it keeps.
     */
    async function watchNode() {
        const was = state.link;
        try {
            state.link = await host.ping();
        } catch (e) {
            state.link = { api: '', error: (e as Error).message };
        }
        drawLink();
        if (!was || was.api !== state.link.api || !was.error !== !state.link.error) void askNode();
        setTimeout(() => void watchNode(), 5000);
    }

    /**
     * Whether a draft would check with these dependencies: Unilog loads its tree as it would be. Revival changes
     * nothing on disk before this says yes.
     */
    function checksWith(f: Folder): Unilog.Problem | undefined {
        const was = locals.get(f.name);
        locals.set(f.name, f);
        try {
            return loadTree(f.name, f.files).problems[0];
        } finally {
            if (was) locals.set(f.name, was);
            else locals.delete(f.name);
        }
    }
    const depChecks = (deps: string[], on: string[] = []) =>
        `<div class="checks">${packages.map((p) => `<label title="${esc(p.cid)}"><input type="checkbox" value="${esc(p.cid)}"${on.includes(p.cid) || deps.includes(p.cid) ? ' checked' : ''}>${dot(p.cid)}<code>${esc(titleOf(p.cid))}</code> <small>${esc(holds(p.cid))}</small></label>`).join('')}</div>`;
    const checked = () => [...document.querySelectorAll<HTMLInputElement>('.checks input:checked')].map((i) => i.value);
    const formStatus = (id: string, cls: string, text: string) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.className = `status ${cls}`;
        el.textContent = text;
    };

    function openPackageForm(dep?: string) {
        state.form = { mode: 'package' };
        if (state.view !== 'beliefs') setView('beliefs');
        const name = dep ? `critique-of-${(modulesOf(dep)[0] ?? dep).split('.').pop()!.toLowerCase()}` : '';
        $('side').innerHTML = `<form id="form" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>New draft</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      <label for="k-name">Name <span>the folder's name</span></label>
      <input id="k-name" value="${esc(name)}" placeholder="my-arguments">
      ${areaField()}
      <label>Depends on <span>all of each is in the new draft's set</span></label>
      ${depChecks([], dep ? [dep] : [])}
      <p class="status" id="k-status" aria-live="polite"></p>
      <div class="actions"><button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="k-add">Create draft</button></div>
    </form>`;
        $('form').addEventListener('input', checkPackageForm);
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void createPackage();
        });
        checkPackageForm();
        field('k-name').focus();
    }

    function packageDraft(): Folder | { error: string } {
        const name = field('k-name').value.trim();
        const deps = checked();
        if (!/^[a-z0-9][a-z0-9-]*$/.test(name))
            return { error: name ? 'A name is lowercase letters, digits and -.' : 'Give it a name.' };
        if (known(name)) return { error: `There is already a draft named ${name}.` };
        if (!draftsArea()) return { error: 'Choose a drafts folder: Revival makes the draft there.' };
        return { name, deps, path: '', files: {} };
    }
    function checkPackageForm() {
        const k = packageDraft();
        formStatus(
            'k-status',
            'error' in k ? 'bad' : 'ok',
            'error' in k
                ? k.error
                : `Ready: ${draftsArea()}/${k.name}${k.deps.length ? `, with ${k.deps.length} dependenc${k.deps.length === 1 ? 'y' : 'ies'}` : ''}.`,
        );
        field('k-add').disabled = 'error' in k;
    }
    async function createPackage() {
        const k = packageDraft();
        if ('error' in k) return;
        const problem = checksWith(k);
        if (problem)
            return formStatus('k-status', 'bad', `Its dependencies don't check together: ${clean(problem.message)}`);
        const area = draftsArea();
        field('k-add').disabled = true;
        formStatus('k-status', '', k.deps.length ? 'Creating it, and installing what it depends on…' : 'Creating it…');
        try {
            const name = takeIn(await host.create(area, k.name, k.deps));
            show([name]);
        } catch (e) {
            formStatus('k-status', 'bad', (e as Error).message);
            field('k-add').disabled = false;
        }
    }

    /** What an open draft depends on: a list of every package Revival knows, to tick. */
    function openDepsForm(r: string) {
        state.form = { mode: 'deps' };
        $('side').innerHTML = `<form id="form" autocomplete="off">
      <div class="side-head"><h2>What ${esc(titleOf(r))} depends on</h2><button type="button" class="x" data-act="cancel" aria-label="Close">×</button></div>
      ${depChecks(depsOf(r))}
      <p class="status" id="d-status" aria-live="polite"></p>
      <div class="actions"><button type="button" class="ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="primary" id="d-save">Save</button></div>
    </form>`;
        $('form').addEventListener('submit', (e) => {
            e.preventDefault();
            void saveDeps(r);
        });
    }
    async function saveDeps(r: string) {
        const deps = checked();
        const f = local(r);
        const problem = checksWith({ ...f, deps });
        if (problem) return formStatus('d-status', 'bad', `That doesn't check: ${clean(problem.message)}`);
        field('d-save').disabled = true;
        formStatus('d-status', '', 'Installing…');
        try {
            takeIn(await host.setDeps(f.path, deps));
            refresh();
            state.form = null;
            render(true);
        } catch (e) {
            formStatus('d-status', 'bad', (e as Error).message);
            field('d-save').disabled = false;
        }
    }

    /** Packs a draft (dpm pack): its package goes into the IPFS node, and the draft stays open as it was. */
    async function packDraft(r: string, btn: HTMLElement) {
        const out = document.getElementById('pack-status');
        const say = (cls: string, html: string) => {
            if (out) {
                out.className = `status ${cls}`;
                out.innerHTML = html;
            }
        };
        if (loadOf(r).problems.length) return say('bad', "It doesn't check, so it can't be packed: fix it first.");
        (btn as HTMLButtonElement).disabled = true;
        say('', 'Packing…');
        try {
            const p = await host.pack(local(r).path);
            addPackages([p]);
            state.packed.set(r, p.cid);
            void askNode();
            render();
        } catch (e) {
            say('bad', esc((e as Error).message));
            (btn as HTMLButtonElement).disabled = false;
        }
    }
    const packedLine = (r: string) => {
        const cid = state.packed.get(r);
        return cid
            ? `<p class="status ok" id="pack-status">Packed as ${wholeCid(cid)} <button type="button" class="ghost small" data-act="pkg-of" data-pkg="${esc(cid)}">Show it</button><button type="button" class="ghost small" data-copy="${esc(cid)}">Copy CID</button></p>`
            : `<p class="status" id="pack-status" aria-live="polite"></p>`;
    };

    /** A new draft made from a package (dpm unpack, then dpm install): to change, then pack as a new package. */
    function openUnpackForm(cid: string) {
        const name = `${(modulesOf(cid)[0] ?? 'package').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-draft`;
        $('pside').innerHTML = `<form id="uform" class="pform" autocomplete="off" spellcheck="false">
      <div class="side-head"><h2>A draft from ${esc(titleOf(cid))}</h2><button type="button" class="x" data-act="pkg-of" data-pkg="${esc(cid)}" aria-label="Close">×</button></div>
      <label for="u-name">Name <span>the new folder's name</span></label>
      <input id="u-name" value="${esc(name)}">
      ${areaField()}
      <p class="status" id="u-status" aria-live="polite"></p>
      <div class="actions"><button type="submit" class="primary" id="u-add">Make the draft</button></div>
    </form>`;
        $('uform').addEventListener('submit', (e) => {
            e.preventDefault();
            void unpackDraft(cid);
        });
        field('u-name').focus();
    }
    async function unpackDraft(cid: string) {
        const name = field('u-name').value.trim(),
            area = draftsArea();
        if (!area) return formStatus('u-status', 'bad', 'Choose a drafts folder: Revival makes the draft there.');
        field('u-add').disabled = true;
        formStatus('u-status', '', 'Unpacking it, and installing what it depends on…');
        try {
            show([takeIn(await host.unpack(cid, area, name))]);
        } catch (e) {
            formStatus('u-status', 'bad', (e as Error).message);
            field('u-add').disabled = false;
        }
    }

    // ---------- Rebasing a package ----------

    /**
     * Rebase a package: swap one package in its tree for another, and rebuild every package between them, up to
     * this one. A rebase works on packages, never on drafts: pack a draft first, then rebase what it made.
     */
    function openRebaseForm(root: string) {
        const tree = treeOf(root).filter((n) => n !== root && !isLocal(n));
        const option = (n: string) => `<option value="${esc(n)}">${esc(titleOf(n))} · ${esc(holds(n, 2))}</option>`;
        $('pside').innerHTML = `<form id="rform" class="pform" autocomplete="off">
      <div class="side-head"><h2>Rebase ${esc(titleOf(root))}</h2><button type="button" class="x" data-act="pkg-of" data-pkg="${esc(root)}" aria-label="Close">×</button></div>
      <p class="tipline">Everything between the two is rebuilt, checked and packed, from the bottom up. The first that doesn't check stops it.</p>
      <label for="r-from">Swap out <span>a package in its tree</span></label>
      <select id="r-from">${tree.map(option).join('')}</select>
      <label for="r-to">For <span>any package Revival knows</span></label>
      <select id="r-to"></select>
      <p class="status" id="r-status" aria-live="polite"></p>
      <ol class="rebase-steps" id="r-steps"></ol>
      <div class="actions"><button type="submit" class="primary" id="r-go"${tree.length ? '' : ' disabled'}>Rebase</button></div>
    </form>`;
        const fill = () => {
            const from = field('r-from').value;
            // Those holding a module that the swapped-out package holds come first: usually, what to swap it for.
            const mods = new Set(modulesOf(from));
            const others = packages.map((p) => p.cid).filter((n) => n !== from && n !== root);
            const alike = others.filter((n) => modulesOf(n).some((m) => mods.has(m)));
            $('r-to').innerHTML =
                (alike.length
                    ? `<optgroup label="Holding the same modules">${alike.map(option).join('')}</optgroup>`
                    : '') +
                `<optgroup label="Every other package">${others
                    .filter((n) => !alike.includes(n))
                    .map(option)
                    .join('')}</optgroup>`;
        };
        fill();
        if (!tree.length) formStatus('r-status', '', 'It depends on nothing, so there is nothing to swap.');
        $('r-from').addEventListener('change', fill);
        $('rform').addEventListener('submit', (e) => {
            e.preventDefault();
            void runRebase(root, field('r-from').value, field('r-to').value);
        });
    }

    async function runRebase(root: string, from: string, to: string) {
        if (!from || !to) return;
        if (!state.node || state.node.error)
            return formStatus('r-status', 'bad', 'A rebase packs packages into the IPFS node, and none answers.');
        field('r-go').disabled = true;
        const steps = $('r-steps');
        steps.innerHTML = '';
        const row = (cid: string) => steps.querySelector<HTMLElement>(`[data-cid="${CSS.escape(cid)}"]`);
        let total = 0,
            done = 0;
        const progress = () => formStatus('r-status', '', `Rebasing: ${done} of ${total} rebuilt…`);
        formStatus('r-status', '', 'Fetching the trees…');
        const on = (e: RebaseEvent) => {
            if (e.k === 'plan') {
                total = e.order.length;
                steps.innerHTML = e.order
                    .map((c) => `<li data-cid="${esc(c)}"><code>${esc(titleOf(c))}</code> <span>waiting</span></li>`)
                    .join('');
                progress();
            }
            const li = 'cid' in e ? row(e.cid) : null;
            if (e.k === 'check' && li) {
                li.className = 'doing';
                li.querySelector('span')!.textContent = 'checking with Unilog…';
            }
            if (e.k === 'made' && li) {
                done++;
                li.className = 'ok';
                li.querySelector('span')!.innerHTML = `checks: now <code class="cid">${esc(shortCid(e.made))}</code>`;
                progress();
            }
            if (e.k === 'failed' && li) {
                li.className = 'bad';
                li.querySelector('span')!.textContent = `doesn't check: ${e.message}`;
                formStatus(
                    'r-status',
                    'bad',
                    `The rebase stopped at ${titleOf(e.cid)}. ${done ? `The ${done} package${done === 1 ? '' : 's'} rebuilt before it checked, and stay in the node.` : 'Nothing was packed.'}`,
                );
            }
            if (e.k === 'error') formStatus('r-status', 'bad', e.message);
            if (e.k === 'done') {
                formStatus(
                    'r-status',
                    'ok',
                    `Done: ${total} package${total === 1 ? '' : 's'} rebuilt. The new ${titleOf(root)} is ${shortCid(e.root)}.`,
                );
                steps.insertAdjacentHTML(
                    'afterend',
                    `<div class="btn-row rebase-done"><button type="button" class="primary" data-act="pkg-of" data-pkg="${esc(e.root)}">Show the new package</button><button type="button" class="ghost" data-copy="${esc(e.root)}">Copy its CID</button></div>`,
                );
            }
        };
        try {
            await host.rebase(root, from, to, on);
        } catch (e) {
            formStatus('r-status', 'bad', (e as Error).message);
        }
        // The new packages join the graph; the panel keeps what the rebase said.
        await askNode(false);
        if (state.view === 'packages') renderPkgGraph(false);
        field('r-go').disabled = false;
    }

    function closeSet(r: string) {
        state.open = state.open.filter((x) => x !== r);
        if (r === MINE && state.open[0]) activate(state.open[0]);
        if (!state.open.length) {
            // The last one: back to where Revival starts.
            MINE = '';
            state.pkgSel = null;
            state.setSel = false;
            state.form = null;
            state.sel = null;
            state.modSel = null;
            state.scope = { kind: 'all' };
            state.loaded = nothing();
            $('banner').hidden = true;
            document.body.classList.remove('composing');
        }
        render(true);
    }

    // ---------- Packages graph ----------

    const pgraph = new ForceGraph<PkgNode>($<SVGSVGElement>('pstage'), {
        linkDistance: 80,
        charge: 1800,
        anchor: 0.2,
        collide: 34,
        labelRoom: 44,
        renderNode(g, n, make) {
            make('circle', { class: 'body', r: n.r }, g);
            make('text', { class: 'count', y: 5 }, g).textContent = String(n.count);
            make('text', { class: 'label', y: n.r + 18 }, g).textContent = n.title;
            make('text', { class: 'sub', y: n.r + 34 }, g).textContent = n.sub;
        },
        onClick: (id) => {
            // A package shows its panel; the background puts it away.
            state.pkgSel = id;
            renderPkgSide();
            pgraph.highlight(id, pkgRelated(id));
        },
        onHover: tip,
    });

    const holderOf = (n: string) => state.open.map(loadOf).find((L) => L.names.includes(n));
    const pkgCount = (n: string) => (holderOf(n) || browseLoad(n)).decls.filter((d) => pkgOf(d) === n).length;
    function pkgRelated(n: string | null) {
        if (!n || !known(n)) return new Set<string>(); // nothing selected
        const all = [...locals.keys(), ...packages.map((p) => p.cid)];
        return new Set([...depsOf(n), ...all.filter((m) => depsOf(m).includes(n))]);
    }

    /**
     * Where each package goes: every open belief set's tree, their roots on the left and what they depend on to the
     * right, by depth; pinned packages outside every tree in a band above.
     */
    function pkgLayout() {
        const roots = state.open;
        const tree = [...new Set(roots.flatMap((r) => loadOf(r).names))];
        const pins = packages.map((p) => p.cid).filter((n) => !tree.includes(n));
        const depth = new Map(roots.map((r) => [r, 0]));
        const walk = (n: string) =>
            depsOf(n).forEach((c) => {
                const d = (depth.get(n) ?? 0) + 1;
                if ((depth.get(c) ?? -1) < d) {
                    depth.set(c, d);
                    walk(c);
                }
            });
        roots.forEach(walk);
        const place = (n: string, dx: number, dy: number) => {
            const inTree = tree.includes(n);
            const root = roots.includes(n);
            const dp = inTree ? (depth.get(n) ?? 0) : Math.max(0, ...depsOf(n).map((c) => depth.get(c) ?? 1)) - 0.5;
            return {
                x: dp * dx,
                y: root ? 60 + (roots.indexOf(n) - (roots.length - 1) / 2) * dy : inTree ? 60 : -230 * (dy / 170),
                sx: 1,
                sy: root ? 1 : inTree ? 0.35 : 1.5,
            };
        };
        const statusOf = (n: string) =>
            roots.includes(n)
                ? n === MINE
                    ? 'the set being worked in'
                    : 'an open belief set'
                : tree.includes(n)
                  ? 'a dependency, in a set'
                  : 'pinned, outside every open set';
        const clsOf = (n: string) =>
            roots.includes(n) ? `root${n === MINE ? ' cur' : ''}` : tree.includes(n) ? 'tree' : 'pin';
        return { roots, tree, pins, place, statusOf, clsOf };
    }

    /** What to say when there is no package to draw: whether the node was asked, didn't answer, or holds none. */
    function noPackages(): string {
        const n = state.node;
        if (!n) return `<p>Looking for packages in your IPFS node…</p>`;
        if (n.error)
            return (
                `<p>The packages your IPFS node keeps show here, with nothing open. ` +
                (n.api ? `No node answers at <code>${esc(n.api)}</code>.` : `It can't be asked: ${esc(n.error)}`) +
                `</p><p>Start it (<code>ipfs daemon</code>) and they appear.</p>`
            );
        return (
            `<p>Your IPFS node keeps no DPM packages yet. The ones you <b>Pack</b> show here, with nothing open.</p>` +
            `<p><code>dpm install</code> puts packages in a folder without keeping them in the node: open the folder to ` +
            `see them, or run <code>dpm tree --flat | ipfs pin add</code> in it to keep them.</p>`
        );
    }

    function renderPkgGraph(fit: boolean) {
        const { roots, tree, pins, place } = pkgLayout();
        // Dependencies flow left to right by depth; pinned packages outside the tree float in a band above.
        const nodes: PkgNode[] = [...tree, ...pins].map((n) => {
            const inTree = tree.includes(n);
            const root = roots.includes(n);
            const count = pkgCount(n);
            return {
                t: 'pkg',
                id: n,
                count,
                r: 20 + 3.2 * Math.sqrt(count),
                title: titleOf(n),
                labelWidth: titleOf(n).length * 8.5,
                anchor: place(n, 210, 170),
                sub: holds(n, 2) || 'no modules',
                status: root
                    ? n === MINE
                        ? 'the set being worked in'
                        : 'an open belief set'
                    : inTree
                      ? 'a dependency, in a set'
                      : 'pinned, outside every open set',
                cls: `p ${root ? `root${n === MINE ? ' cur' : ''}` : inTree ? 'tree' : 'pin'}`,
                style: `--c:${colorOf(n)}`,
                aria: `${titleOf(n)}, ${root ? 'an open belief set' : inTree ? 'a dependency' : 'pinned, not a dependency'}`,
            };
        });
        const links: GraphLink[] = [];
        for (const n of nodes)
            for (const c of depsOf(n.id))
                links.push({
                    source: n.id,
                    target: c,
                    cls: tree.includes(n.id) ? '' : 'pin',
                    bend: tree.includes(n.id) ? 0 : 24,
                });
        pgraph.setData(nodes, links, [], { fit });
        $('pempty').hidden = nodes.length > 0;
        $('pempty').innerHTML = nodes.length ? '' : noPackages();
        pgraph.highlight(state.pkgSel, pkgRelated(state.pkgSel));
    }

    /** A package to click, in a side panel: its short CID (or folder name), and the modules it holds. */
    const pkgChip = (n: string) =>
        !known(n)
            ? `<span class="chip missing" title="${esc(n)}: not on this computer, so modules that import from it can't be read">${esc(shortCid(n))} (missing)</span>`
            : `<button type="button" class="chip" data-act="pkg-of" data-pkg="${esc(n)}" title="${esc(isLocal(n) ? n : cidOf(n))}: ${esc(holds(n, 99))}">${dot(n)}${esc(titleOf(n))}</button>`;

    function renderPkgSide() {
        const n = state.pkgSel;
        if (!n || !known(n)) return void ($('pside').innerHTML = '');
        const holder = holderOf(n);
        void getMissing(n);
        const decls = (holder || browseLoad(n)).decls.filter((d) => pkgOf(d) === n);
        const mods = [...new Set([...decls.map((d) => d.module), ...modulesOf(n)])].sort();
        const sets = state.open.filter((r) => r !== n && loadOf(r).names.includes(n));
        const users = [...locals.keys(), ...packages.map((p) => p.cid)].filter(
            (m) => depsOf(m).includes(n) && state.open.some((r) => loadOf(r).names.includes(m)),
        );
        const ax = decls.filter((d) => d.kind === 'axiom').length;
        const open = state.open.includes(n);
        const status = open
            ? ['root', isLocal(n) ? 'Draft' : 'Belief set']
            : sets.length
              ? ['tree', 'Dependency']
              : ['browse', 'Pinned'];
        $('pside').innerHTML =
            `<div class="side-head"><span class="badge ${status[0]}" style="--c:${colorOf(n)}">${esc(status[1])}</span><span class="grow"></span>` +
            `<button type="button" class="x" data-act="pkg-close" aria-label="Close">×</button></div>` +
            `<h2>${esc(titleOf(n))}</h2>` +
            (mods.length ? `<p class="note">${esc(mods.join(', '))}</p>` : '') +
            (!isLocal(n) && !holder && unread(n) ? `<p class="note bad">${unread(n)}</p>` : '') +
            `<div class="btn-row"><button type="button" class="primary" data-act="show-pkg" data-pkg="${esc(n)}">Show its theorems</button>` +
            (open || !isLocal(n)
                ? ''
                : `<button type="button" class="ghost" data-act="open-pkg" data-pkg="${esc(n)}">Open it</button>`) +
            (isLocal(n)
                ? ''
                : `<button type="button" class="ghost" data-act="unpack" data-pkg="${esc(n)}" title="dpm unpack: its files in a new folder, to change and pack as a new package">Start a draft from it</button>` +
                  `<button type="button" class="ghost" data-act="rebase" data-pkg="${esc(n)}" title="Swap a package in its tree for another, and rebuild everything between">Rebase</button>`) +
            `</div>` +
            more(
                'package',
                `<dl class="facts">${isLocal(n) ? `<dt>Folder</dt><dd><code>${esc(local(n).path)}</code></dd>` : `<dt>CID</dt><dd>${wholeCid(cidOf(n))} <button type="button" class="ghost small" data-copy="${esc(cidOf(n))}">Copy</button></dd>`}` +
                    `<dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${decls.length - ax}</dd>` +
                    `<dt>Modules</dt><dd>${mods.length ? `<div class="chips">${mods.map((m) => `<button type="button" class="chip" data-act="mod" data-id="${esc(modId(n, m))}">${esc(m)}</button>`).join('')}</div>` : 'none'}</dd>` +
                    `<dt>Depends on</dt><dd>${wants(n).length ? `<div class="chips">${wants(n).map(pkgChip).join('')}</div>` : 'nothing'}</dd>` +
                    (users.length
                        ? `<dt>Used by</dt><dd><div class="chips">${users.map(pkgChip).join('')}</div></dd>`
                        : '') +
                    (sets.length ? `<dt>In</dt><dd>${sets.map((r) => esc(titleOf(r))).join(', ')}</dd>` : '') +
                    `</dl>`,
            ) +
            nodeLine();
    }

    // ---------- Modules graph ----------

    const modId = (pkg: string, m: string) => `${pkg}::${m}`;
    const filesNow = (pkg: string): Files => (pkg === MINE ? state.files : filesOf(pkg));
    interface ModuleInfo {
        id: string;
        pkg: string;
        module: string;
        file: string;
        /** The modules it imports, as Unilog finds them from its package: ids, or the name when none is found. */
        imports: string[];
    }
    /** Every module on this computer: those in the open sets' trees, then those of pinned packages outside them. */
    function allModules(): Map<string, ModuleInfo> {
        const { tree, pins } = pkgLayout();
        const out = new Map<string, ModuleInfo>();
        const named = new Map<string, string[]>(); // package -> its modules
        for (const pkg of [...tree, ...pins]) named.set(pkg, Object.keys(filesNow(pkg)).map(moduleOfPath));
        // Unilog looks for an imported module in the package's own tree: the package, then what it depends on.
        const find = (pkg: string, name: string) => {
            const p = treeOf(pkg).find((q) => named.get(q)?.includes(name));
            return p == null ? name : modId(p, name);
        };
        for (const pkg of [...tree, ...pins])
            for (const [file, text] of Object.entries(filesNow(pkg))) {
                const module = moduleOfPath(file);
                const id = modId(pkg, module);
                out.set(id, { id, pkg, module, file, imports: importsOf(text).map((m) => find(pkg, m)) });
            }
        return out;
    }
    const theoremsOf = (pkg: string, module: string) =>
        (holderOf(pkg) || browseLoad(pkg)).decls.filter((d) => pkgOf(d) === pkg && d.module === module);
    const modRelated = (mods: Map<string, ModuleInfo>, id: string) =>
        new Set([
            ...(mods.get(id)?.imports ?? []),
            ...[...mods.values()].filter((m) => m.imports.includes(id)).map((m) => m.id),
        ]);

    const mgraph = new ForceGraph<ModNode>($<SVGSVGElement>('mstage'), {
        linkDistance: 70,
        charge: 900,
        anchor: 0.25,
        linkStrength: 0.04, // imports only nudge: where a module sits is its package's place
        collide: 26,
        labelRoom: 30,
        renderNode(g, n, make) {
            make('circle', { class: 'body', r: n.r }, g);
            make('text', { class: 'count', y: 5 }, g).textContent = String(n.count);
            make('text', { class: 'label', y: n.r + 16 }, g).textContent = n.module;
        },
        onClick: (id) => {
            state.modGraphSel = id;
            renderModSide();
            const mods = allModules();
            mgraph.highlight(id, id ? modRelated(mods, id) : new Set());
        },
        onGroupClick: (id) => {
            state.pkgSel = id.slice('#pkg:'.length);
            setView('packages');
        },
        onHover: tip,
    });

    function renderModGraph(fit: boolean) {
        const { place, statusOf, clsOf, tree } = pkgLayout();
        const mods = allModules();
        if (state.modGraphSel && !mods.has(state.modGraphSel)) state.modGraphSel = null;
        // Each package gets a place of its own, so that its modules stay together in its circle: the packages at one
        // depth are spread down their column, and pinned packages along a band above them all.
        const pkgs = [...new Set([...mods.values()].map((m) => m.pkg))].sort((a, b) => colorIndex(a) - colorIndex(b));
        const spot = new Map<string, { x: number; y: number; sx: number; sy: number }>();
        const columns = new Map<number, string[]>();
        for (const p of pkgs.filter((p) => tree.includes(p))) {
            const x = place(p, 420, 260).x;
            (columns.get(x) ?? columns.set(x, []).get(x)!).push(p);
        }
        for (const [x, ps] of columns)
            ps.forEach((p, i) => spot.set(p, { x, y: (i - (ps.length - 1) / 2) * 215, sx: 1, sy: 1 }));
        const top = Math.min(0, ...[...spot.values()].map((a) => a.y)) - 250;
        const pinned = pkgs.filter((p) => !tree.includes(p));
        pinned.forEach((p, i) => spot.set(p, { x: (i - (pinned.length - 1) / 2) * 320, y: top, sx: 1, sy: 1 }));
        const nodes: ModNode[] = [...mods.values()].map((m) => {
            const count = theoremsOf(m.pkg, m.module).length;
            return {
                t: 'mod',
                id: m.id,
                pkg: m.pkg,
                module: m.module,
                count,
                status: statusOf(m.pkg),
                r: 13 + 2.6 * Math.sqrt(count),
                group: pkgRegion(m.pkg),
                anchor: spot.get(m.pkg),
                labelWidth: m.module.length * 7.5,
                cls: `p m ${clsOf(m.pkg)}`,
                style: `--c:${colorOf(m.pkg)}`,
                aria: `${m.module}, a module in ${titleOf(m.pkg)}: ${count} theorems, ${m.imports.length} imports`,
            };
        });
        const groups: GraphGroup[] = [...new Set(nodes.map((n) => n.pkg))].map((pkg) => ({
            id: pkgRegion(pkg),
            label: isLocal(pkg) ? `${pkg} · folder` : titleOf(pkg),
            style: `--c:${colorOf(pkg)}`,
            cls: `pkg${tree.includes(pkg) ? '' : ' pin'}`,
            what: 'show this package in the Packages view',
            under: true,
        }));
        const links: GraphLink[] = [];
        for (const m of mods.values())
            for (const i of m.imports)
                if (mods.has(i)) links.push({ source: m.id, target: i, cls: tree.includes(m.pkg) ? '' : 'pin' });
        mgraph.setData(nodes, links, groups, { fit });
        mgraph.highlight(state.modGraphSel, state.modGraphSel ? modRelated(mods, state.modGraphSel) : new Set());
    }

    function renderModSide() {
        const mods = allModules();
        const id = state.modGraphSel;
        const m = id ? mods.get(id) : undefined;
        const chip = (x: string) => {
            const t = mods.get(x);
            return t
                ? `<button type="button" class="chip" data-act="mod" data-id="${esc(x)}" title="In ${esc(titleOf(t.pkg))}">${dot(t.pkg)}${esc(t.module)}</button>`
                : `<span class="chip missing" title="No package on this computer holds it">${esc(x)}</span>`;
        };
        if (!m) return void ($('mside').innerHTML = '');
        const ds = theoremsOf(m.pkg, m.module);
        const ax = ds.filter((d) => d.kind === 'axiom').length;
        const users = [...mods.values()].filter((x) => x.imports.includes(m.id)).map((x) => x.id);
        const where = isLocal(m.pkg) ? `${m.pkg}/${m.file}` : `deps/${m.pkg}/${m.file}`;
        $('mside').innerHTML =
            `<div class="side-head"><span class="badge mod">Module</span><span class="grow"></span>` +
            `<button type="button" class="x" data-act="mod-close" aria-label="Close">×</button></div>` +
            `<h2>${esc(m.module)}</h2>` +
            `<div class="btn-row"><button type="button" class="primary" data-act="mod-theorems" data-id="${esc(m.id)}">Show its theorems</button></div>` +
            more(
                'modgraph',
                `<dl class="facts"><dt>Package</dt><dd><button type="button" class="linkish" data-act="pkg-of" data-pkg="${esc(m.pkg)}">${dot(m.pkg)}${esc(titleOf(m.pkg))}</button></dd>` +
                    `<dt>File</dt><dd><code>${esc(where)}</code></dd>` +
                    `<dt>Axioms</dt><dd>${ax}</dd><dt>Inferences</dt><dd>${ds.length - ax}</dd>` +
                    `<dt>Imports</dt><dd>${m.imports.length ? `<div class="chips">${m.imports.map(chip).join('')}</div>` : 'nothing'}</dd>` +
                    `<dt>Imported by</dt><dd>${users.length ? `<div class="chips">${users.map(chip).join('')}</div>` : 'nothing'}</dd></dl>`,
            );
    }

    // ---------- Search ----------

    /**
     * Everything there is to search: the set being worked in, the other open sets, then the packages no open set
     * has, such as those only the IPFS node keeps. Each theorem is in it once, with the load that Unilog's own
     * queries can find it in. While a theorem is written, only what its proof can use.
     */
    function searchable(): { L: Load; mine: Set<string> }[] {
        const out: { L: Load; mine: Set<string> }[] = [];
        const done = new Set<string>();
        const add = (L: Load, names: string[]) => {
            const mine = new Set(names.filter((n) => !done.has(n)));
            mine.forEach((n) => done.add(n));
            if (mine.size) out.push({ L, mine });
        };
        if (MINE) add(state.loaded, state.loaded.names);
        if (writing()) return out;
        for (const r of state.open) if (r !== MINE) add(loadOf(r), loadOf(r).names);
        // A package others depend on is in their trees: starting from the others, each is loaded once.
        const used = new Set(packages.flatMap((p) => p.deps));
        for (const p of [...packages].sort((a, b) => Number(used.has(a.cid)) - Number(used.has(b.cid)))) {
            if (done.has(p.cid)) continue;
            const L = browseLoad(p.cid);
            // If something in its tree doesn't check, the others in it get a load of their own.
            add(L, L.problems.length ? [p.cid] : L.names);
        }
        return out;
    }

    function search(input: string) {
        const q = input.trim();
        const box = $('results');
        if (!q) {
            box.hidden = true;
            return;
        }
        const places = searchable();
        const all = places.flatMap(({ L, mine }) => L.decls.filter((d) => mine.has(pkgOf(d))));
        const lower = q.toLowerCase();
        const groups: [string, Theorem[]][] = [];
        const named = all.filter((d) => d.name.toLowerCase().includes(lower) || d.module.toLowerCase().includes(lower));
        if (named.length) groups.push(['Names', named]);
        if (/^[a-z0-9_']+$/.test(q)) {
            const word = new RegExp(`(^|[^A-Za-z0-9_'])${q.replace(/'/g, "\\'")}($|[^A-Za-z0-9_'])`);
            const sym = all.filter((d) => word.test(d.prop));
            if (sym.length) groups.push([`Using the symbol ${q}`, sym]);
        }
        if (/[\s\\=]/.test(q) && Unilog.isProposition(q)) {
            const get = (query: (L: Load) => string[]) =>
                places.flatMap(({ L, mine }) =>
                    query(L)
                        .map((k) => L.byKey.get(k))
                        .filter((d): d is Theorem => !!d && mine.has(pkgOf(d))),
                );
            const proves = get((L) => L.provesQuery(q));
            const match = get((L) => L.matchQuery(q)).filter((d) => !proves.includes(d));
            const concl = get((L) => L.concludesQuery(q)).filter((d) => !proves.includes(d) && !match.includes(d));
            if (proves.length) groups.push(['Proves this', proves]);
            if (match.length) groups.push(['Matches this pattern', match]);
            if (concl.length) groups.push(['Concludes this', concl]);
        }
        const text = all.filter(
            (d) => !groups.some(([, ds]) => ds.includes(d)) && `${d.desc} ${d.src}`.toLowerCase().includes(lower),
        );
        if (text.length) groups.push(['In the text', text]);
        const most = 12;
        const from = (d: Theorem) => (pkgOf(d) === MINE ? '' : ` · ${titleOf(pkgOf(d))}`);
        const pkgs = writing()
            ? []
            : [...state.open.filter(isLocal), ...packages.map((p) => p.cid)].filter((n) =>
                  isLocal(n)
                      ? n.toLowerCase().includes(lower)
                      : lower.length > 3 && n.includes(lower.replace(/^…/, '')),
              );
        const partly = writing() ? [] : packages.map((p) => p.cid).filter((p) => !holderOf(p) && unread(p));
        const heading = (h: string, n: number) =>
            `<h4>${esc(h)}${n > most ? ` <span>the first ${most} of ${n}</span>` : ''}</h4>`;
        // What wasn't searched, and why: the node's packages, when it hasn't said what it keeps.
        const n = state.node;
        const unasked = !n
            ? `<p>Still looking in your IPFS node…</p>`
            : n.error
              ? `<p>${n.api ? `No IPFS node answers at <code>${esc(n.api)}</code>` : "Your IPFS node can't be asked"}, so the packages it keeps aren't searched.</p>`
              : '';
        box.innerHTML =
            groups
                .map(
                    ([h, ds]) =>
                        heading(h, ds.length) +
                        ds
                            .slice(0, most)
                            .map(
                                (d) =>
                                    `<button type="button" data-pkg="${esc(pkgOf(d))}" data-key="${esc(d.key)}">${dot(pkgOf(d))}<span>${reading(d.view || d.prop)}<small>${esc(d.key + from(d))}</small></span></button>`,
                            )
                            .join(''),
                )
                .join('') +
            (pkgs.length
                ? heading('Packages', pkgs.length) +
                  pkgs
                      .slice(0, most)
                      .map(
                          (p) =>
                              `<button type="button" data-act="pkg-of" data-pkg="${esc(p)}">${dot(p)}${pkgName(p)}</button>`,
                      )
                      .join('')
                : '') +
            (groups.length || pkgs.length
                ? ''
                : all.length
                  ? `<p>Nothing matches, in ${all.length} theorem${all.length === 1 ? '' : 's'}. Try a name, a symbol such as <code>lies</code>, or a pattern such as <code>wrong X</code>.</p>`
                  : n && !n.error
                    ? `<p>There are no theorems to search yet: your IPFS node keeps no packages with any that check, and nothing is open.</p>`
                    : '') +
            (partly.length
                ? `<p>Not all of ${partly.map((p) => `<code>${esc(titleOf(p))}</code>`).join(', ')} is searched: something it depends on isn't here. Look at the package to get it.</p>`
                : '') +
            (writing() ? '' : unasked);
        box.hidden = false;
    }

    /** Goes to a theorem a search found: in the open set that has it, or in its package, looked at on its own. */
    function found(pkg: string, key: string) {
        if (writing()) return pick(key);
        if (state.form) closeForm();
        const set = MINE ? setHolding(pkg) : undefined;
        const was = state.scope;
        if (set) {
            if (set !== MINE) activate(set);
            const d = state.loaded.byKey.get(key);
            if (was.kind === 'browse' || !d || !inScope(d)) state.scope = { kind: 'all' };
        } else state.scope = { kind: 'browse', name: pkg };
        state.sel = null;
        state.modSel = null;
        state.setSel = false;
        setView('beliefs', state.scope !== was);
        select(key);
    }

    // ---------- Wiring ----------

    /**
     * Shows one of the three views. Each keeps where it was panned and zoomed to, for when it is shown again: only a
     * change of what it shows (`fit`) frames it afresh.
     */
    function setView(v: View, fit = false) {
        state.view = v;
        $('v-beliefs').classList.toggle('on', v === 'beliefs');
        $('v-modules').classList.toggle('on', v === 'modules');
        $('v-packages').classList.toggle('on', v === 'packages');
        $('beliefs').hidden = $('scopes').hidden = v !== 'beliefs';
        $('modules').hidden = v !== 'modules';
        $('packages').hidden = v !== 'packages';
        $('tip').hidden = true;
        render(fit);
    }
    function render(fit = false) {
        document.body.classList.toggle('nothing-open', !MINE);
        ($('new-btn') as HTMLButtonElement).disabled = !MINE;
        if (state.view === 'beliefs') {
            renderScopes();
            renderHead();
            if (state.mode === 'graph') renderGraph(fit);
            else renderCards();
            renderSide();
        } else if (state.view === 'modules') {
            renderModGraph(fit);
            renderModSide();
        } else {
            renderPkgGraph(fit);
            renderPkgSide();
        }
    }
    function select(key: string | null, reveal = true) {
        if (state.view !== 'beliefs') setView('beliefs');
        // A plain click selects one theorem: the one clicked, or nothing if it was the only one selected.
        const several = chosen().length > 1;
        state.also = [];
        if (key && !currentLoad().byKey.has(key)) {
            state.scope = { kind: 'all' };
            state.sel = key;
            render(true);
        } else {
            state.sel = state.sel === key && !several ? null : key;
            state.modSel = null;
            state.setSel = false;
            if (state.mode === 'graph') highlightGraph();
            else renderCards();
            renderSide();
        }
        if (reveal && state.sel && state.mode === 'graph') tgraph.reveal(gid(state.sel));
    }

    /** Selects these theorems together, the last as the one the pop-up stands beside. */
    function setChosen(keys: string[]) {
        state.sel = keys.at(-1) ?? null;
        state.also = keys.slice(0, -1);
        state.alsoFor = state.sel;
        state.modSel = null;
        state.setSel = false;
        $('tip').hidden = true;
        if (state.mode === 'graph') highlightGraph();
        else renderCards();
        renderSide();
    }
    /** Adds a theorem to what is selected, or takes it away if it is selected. */
    function toggleChosen(key: string) {
        const keys = chosen();
        setChosen(keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);
    }
    /** The theorems in a box drawn on the graph: added to what is selected. */
    function boxChosen(ids: string[]) {
        if (state.form) return;
        const L = currentLoad();
        const keys = ids.map((id) => splitId(id)[1]).filter((k, i) => L.byKey.has(k) && gid(k) === ids[i]);
        const was = chosen();
        if (keys.length) setChosen([...was, ...keys.filter((k) => !was.includes(k))]);
    }

    /** The theorems of one module, in the belief set that holds it: the one being worked in if it can. */
    function showModuleTheorems(pkg: string, module: string) {
        const set = state.loaded.names.includes(pkg) ? MINE : state.open.find((r) => loadOf(r).names.includes(pkg));
        state.sel = null;
        state.modSel = null;
        if (set) {
            if (set !== MINE) activate(set);
            state.scope = { kind: 'module', name: module };
        } else state.scope = { kind: 'browse', name: pkg };
        setView('beliefs', true);
    }

    function act(el: HTMLElement) {
        const a = el.dataset.act;
        const ws = el.dataset.ws ?? '';
        if (a === 'new') openNew();
        if (a === 'edit') openForm('edit');
        if (a === 'copy-in') {
            const from = state.sel ? currentLoad().byKey.get(state.sel) : undefined;
            if (ws !== MINE) {
                activate(ws);
                render();
            }
            openForm('new', from);
        }
        if (a === 'refute') keepRefutation(ws);
        if (a === 'open-ws') openOpenPanel();
        if (a === 'new-pkg') openPackageForm(el.dataset.dep);
        if (a === 'close-ws') closeSet(ws);
        if (a === 'open-pkg') {
            state.form = null;
            document.body.classList.remove('composing');
            activate(el.dataset.pkg ?? '');
            state.scope = { kind: 'all' };
            setView('beliefs');
            render(true);
        }
        if (a === 'unchoose') return toggleChosen(el.dataset.key ?? '');
        if (a === 'cancel') closeForm();
        if (a === 'delete') void deleteTheorem(el);
        if (a === 'close') {
            state.modSel = null;
            select(null);
        }
        if (a === 'scope-module') {
            state.scope = { kind: 'module', name: el.dataset.name ?? '' };
            render(true);
        }
        if (a === 'new-module') openModuleForm();
        if (a === 'add-module') void addModule();
        if (a === 'new-in') {
            openForm('new');
            ($('f-module') as HTMLSelectElement).value = el.dataset.name ?? '';
            checkForm();
        }
        if (a === 'open-samples') void openSamples();
        if (a === 'pick-open') void pickAndOpen();
        if (a === 'pick-area') void pickArea();
        if (a === 'node') void askNode();
        if (a === 'get') {
            notFound.delete(el.dataset.pkg ?? '');
            void getMissing(el.dataset.pkg ?? '');
            render();
        }
        if (a === 'pack') void packDraft(ws, el);
        if (a === 'deps') openDepsForm(ws);
        if (a === 'unpack') openUnpackForm(el.dataset.pkg ?? '');
        if (a === 'rebase') openRebaseForm(el.dataset.pkg ?? '');
        if (a === 'mod') {
            state.modGraphSel = el.dataset.id ?? null;
            if (state.view === 'modules') {
                renderModSide();
                const mods = allModules();
                mgraph.highlight(
                    state.modGraphSel,
                    state.modGraphSel ? modRelated(mods, state.modGraphSel) : new Set(),
                );
                if (state.modGraphSel) mgraph.reveal(state.modGraphSel);
            } else setView('modules');
        }
        if (a === 'pkg-of') {
            state.pkgSel = el.dataset.pkg ?? null;
            if (state.view !== 'packages') setView('packages');
            else {
                renderPkgSide();
                pgraph.highlight(state.pkgSel, pkgRelated(state.pkgSel));
            }
        }
        if (a === 'pkg-close') {
            state.pkgSel = null;
            renderPkgSide();
            pgraph.highlight(null);
        }
        if (a === 'mod-close') {
            state.modGraphSel = null;
            renderModSide();
            mgraph.highlight(null);
        }
        if (a === 'mod-theorems') {
            const m = allModules().get(el.dataset.id ?? '');
            if (m) showModuleTheorems(m.pkg, m.module);
        }
        if (a === 'show-pkg') {
            const n = el.dataset.pkg ?? '';
            if (state.open.includes(n)) activate(n);
            state.scope = state.open.includes(n)
                ? { kind: 'all' }
                : state.loaded.names.includes(n)
                  ? { kind: 'package', name: n }
                  : { kind: 'browse', name: n };
            state.sel = null;
            setView('beliefs', true);
        }
    }

    document.addEventListener('click', (e) => {
        const target = e.target instanceof Element ? e.target : null;
        const t = target?.closest<HTMLButtonElement>('button');
        if (!t) {
            if (!target?.closest('.search')) $('results').hidden = true;
            return;
        }
        const data = t.dataset;
        if (data.copy !== undefined) {
            const copy = data.copy;
            navigator.clipboard?.writeText(copy).then(
                () => {
                    const was = t.textContent;
                    t.textContent = 'Copied';
                    setTimeout(() => {
                        t.textContent = was;
                    }, 1200);
                },
                () => undefined, // No clipboard: nothing to say.
            );
            return;
        }
        if (t.closest('#results')) {
            $('results').hidden = true;
            field('q').value = '';
            if (data.key) return found(data.pkg ?? '', data.key);
        }
        // A button in the pop-up of one of several theorems acts on that theorem: it becomes the one clicked last.
        const of = t.closest<HTMLElement>('.also-pop')?.dataset.key;
        if (of && data.act && data.act !== 'unchoose') setChosen([...chosen().filter((k) => k !== of), of]);
        if (data.act) return act(t);
        if (data.ws) {
            if (writing() || state.form?.mode === 'module') return;
            state.form = null;
            activate(data.ws);
            state.sel = null;
            state.modSel = null;
            state.setSel = true;
            const whole = state.scope.kind !== 'all';
            state.scope = { kind: 'all' };
            return render(whole);
        }
        if (data.key && t.classList.contains('card') && adding(e) && !state.form) return toggleChosen(data.key);
        if (data.key) return pick(data.key);
        if (data.module) return selectModule(data.module);
        if (data.scope) {
            const kind = data.scope as Scope['kind'];
            state.scope = kind === 'all' ? { kind } : { kind, name: data.name ?? '' };
            state.modSel = null;
            state.setSel = false;
            if (!state.form) state.sel = null;
            return render(true);
        }
        if (data.kind) {
            state.kindFilter = data.kind as Kind;
            renderHead();
            return state.mode === 'graph' ? highlightGraph() : renderCards();
        }
        if (data.mode) {
            state.mode = data.mode as Mode;
            if (state.mode === 'graph') state.kindFilter = 'all';
            return render();
        }
        if (data.fill !== undefined) {
            field('f-prop').value = data.fill;
            return checkForm();
        }
        if (data.import) return void addImport(data.import);
        if (data.ins !== undefined) {
            const i = field('f-prop'),
                s = i.selectionStart ?? i.value.length;
            i.value = i.value.slice(0, s) + data.ins + i.value.slice(i.selectionEnd ?? s);
            i.focus();
            i.selectionStart = i.selectionEnd = s + data.ins.length;
            return checkForm();
        }
    });
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            field('q').focus();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.form) {
            e.preventDefault();
            if (state.form.mode === 'module') void addModule();
            else if (writing()) void saveForm();
        }
        if (e.key === 'Enter' && e.target === $('q')) $('results').querySelector('button')?.click();
        if (e.key === 'Escape') {
            $('results').hidden = true;
            $('tip').hidden = true;
            // Puts away what a pop-up shows, but never a form in it.
            const pop = pops.find(shown);
            if (!pop || state.form || pop.querySelector('form')) return;
            if (pop.id === 'side') {
                state.modSel = null;
                select(null);
            } else if (pop.id === 'pside') {
                state.pkgSel = null;
                renderPkgSide();
                pgraph.highlight(null);
            } else {
                state.modGraphSel = null;
                renderModSide();
                mgraph.highlight(null);
            }
        }
    });
    // ---------- The pop-up: what was clicked, beside it ----------
    //
    // Each view has one pop-up (#side, #pside, #mside), shown only while it has something in it. It stands beside
    // what it is about, and follows it as the graph moves; a form stays where it opened, beside the button that
    // opened it, or where the pop-up was when it turned into the form.

    /** Where a theorem is drawn: its node in the graph, or its card. */
    const drawnAt = (key: string): Element | null =>
        state.mode === 'graph'
            ? document.querySelector(`#stage .node[data-id="${CSS.escape(gid(key))}"]`)
            : document.querySelector(`#cards .card[data-key="${CSS.escape(key)}"]`);
    /** What a pop-up stands beside while it shows what was clicked: the thing itself, wherever it is now. */
    function followed(id: string): Element | null {
        const q = (sel: string) => document.querySelector(sel);
        if (id === 'side') {
            if (state.sel) return drawnAt(state.sel);
            if (state.modSel) return q(`#stage .hull-label[data-group="${CSS.escape(regionOf(state.modSel))}"]`);
            if (state.setSel) return q('#scopes .ws.cur');
            return null;
        }
        if (id === 'pside') return state.pkgSel ? q(`#pstage .node[data-id="${CSS.escape(state.pkgSel)}"]`) : null;
        return state.modGraphSel ? q(`#mstage .node[data-id="${CSS.escape(state.modGraphSel)}"]`) : null;
    }
    // The button that opened the last form: any button outside the pop-ups and the graphs.
    let opener: Element | null = null;
    let freshOpener = false;
    document.addEventListener(
        'click',
        (e) => {
            const t = e.target instanceof Element ? e.target.closest('button') : null;
            if (!t || t.closest('#side, .also-pop, #pside, #mside, svg, #results, #picker')) return;
            opener = t;
            freshOpener = true;
        },
        true,
    );
    const phone = matchMedia('(max-width: 720px)');
    /** Puts a pop-up beside `by`: to its right if there is room, else to its left, and always inside its view. */
    function place(pop: HTMLElement, by: Element) {
        if (phone.matches) return; // on a phone it is a sheet along the bottom
        const r = by.getBoundingClientRect();
        if (!r.width && !r.height) return;
        const v = pop.parentElement!.getBoundingClientRect();
        const w = pop.offsetWidth,
            h = pop.offsetHeight,
            gap = 14,
            m = 8;
        let x = r.right - v.left + gap;
        if (x + w > v.width - m) x = r.left - v.left - gap - w;
        x = Math.max(m, Math.min(x, v.width - w - m));
        const y = Math.max(m, Math.min(r.top - v.top - 10, v.height - h - m));
        pop.style.left = `${Math.round(x)}px`;
        pop.style.top = `${Math.round(y)}px`;
    }
    const pops = ['side', 'pside', 'mside'].map((id) => $(id));
    const shown = (pop: HTMLElement) => !pop.hidden && !pop.parentElement!.hidden;
    function follow() {
        for (const pop of pops) {
            if (!shown(pop)) continue;
            if (pop.id === 'side' && state.form) continue; // a form stays where it is
            const t = followed(pop.id);
            if (t) place(pop, t);
        }
        // With several theorems selected, each has its pop-up beside it. On a phone, only the last one clicked: its
        // sheet along the bottom.
        const several: [HTMLElement, Element][] = [];
        for (const [k, pop] of alsoPops) {
            const at = drawnAt(k);
            pop.hidden = !at || phone.matches || !!state.form;
            if (pop.hidden) continue;
            place(pop, at!);
            several.push([pop, at!]);
        }
        if (several.length && shown($('side')) && state.sel) several.push([$('side'), drawnAt(state.sel)!]);
        unstack(several.filter(([, at]) => at));
    }
    /**
     * Pop-ups beside theorems near one another would cover one another. From the top, each takes the free place
     * nearest the one beside its theorem: beside, above or below a pop-up already placed, and inside the view. Only if
     * there is none does it go below the others.
     */
    interface Box {
        x: number;
        y: number;
        w: number;
        h: number;
    }
    function unstack(list: [HTMLElement, Element][]) {
        const gap = 8,
            m = 8;
        const sorted = list
            .map(([p, at]) => ({ p, y: at.getBoundingClientRect().top }))
            .sort((a, b) => a.y - b.y)
            .map((e) => e.p);
        const done: Box[] = [];
        const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        for (const p of sorted) {
            const view = p.parentElement!.getBoundingClientRect();
            const at: Box = { x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight };
            const inside = (b: Box) =>
                b.x >= m - 0.5 &&
                b.y >= m - 0.5 &&
                b.x + b.w <= view.width - m + 0.5 &&
                b.y + b.h <= view.height - m + 0.5;
            const places: Box[] = [at];
            for (const o of done)
                places.push(
                    { ...at, x: o.x + o.w + gap },
                    { ...at, x: o.x - at.w - gap },
                    { ...at, y: o.y + o.h + gap },
                    { ...at, y: o.y - at.h - gap },
                    { ...at, x: o.x + o.w + gap, y: o.y },
                    { ...at, x: o.x - at.w - gap, y: o.y },
                );
            const free = places
                .filter((b) => inside(b) && !done.some((o) => meets(b, o)))
                .sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0];
            let b = free;
            if (!b) {
                b = { ...at };
                for (let moved = true; moved;) {
                    moved = false;
                    for (const o of done)
                        if (meets(b, o)) {
                            b.y = o.y + o.h + gap;
                            moved = true;
                        }
                }
            }
            p.style.left = `${Math.round(b.x)}px`;
            p.style.top = `${Math.round(b.y)}px`;
            done.push(b);
        }
    }
    for (const pop of pops) {
        pop.hidden = true;
        new MutationObserver(() => {
            const was = pop.hidden;
            pop.hidden = !pop.childElementCount;
            if (!pop.hidden) $('tip').hidden = true;
            if (!pop.hidden && pop.id === 'side' && state.form && (was || freshOpener) && opener) place(pop, opener);
            freshOpener = false;
            follow();
        }).observe(pop, { childList: true });
    }
    const frame = () => {
        follow();
        requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    document.addEventListener(
        'toggle',
        (e) => {
            const d = e.target;
            if (!(d instanceof HTMLDetailsElement) || !d.dataset.more) return;
            if (d.open) moreOpen.add(d.dataset.more);
            else moreOpen.delete(d.dataset.more);
        },
        true,
    );
    // The wheel over a pop-up goes through to the graph under it: a zoom doesn't stop because the pointer passed
    // over one. Only a wheel that starts over a pop-up with more to show, and isn't a pinch, scrolls the pop-up.
    document.addEventListener(
        'wheel',
        (e) => {
            const pop =
                e.target instanceof Element ? e.target.closest<HTMLElement>('#side, .also-pop, #pside, #mside') : null;
            if (!pop || phone.matches) return;
            const graph =
                pop.id === 'pside' ? pgraph : pop.id === 'mside' ? mgraph : state.mode === 'graph' ? tgraph : null;
            if (!graph) return;
            const zooming = e.timeStamp - graph.lastWheel < 400;
            if (!zooming && !e.ctrlKey && scrolls(e.target as Element, pop, e.deltaY)) return;
            graph.wheel(e);
        },
        { passive: false, capture: true },
    );
    /** Whether the wheel would scroll something in a pop-up, from `el` out to the pop-up itself, that way. */
    function scrolls(el: Element, pop: HTMLElement, dy: number): boolean {
        for (let n: Element | null = el; n && pop.contains(n); n = n.parentElement) {
            const o = getComputedStyle(n).overflowY;
            if (o !== 'auto' && o !== 'scroll') continue;
            if (dy > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : dy < 0 && n.scrollTop > 0) return true;
        }
        return false;
    }
    $('v-beliefs').addEventListener('click', () => setView('beliefs'));
    $('v-modules').addEventListener('click', () => setView('modules'));
    $('v-packages').addEventListener('click', () => {
        setView('packages');
        void askNode(); // what it keeps may have changed since: `dpm pack` in a terminal, say
    });
    $('new-btn').addEventListener('click', openNew);
    field('q').addEventListener('input', (e) => search((e.target as HTMLInputElement).value));
    field('q').addEventListener('focus', (e) => search((e.target as HTMLInputElement).value));
    $('stage').addEventListener('dblclick', () => tgraph.refit());
    $('pstage').addEventListener('dblclick', () => pgraph.refit());
    $('mstage').addEventListener('dblclick', () => mgraph.refit());

    // A file changed on disk, in an opened folder: it is read again, and shown. Revival's own writes come back
    // this way too, once they have been read already: then nothing has changed, and nothing is drawn again.
    host.watch((path) => {
        if (![...locals.values()].some((f) => f.path === path)) return;
        reread(path).then(
            (changed) => changed && render(),
            () => undefined, // Gone, or not a package folder any more: what is open stays as it was.
        );
    });
    state.loaded = nothing();
    setView(state.view);
    void watchNode();
    // Ready to search. Not on a phone, where it would bring the keyboard up.
    if (!phone.matches) field('q').focus();
}
