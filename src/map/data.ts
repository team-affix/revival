// What the map shows, worked out from the packages: no drawing. What a package holds, how much and what it imports
// are read from its files alone; only the modules whose boxes are open have their theorems loaded.
import { modulesAbove, outline, resolveImport } from '../model/modules';
import { type AbsentPackage, shortCid } from '../model/packages';
import { moduleOfPath, type Theorem } from '../model/source';
import type { PackagesData, ReadState } from '../packages/data';
import { pkgOf, type Load, type Session } from '../session/session';
import {
    type Key,
    type MapData,
    type MapState,
    modKey,
    type ModuleBox,
    type ModuleEverywhere,
    type PackageBox,
    parseKey,
    pkgKey,
    thmKey,
} from './types';

/** What the map asks about packages. */
type PackagesAsked = Pick<PackagesData, 'absent' | 'lacking' | 'pinnedOf' | 'readState' | 'stateOf'>;

export function createMapData(
    session: Session,
    { absent, lacking, pinnedOf, readState, stateOf }: PackagesAsked,
    state: MapState,
) {
    const { browseLoad, colorOf, filesOf, holderOf, isLocal, loadOf, modulesOf, titleOf, treeOf } = session;

    /** A package's theorems, as the open drafts that hold it show them, the one worked in first; or else on its own. */
    const loadWith = (pkg: string): Load => holderOf(pkg) ?? browseLoad(pkg);
    /** The package whose tree a package's imports are looked for in. */
    const rootWith = (pkg: string) => session.setHolding(pkg) ?? pkg;

    /** A key of `L`'s, as the map has it. */
    const keyIn = (L: Load, k: string): Key[] => {
        const d = L.byKey.get(k);
        return d ? [thmKey(pkgOf(d), k)] : [];
    };
    const published = () => session.packages.map((p) => p.cid);

    /** What a draft or a pinned package depends on that isn't here, by CID: it is on the map all the same. */
    const away = () => (gone ??= new Map(absent().map((a) => [a.cid, a])));
    let gone: Map<string, AbsentPackage> | null = null;
    const onMapDeps = (n: string) => session.wants(n).filter((c) => session.known(c) || away().has(c));

    /** How far each package is from the open drafts, at most: they are 0. */
    function depths(): Map<string, number> {
        const depth = new Map<string, number>();
        const walk = (n: string, d: number) => {
            if ((depth.get(n) ?? -1) >= d) return;
            depth.set(n, d);
            if (session.known(n)) for (const c of onMapDeps(n)) walk(c, d + 1);
        };
        for (const r of session.open) walk(r, 0);
        return depth;
    }

    /** The packages open or picked. */
    function looked(): string[] {
        const out = [...state.open].filter((k) => k.startsWith('p:')).map((k) => parseKey(k).pkg);
        if (state.picked?.k === 'one') out.push(parseKey(state.picked.key).pkg);
        else if (state.picked) out.push(...holdersOf(state.picked.module));
        return out;
    }
    /** The packages on the map, in order, with how far from the drafts each is. */
    function onMap(): [string, number | null][] {
        const depth = depths();
        const drafts = session.open.filter((r) => depth.get(r) === 0);
        const used = [...depth].filter(([n]) => !drafts.includes(n)).sort((a, b) => a[1] - b[1]);
        const more = [...published(), ...away().keys()].filter((n) => !depth.has(n));
        return [...drafts.map((n): [string, number] => [n, 0]), ...used, ...more.map((n): [string, null] => [n, null])];
    }

    function moduleBox(
        pkg: string,
        file: string,
        tree: { id: string; deps: string[]; files: Record<string, string> }[],
        names: ReadonlySet<string>,
    ) {
        const name = moduleOfPath(file);
        const key = modKey(pkg, name);
        const open = state.open.has(key);
        const above = modulesAbove(name, names);
        const shows = open && [pkgKey(pkg), ...above.map((m) => modKey(pkg, m))].every((k) => state.open.has(k));
        const { imports, theorems } = outline(filesOf(pkg)[file]!);
        const box: ModuleBox = {
            key,
            name,
            ...(above[0] ? { parent: modKey(pkg, above[0]) } : {}),
            count: theorems.length,
            names: theorems,
            imports: imports.flatMap((i) => {
                const found = resolveImport(i, tree);
                return found.k === 'found' ? [modKey(found.pkg, found.name)] : [];
            }),
            open,
            theorems: shows ? theoremsOf(pkg, name) : [],
        };
        return box;
    }
    function theoremsOf(pkg: string, module: string): ModuleBox['theorems'] {
        const L = loadWith(pkg);
        return (
            inModules(L, pkg)
                .get(module)
                ?.map((d) => ({
                    key: thmKey(pkg, d.key),
                    name: d.name,
                    axiom: d.kind === 'axiom',
                    contra: d.prop === 'false',
                    prop: d.view || d.prop,
                    desc: d.desc,
                    rests: d.restsOn.length,
                    uses: d.uses.flatMap((u) => keyIn(L, u)),
                })) ?? []
        );
    }
    // A load never changes, so which of its theorems are in which module is worked out once.
    const sorted = new WeakMap<Load, Map<string, Map<string, Theorem[]>>>();
    function inModules(L: Load, pkg: string): Map<string, Theorem[]> {
        let by = sorted.get(L);
        if (!by) {
            sorted.set(L, (by = new Map()));
            for (const d of L.decls) {
                const mods = by.get(pkgOf(d)) ?? by.set(pkgOf(d), new Map()).get(pkgOf(d))!;
                (mods.get(d.module) ?? mods.set(d.module, []).get(d.module)!).push(d);
            }
        }
        return by.get(pkg) ?? new Map();
    }

    function packageBox(pkg: string, depth: number | null): PackageBox {
        const draft = isLocal(pkg);
        const open = state.open.has(pkgKey(pkg));
        const tree = treeOf(rootWith(pkg)).map((id) => ({ id, deps: session.wants(id), files: filesOf(id) }));
        const names = new Set(modulesOf(pkg));
        const modules = Object.keys(filesOf(pkg))
            .sort()
            .map((f) => moduleBox(pkg, f, tree, names));
        const problem = draft && session.problemsOf(pkg)[0];
        // Of a draft, `problem` says what is wrong in it.
        const read: ReadState = draft || open || lacking(pkg).length ? readState(pkg) : { k: 'ok' };
        const lost = draft ? session.local(pkg).lost : undefined;
        return {
            key: pkgKey(pkg),
            pkg,
            title: titleOf(pkg),
            color: colorOf(pkg),
            draft,
            current: pkg === session.mine,
            depth,
            deps: onMapDeps(pkg).map(pkgKey),
            pinned: draft ? undefined : pinnedOf(pkg),
            here: { k: 'ok' },
            unavailable: lacking(pkg)
                .filter((c) => stateOf(c).k === 'unavailable')
                .map(pkgKey),
            count: modules.reduce((n, m) => n + m.count, 0),
            open,
            modules,
            read: draft && read.k === 'bad' ? { k: 'ok' } : read,
            ...(problem ? { problem: problem.message } : {}),
            ...(lost ? { lost } : {}),
        };
    }

    /** One that isn't here: only its CID is known. */
    const absentBox = ({ cid, pinned, state: here }: AbsentPackage, depth: number | null): PackageBox => ({
        key: pkgKey(cid),
        pkg: cid,
        title: shortCid(cid),
        color: colorOf(cid),
        draft: false,
        current: false,
        depth,
        deps: [],
        pinned,
        here,
        unavailable: [],
        count: 0,
        open: false,
        modules: [],
        read: { k: 'ok' },
    });

    // Several parts ask for the same as the window is drawn: it is worked out once for each time.
    let boxes: PackageBox[] | null = null;
    const packages = () =>
        (boxes ??= onMap().map(([n, d]) => (session.known(n) ? packageBox(n, d) : absentBox(away().get(n)!, d))));

    /** The packages with a module of this name: open drafts first. */
    const holdersOf = (module: string) =>
        [...session.open, ...published()].filter((n) => modulesOf(n).includes(module));

    function modules(): ModuleEverywhere[] {
        const by = new Map<string, ModuleEverywhere>();
        for (const pkg of [...session.open, ...published()])
            for (const name of modulesOf(pkg)) {
                const at = by.get(name) ?? by.set(name, { name, holders: [] }).get(name)!;
                at.holders.push({
                    key: modKey(pkg, name),
                    pkg,
                    title: titleOf(pkg),
                    color: colorOf(pkg),
                    draft: isLocal(pkg),
                });
            }
        const rank = ({ holders }: ModuleEverywhere) =>
            holders.some((h) => h.pkg === session.mine) ? 0 : holders[0]!.draft ? 1 : 2;
        return [...by.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    }

    // ---------- What is lit ----------

    /** What a theorem rests on and what uses it, all the way, in every open draft that holds it. */
    function aroundTheorem(pkg: string, key: string): Set<Key> {
        const out = new Set<Key>();
        const holders = session.open.filter((r) => treeOf(r).includes(pkg)).map(loadOf);
        for (const L of holders.length ? holders : [browseLoad(pkg)]) {
            const d = L.byKey.get(key);
            if (!d || pkgOf(d) !== pkg) continue;
            for (const next of [(k: string) => L.byKey.get(k)?.uses, (k: string) => L.usedBy.get(k)]) {
                const seen = new Set([key]);
                for (const k of seen) for (const n of next(k) ?? []) seen.add(n);
                for (const k of seen) for (const at of keyIn(L, k)) out.add(at);
            }
        }
        return out;
    }
    function lit(): ReadonlySet<Key> | null {
        const { picked } = state;
        if (!picked) return null;
        const out = new Set<Key>();
        /** Lights it, the boxes it is in, and what is in it. */
        const light = (key: Key) => {
            const at = parseKey(key);
            out.add(key).add(pkgKey(at.pkg));
            const modules = packages().find((p) => p.pkg === at.pkg)?.modules ?? [];
            const names = new Set(modules.map((m) => m.name));
            const above = (m: string) => [m, ...modulesAbove(m, names)];
            if (at.k !== 'p')
                for (const m of above(at.k === 'm' ? at.name : at.name.slice(0, at.name.lastIndexOf('.'))))
                    out.add(modKey(at.pkg, m));
            if (at.k === 't') return;
            for (const m of modules)
                if (at.k === 'p' || above(m.name).includes(at.name))
                    for (const k of [m.key, ...m.theorems.map((t) => t.key)]) out.add(k);
        };
        if (picked.k === 'everywhere') {
            for (const pkg of holdersOf(picked.module)) light(modKey(pkg, picked.module));
            return out;
        }
        const { key } = picked;
        const at = parseKey(key);
        light(key);
        if (at.k === 't')
            for (const t of [key, ...state.also]) {
                light(t);
                const { pkg, k, ...rest } = parseKey(t);
                if (k === 't' && 'name' in rest) for (const n of aroundTheorem(pkg, rest.name)) light(n);
            }
        for (const p of packages()) {
            if (at.k === 'p' && (p.key === key || p.deps.includes(key)))
                for (const n of p.key === key ? p.deps : [p.key]) light(n);
            if (at.k === 'm')
                for (const m of p.modules) {
                    if (m.key === key) m.imports.forEach(light);
                    if (m.imports.includes(key)) light(m.key);
                }
        }
        return out;
    }

    let shining: ReadonlySet<Key> | null | undefined;
    const data: MapData = { packages, modules, lit: () => (shining === undefined ? (shining = lit()) : shining) };
    return {
        ...data,
        loadWith,
        looked,
        /** Whether this package is on the map, here or not. */
        has: (pkg: string) => session.known(pkg) || away().has(pkg),
        /** A package's modules, and how many theorems are written in each. */
        sizes: (pkg: string): [Key, number][] =>
            Object.entries(filesOf(pkg)).map(([f, text]) => [
                modKey(pkg, moduleOfPath(f)),
                outline(text).theorems.length,
            ]),
        /** Something changed: what is asked next is worked out afresh. */
        stale() {
            boxes = gone = null;
            shining = undefined;
        },
    };
}
