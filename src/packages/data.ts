// Packages, for the Packages page and for whatever looks at one: what a package lacks and getting it, how packages
// depend on each other, and what the host does with them (drafts, dependencies, packing, rebasing). No drawing.
import type { Host, Package, RebaseEvent } from '../model/packages';
import { problemText } from '../model/problems';
import { clean, pkgOf, type Session } from '../session/session';
import type { Nav } from '../shell/page';
import type { UiState } from '../shell/state';

/** Whether all of a package can be read, and if not, why: `needs` is what it depends on that isn't here. */
export type ReadState =
    | { k: 'ok' }
    | { k: 'getting' | 'lost' | 'cancelled' | 'nonode'; needs: string[]; partly: boolean }
    | { k: 'bad'; message: string; partly: boolean };

const isAbort = (e: unknown) => (e as Error).name === 'AbortError';

export function createPackagesData(host: Host, session: Session, state: UiState, nav: Nav) {
    const {
        addPackages,
        browseLoad,
        depsOf,
        holderOf,
        isLocal,
        known,
        loadOf,
        local,
        onDisk,
        relFile,
        reread,
        takeIn,
        treeOf,
        wants,
    } = session;

    /** What a published package needs that Revival doesn't have: its modules that import from it can't be read. */
    const lacking = (n: string) => [...new Set(treeOf(n).flatMap(wants))].filter((d) => !known(d));
    const getting = new Set<string>(); // packages being looked at, whose missing dependencies are being fetched
    const notFound = new Map<string, string>(); // those whose dependencies couldn't all be had, and why
    const cancelled = new Set<string>(); // of those, the ones whose fetching the user stopped
    const keeping = new Set<string>(); // packages the node is being asked to keep
    const stops = new Map<string, AbortController>(); // what is being fetched or kept, by package: to cancel it

    /** Does `act` for a package, in a way that `cancel` can stop. */
    async function stoppable<T>(n: string, busy: Set<string>, act: (signal: AbortSignal) => Promise<T>): Promise<T> {
        const stop = new AbortController();
        busy.add(n);
        stops.set(n, stop);
        try {
            return await act(stop.signal);
        } finally {
            busy.delete(n);
            if (stops.get(n) === stop) stops.delete(n);
        }
    }
    /** Stops fetching or keeping a package. */
    const cancel = (n: string) => stops.get(n)?.abort();

    /** The node changed, so it may have what wasn't found: looking at it asks again. What the user stopped stays so. */
    function mayFindNow() {
        for (const n of notFound.keys()) if (!cancelled.has(n)) notFound.delete(n);
    }

    /** Looking at a package gets what it lacks, once: through the IPFS node, as `dpm install` would. */
    async function getMissing(n: string) {
        if (isLocal(n) || getting.has(n) || notFound.has(n) || !lacking(n).length) return;
        cancelled.delete(n);
        try {
            await stoppable(n, getting, async (signal) => {
                const got = await host.get(n, signal);
                addPackages(got.packages, true);
                if (got.missing.length)
                    notFound.set(
                        n,
                        session.node?.error ? 'no IPFS node answers' : 'nobody your IPFS node can reach has it',
                    );
            });
        } catch (e) {
            if (isAbort(e)) cancelled.add(n);
            notFound.set(n, isAbort(e) ? 'you stopped it' : (e as Error).message);
        }
        // If its theorems are what is shown, there are new ones to frame.
        nav.redraw(state.view === 'beliefs' && state.scope.kind === 'browse' && state.scope.name === n);
    }

    /**
     * Gets a package by its CID, with what it depends on, to look at. It isn't kept. Throws if it can't be had; what
     * it depends on may still be missing (`lacking`).
     */
    async function openCid(cid: string): Promise<void> {
        const n = cid.trim();
        if (known(n)) return;
        const got = await stoppable(n, getting, (signal) => host.get(n, signal));
        if (!got.packages.some((p) => p.cid === n))
            throw new Error(
                session.node?.error ? 'No IPFS node answers.' : 'It is not a package that your IPFS node can find.',
            );
        addPackages(got.packages, true);
        if (got.missing.length) notFound.set(n, 'nobody your IPFS node can reach has it');
    }

    // ---------- What the node keeps ----------

    /** Whether the IPFS node keeps a package. Undefined when it didn't say. */
    function keptOf(cid: string): boolean | undefined {
        const { node } = session;
        if (!node || node.error || node.unlisted) return undefined;
        return node.packages.find((p) => p.cid === cid)?.kept ?? false;
    }
    /** Has the node keep a package, with everything it depends on. Nothing is kept if any of that can't be had. */
    async function keep(cid: string): Promise<void> {
        if (keeping.has(cid)) return;
        await stoppable(cid, keeping, (signal) => host.keep(cid, signal));
        await nav.askNode();
    }
    /** Has the node stop keeping a package: this one only, not what it depends on. */
    async function stopKeeping(cid: string): Promise<void> {
        await host.stopKeeping(cid);
        await nav.askNode();
    }
    /** The packages being looked at, on any page: they stay while they are, whatever the node has. */
    const onScreen = (): string[] =>
        [
            state.pkgSel,
            state.scope.kind === 'browse' ? state.scope.name : null,
            state.modGraphSel?.split('::')[0],
            ...state.mapPkgs,
        ].filter((n) => !!n) as string[];

    /** Whether all of a published package can be read, and if not, why. */
    function readState(n: string): ReadState {
        const L = browseLoad(n);
        const read = new Set(L.decls.filter((d) => pkgOf(d) === n).map((d) => d.module));
        if (!L.problems.length || session.modulesOf(n).every((m) => read.has(m))) return { k: 'ok' };
        const partly = read.size > 0;
        const needs = lacking(n);
        if (!needs.length) return { k: 'bad', message: clean(L.problems[0]!.message), partly };
        const k = getting.has(n) ? 'getting' : cancelled.has(n) ? 'cancelled' : session.node?.error ? 'nonode' : 'lost';
        return { k, needs, partly };
    }

    const pkgCount = (n: string) => (holderOf(n) || browseLoad(n)).decls.filter((d) => pkgOf(d) === n).length;
    function pkgRelated(n: string | null) {
        if (!n || !known(n)) return new Set<string>(); // nothing selected
        const all = [...session.locals.keys(), ...session.packages.map((p) => p.cid)];
        return new Set([...depsOf(n), ...all.filter((m) => depsOf(m).includes(n))]);
    }
    /**
     * Where each package goes: every open belief set's tree, their roots on the left and what they depend on to the
     * right, by depth; pinned packages outside every tree in a band above.
     */
    function pkgLayout() {
        const roots = session.open;
        const tree = [...new Set(roots.flatMap((r) => loadOf(r).names))];
        const pins = session.packages.map((p) => p.cid).filter((n) => !tree.includes(n));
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
                ? n === session.mine
                    ? 'the set being worked in'
                    : 'an open belief set'
                : tree.includes(n)
                  ? 'a dependency, in a set'
                  : 'pinned, outside every open set';
        const clsOf = (n: string) =>
            roots.includes(n) ? `root${n === session.mine ? ' cur' : ''}` : tree.includes(n) ? 'tree' : 'pin';
        return { roots, tree, pins, place, statusOf, clsOf };
    }

    // ---------- What the host does with them ----------

    /** A new draft in the drafts folder `area`: the name it is open under. */
    const create = async (area: string, name: string, deps: string[]) => takeIn(await host.create(area, name, deps));
    /** Sets what an open draft depends on, and installs it. */
    async function setDeps(r: string, deps: string[]) {
        takeIn(await host.setDeps(local(r).path, deps));
        session.refresh();
    }
    /** Packs an open draft as it is on disk: its package. Throws if it doesn't check: then nothing is packed. */
    async function pack(r: string): Promise<Package> {
        await reread(local(r).path);
        const problem = onDisk(r).problems[0];
        if (problem) throw new Error(`It doesn't check, so it can't be packed. ${problemText(problem, relFile)}`);
        const p = await host.pack(local(r).path);
        addPackages([p], true);
        session.packed.set(r, p.cid);
        return p;
    }
    /** A new draft in `area`, made from a package: the name it is open under. */
    const unpack = async (cid: string, area: string, name: string) => takeIn(await host.unpack(cid, area, name));
    /** Rebases `root` from one package to another, saying what it does as it goes. */
    const rebase = (root: string, from: string, to: string, say: (e: RebaseEvent) => void) =>
        host.rebase(root, from, to, say);

    return {
        lacking,
        getting,
        notFound,
        getMissing,
        mayFindNow,
        openCid,
        cancel,
        keptOf,
        keeping,
        keep,
        stopKeeping,
        onScreen,
        readState,
        /** Why the node, which answers, didn't list what it keeps. */
        get unlisted() {
            return session.node?.unlisted;
        },
        /** The packages the node has that couldn't be read, and why. */
        get unread() {
            return session.node?.unread ?? [];
        },
        pkgCount,
        pkgRelated,
        pkgLayout,
        create,
        setDeps,
        pack,
        unpack,
        rebase,
    };
}
export type PackagesData = ReturnType<typeof createPackagesData>;
