// What the window shows: the page, what is selected in each, and the form that is open. What is open, and what is in
// it, is the session's (src/session/session.ts).
import type { Theorem } from '../model/source';

/** `map` is the one page (src/map/), shown instead of the other three when the address ends in ?map. */
export type View = 'beliefs' | 'modules' | 'packages' | 'map';
export type Mode = 'graph' | 'cards';
export type Kind = 'all' | 'axiom' | 'inference';
export type Scope =
    | { kind: 'all' }
    | { kind: 'module' | 'package'; name: string }
    /** A package outside every open set, or just one of its modules. */
    | { kind: 'browse'; name: string; module?: string };
export type FormMode = 'new' | 'edit' | 'module' | 'open' | 'package' | 'deps';

export const createState = () => ({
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
    mapPkgs: [] as string[], // the packages open or picked on the map
    boxes: new Set() as ReadonlySet<string>, // the boxes open on the map, by key (src/map/types.ts)
    form: null as { mode: FormMode; key?: string } | null, // while a form is open
    lastModule: null as string | null, // where the last theorem or module was added
    shown: new Map<string, Theorem>(), // the theorems the graph shows, by graph id
});
export type UiState = ReturnType<typeof createState>;
