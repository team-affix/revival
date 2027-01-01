// What the window shows: every package, module and theorem on one map, as boxes inside boxes. What its parts tell each other.
//
// What is expanded and what is selected is held once, for the tree and the map alike: in state.ts, which page.ts alone
// changes. A part keeps no copy, and changes nothing itself: it calls an action, and page.ts then draws every part again. Each part is made once, by its own file:
//
//   graph.ts    createMapGraph    the map, in #map                                Graph
//   tree.ts     createMapTree     the left column, in #maplist                    Part
//   menu.ts     createMenu        what a right-click shows, in #menu
//   compare.ts  createCompare     what a pick of one module everywhere says,      Pop
//                                 in #mapside
//
// page.ts draws a phone's tabs (#tabs), and shows a pop-up by asking the part that has it: a theorem's in #side, a module's in #mside, a package's or an open
// draft's in #pside. Forms are where they always were: in #side and #pside.
//
// A button can call for an action by itself, wherever it is, with data-act and data-box or data-module: see acts in
// page.ts. Others go to something with nav.go (src/shell/page.ts), which goes there on the map.
import type { TheoremName } from '../model/modules';
import type { ReadState } from '../packages/data';
import type { App } from '../shell/page';

// ---------- What there is, by key ----------

/**
 * Anything on the map: `p:<package>`, `m:<package>::<module>`, or `t:<package>::<Module.name>`. A package is a draft's
 * name or a CID, as everywhere else. In the page, an element that stands for one has it in data-box.
 */
export type Key = `p:${string}` | `m:${string}` | `t:${string}`;
export const pkgKey = (pkg: string): Key => `p:${pkg}`;
export const modKey = (pkg: string, module: string): Key => `m:${pkg}::${module}`;
export const thmKey = (pkg: string, theorem: string): Key => `t:${pkg}::${theorem}`;
/** What a key names. `name` is the module's name, or the theorem's with its module's (Ethics.Kant.lying_is_wrong). */
export function parseKey(key: Key): { k: 'p'; pkg: string } | { k: 'm' | 't'; pkg: string; name: string } {
    const rest = key.slice(2);
    if (key.startsWith('p:')) return { k: 'p', pkg: rest };
    const i = rest.indexOf('::');
    return { k: key.startsWith('m:') ? 'm' : 't', pkg: rest.slice(0, i), name: rest.slice(i + 2) };
}

// ---------- What is shown ----------

/** What is picked: one thing on the map, or one module wherever it is, by its name ("Ethics.Core, in 3 packages"). */
export type Picked = { k: 'one'; key: Key } | { k: 'everywhere'; module: string };
/** What a phone shows, one at a time: elsewhere both are there. */
export type Tab = 'tree' | 'map';

/** The tree's filter, and what was expanded and collapsed in the filtered tree: the map knows nothing of it. */
export interface Filter {
    readonly text: string;
    readonly rows: ReadonlyMap<Key, boolean>;
    /** Everything was collapsed since this was typed, but for what `rows` says. */
    readonly collapsed: boolean;
}

/** What state.ts holds. Every part reads it; only the actions change it. */
export interface MapState {
    readonly tab: Tab;
    /**
     * The packages and modules that are expanded, by key, in the tree and on the map. A module may be, in a package that
     * isn't. The tree asks rowExpanded (state.ts), which knows of the filter.
     */
    readonly open: ReadonlySet<Key>;
    readonly picked: Picked | null;
    /** The other theorems picked with it (shift and a click, or a box drawn). */
    readonly also: readonly Key[];
    readonly filter: Filter;
}

/** A theorem, in an open module. */
export interface TheoremBox {
    key: Key;
    /** Without its module's. */
    name: string;
    axiom: boolean;
    /** It proves false. */
    contra: boolean;
    /** Its proposition, as Unilog prints it: reading() in src/ui/words.ts says it in words. */
    prop: string;
    desc: string;
    /** How many axioms it rests on. */
    rests: number;
    /** The theorems its proof uses, in any package: drawn or not. */
    uses: Key[];
}
export interface ModuleBox {
    key: Key;
    /** Whole, dots and all. */
    name: string;
    /** The module it is nested in: Ethics.Core is in Ethics, when its package has that. Else it is in its package. */
    parent?: Key;
    /** How many theorems are written in it, whether or not they can be read: not those of the modules nested in it. */
    count: number;
    /** Those theorems, in the order they are written, open or not. Nothing is loaded for them. */
    names: readonly TheoremName[];
    /** The modules it imports, as far as they are found, in any package: drawn or not. */
    imports: Key[];
    open: boolean;
    /** Only while it and all it is in are open: none when they don't load, and then the package's `read` says why. */
    theorems: TheoremBox[];
}
/** Whether what a package holds is known: its node has given it, is looking for it, or couldn't get it, and why not. */
export type Here = { k: 'ok' } | { k: 'fetching' } | { k: 'unavailable'; why: string };
export interface PackageBox {
    key: Key;
    /** The draft's name or the CID. */
    pkg: string;
    /** The draft's name or the short CID. */
    title: string;
    /** A CSS colour. */
    color: string;
    draft: boolean;
    /** The draft being worked in. */
    current: boolean;
    /** Its column: the drafts' is 0, then how far from them it is, at most. Null when no open draft uses it. */
    depth: number | null;
    /** The packages it depends on: those on the map, the unavailable ones too. */
    deps: Key[];
    /** Whether the node has it pinned. Undefined for a draft, and while no node says. */
    pinned?: boolean;
    /** Whether it is here. One that isn't has no modules, and can't be expanded. */
    here: Here;
    /** Of those it depends on, itself or through another, the ones that are unavailable. */
    unavailable: Key[];
    count: number;
    open: boolean;
    /** All of them, by name, open or not, those nested in another too. */
    modules: ModuleBox[];
    /** Whether all of it can be read. Closed, it says only what it needs that isn't here: the rest takes loading it. */
    read: ReadState;
    /** A draft that doesn't check on disk: what is wrong, in a line. */
    problem?: string;
    /** Why a draft didn't load. Then nothing is in its box. */
    lost?: string;
}
/** One module's name, wherever it is. */
export interface ModuleEverywhere {
    name: string;
    /** The packages with a module of that name: open drafts first. */
    holders: { key: Key; pkg: string; title: string; color: string; draft: boolean }[];
}

/** data.ts: what there is to draw. Plain data, and nothing is fetched by asking. */
export interface MapData {
    /** In the order they are laid out: by column, the drafts as they were opened; then those no draft uses. */
    packages(): PackageBox[];
    /** Every module name on this computer: those of the open drafts first, then by name. Reads files alone. */
    modules(): ModuleEverywhere[];
    /**
     * What stays lit while something is picked: every other key fades. Null when nothing does. For a theorem, it, what
     * it rests on and what uses it; for a module or a package, it, and what it has an arrow to or from, with what is
     * in them; for one module everywhere, each of them, with what is in it. The boxes these are in are here too.
     */
    lit(): ReadonlySet<Key> | null;
}

// ---------- What can be done ----------

export interface MapActions {
    /**
     * Expands or collapses it, in the tree and on the map. What was expanded in it is so again when it is. When what is
     * selected is in what is collapsed, that is selected instead.
     */
    toggle(key: Key, expanded?: boolean): void;
    /** The arrow of a row of the tree. As toggle, but while the tree is filtered it changes the filtered tree alone. */
    toggleRow(key: Key, expanded: boolean): void;
    /** Collapses everything, in the tree and on the map (data-act="collapse-all"). */
    collapseAll(): void;
    /** What is typed in the tree's filter. The map stays as it is. */
    filter(text: string): void;
    /** Selects it where it is on the map, which doesn't move, and shows its pop-up. Null selects nothing. While a proof is written, a theorem goes in it. */
    pick(what: Picked | null): void;
    /** Adds theorems to those picked; `on` false takes them out, and left out, it is each the other way round. */
    pickAlso(keys: Key[], on?: boolean): void;
    /** Selects it from anywhere, such as a row of the tree: what it is in is expanded, and the map goes to it. */
    go(what: Picked): void;
    setTab(tab: Tab): void;
    /**
     * Shows what can be done with this, at a point in the window: it was right-clicked, or pressed long, or the Menu key
     * or Shift+F10 was pressed on it. Null is empty space. `from` is its element, which the keyboard goes back to.
     */
    menu(key: Key | null, at: { x: number; y: number }, from: HTMLElement): void;
}

// ---------- The parts ----------

/** What each part is given. */
export interface MapContext {
    app: App;
    state: MapState;
    data: MapData;
    act: MapActions;
}
/** A part draws what is there now into its own element, over what it drew before. */
export interface Part {
    draw(): void;
}
export interface Graph extends Part {
    /** What the pop-up stands beside: the element of this, if it is drawn. */
    elementOf(key: Key): Element | null;
    /** Brings these into view, after draw(). */
    reveal(keys: Key[]): void;
    /** The wheel, turned over a pop-up on top of the map: the map zooms. */
    wheel(e: WheelEvent): void;
    /** When the wheel last zoomed it: a zoom that is under way goes on zooming, whatever it passes over. */
    lastWheel: number;
    /** Frames what is on the map afresh: after another draft is opened, say, or a click twice on nothing. */
    refit(): void;
}
/** What a pop-up says of something, as HTML: its buttons have data-act, as everywhere. */
export interface Pop {
    html(what: string): string;
}
