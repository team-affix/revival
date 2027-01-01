// What is expanded and what is selected, in the tree and on the map alike: there is one of each, here, and both draw it.
// Nothing is drawn here, and no element is known. page.ts calls these, for the actions of types.ts, and then draws.
import { modulesAbove } from '../model/modules';
import { type Key, type MapState, modKey, parseKey, type Picked, pkgKey } from './types';

/** What a theorem or a module is in, from the package down. `modulesOf` names a package's modules: none if it isn't here. */
export function containersOf(key: Key, modulesOf: (pkg: string) => readonly string[]): Key[] {
    const to = parseKey(key);
    if (to.k === 'p') return [];
    const module = to.k === 't' ? to.name.slice(0, to.name.lastIndexOf('.')) : to.name;
    const above = modulesAbove(module, new Set(modulesOf(to.pkg))).reverse();
    return [pkgKey(to.pkg), ...[...above, ...(to.k === 't' ? [module] : [])].map((m) => modKey(to.pkg, m))];
}

/**
 * Whether a row of the tree is expanded. It is when its box on the map is; but while the tree is filtered it is when
 * something in it matches (`matchInside`), and its arrow then expands and collapses it in the filtered tree alone.
 */
export const rowExpanded = ({ open, filter }: Pick<MapState, 'open' | 'filter'>, key: Key, matchInside = false) =>
    filter.text.trim() ? (filter.rows.get(key) ?? (matchInside && !filter.collapsed)) : open.has(key);

export function createMapState(modulesOf: (pkg: string) => readonly string[]) {
    const open = new Set<Key>();
    const filtered = (text: string) => ({ text, rows: new Map<Key, boolean>(), collapsed: false });
    const at = {
        tab: 'map' as MapState['tab'],
        open,
        picked: null as Picked | null,
        also: [] as readonly Key[],
        filter: filtered(''),
    };
    const containers = (key: Key) => containersOf(key, modulesOf);

    /** Expands what something is in, and nothing else: then it can be seen. */
    function show(key: Key) {
        for (const k of containers(key)) {
            open.add(k);
            if (at.filter.text.trim()) at.filter.rows.set(k, true);
        }
    }
    /** Expands a package or a module, and what it is in. A package with one module expands that with it. */
    function expand(key: Key) {
        const { k, pkg } = parseKey(key);
        if (k === 't') return;
        for (const c of containers(key)) open.add(c);
        open.add(key);
        const modules = k === 'p' ? modulesOf(pkg) : [];
        if (modules.length === 1) open.add(modKey(pkg, modules[0]!));
    }
    /** What is to be selected once things are collapsed. `into`: what hides something now, if anything does. */
    function afterHiding(into: (key: Key) => Key | undefined): Picked | null {
        at.also = at.also.filter((k) => !into(k));
        const now = at.picked?.k === 'one' && into(at.picked.key);
        return now ? { k: 'one', key: now } : at.picked;
    }
    /**
     * Collapses it. What is expanded in it is so again when it is. Gives what is to be selected now: this, if what was is
     * in it.
     */
    function collapse(key: Key): Picked | null {
        open.delete(key);
        return afterHiding((k) => (containers(k).includes(key) ? key : undefined));
    }
    /** Collapses everything, in a filtered tree too. Gives what is to be selected now. */
    function collapseAll(): Picked | null {
        open.clear();
        at.filter.rows.clear();
        at.filter.collapsed = true;
        return afterHiding((k) => containers(k)[0]);
    }
    /** Selects this, with these theorems, and nothing else. What they are in is expanded. */
    function select(what: Picked | null, also: readonly Key[] = []) {
        at.picked = what;
        at.also = also;
        if (what?.k === 'one') for (const k of [...also, what.key]) show(k);
    }
    /** Filters the tree. With nothing typed it is as the map is again. */
    const filter = (text: string) => void (at.filter = filtered(text));
    /** Expands or collapses a row of the filtered tree, there alone. */
    const setRow = (key: Key, expanded: boolean) => void at.filter.rows.set(key, expanded);

    return {
        at: at as MapState,
        containers,
        expand,
        collapse,
        collapseAll,
        select,
        filter,
        setRow,
        setTab: (t: MapState['tab']) => void (at.tab = t),
    };
}
