// What the window shows of the theorem, module or package picked, and the form that is open. What else the map shows is
// in src/map/page.ts; what is open, and what is in it, is the session's (src/session/session.ts).

/** Where the theorem picked is read: in the belief set being worked in, or in a package outside every open one. */
export type Scope = { kind: 'all' } | { kind: 'browse'; name: string };
export type FormMode = 'new' | 'edit' | 'module' | 'open' | 'package' | 'deps';

export const createState = () => ({
    scope: { kind: 'all' } as Scope,
    sel: null as string | null, // the theorem picked, by key: the one clicked last, when several are
    also: [] as string[], // the other theorems picked with it (shift, ctrl or cmd and a click, or a box)
    alsoFor: null as string | null, // the sel they were picked with: once sel changes otherwise, they aren't
    modSel: null as string | null, // the module picked: "<package>::<module>"
    pkgSel: null as string | null, // the package picked
    mapPkgs: [] as string[], // the packages open or picked on the map
    boxes: new Set() as ReadonlySet<string>, // the boxes open on the map, by key (src/map/types.ts)
    opened: new Set<string>(), // the drafts just opened: the map opens their boxes when it is next drawn
    noDrafts: undefined as string | undefined, // why the drafts folder couldn't be read
    form: null as { mode: FormMode; key?: string } | null, // while a form is open
    lastModule: null as string | null, // where the last theorem or module was added
});
export type UiState = ReturnType<typeof createState>;
