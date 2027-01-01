// Packages, for whatever looks at one: what a package lacks and getting it, how packages
// depend on each other, and what the host does with them (drafts, dependencies, packing, rebasing). No drawing.
import type { AbsentPackage, Got, Host, Package, PackageState, RebaseEvent } from '../model/packages';
import { problemText } from '../model/problems';
import { clean, pkgOf, type Session } from '../session/session';
import type { Nav } from '../shell/page';
import type { UiState } from '../shell/state';

/** Whether all of a package loaded, and if not, why: `needs` is what it depends on that isn't here. */
export type Lacking =
    | { k: 'getting'; needs: string[] }
    /** `why`, by CID: what came of getting it. Left out for one that wasn't asked for, or that the user stopped. */
    | { k: 'missing'; needs: string[]; why: Record<string, string> };
export type ReadState = { k: 'ok' } | (Lacking & { partly: boolean }) | { k: 'bad'; message: string; partly: boolean };

const NO_NODE = 'no IPFS node answers';
const NOT_THERE = 'could not be located';
const isAbort = (e: unknown) => (e as Error).name === 'AbortError';

export function createPackagesData(host: Host, session: Session, state: UiState, nav: Nav) {
    const { addPackages, browseLoad, isLocal, known, local, onDisk, relFile, reread, takeIn, treeOf, wants } = session;

    /** What a published package needs that Revival doesn't have: its modules that import from it don't load. */
    const lacking = (n: string) => [...new Set(treeOf(n).flatMap(wants))].filter((d) => !known(d));
    const getting = new Set<string>(); // packages being looked at, whose missing dependencies are being fetched
    const notFound = new Map<string, Record<string, string>>(); // those whose dependencies couldn't all be had, and why, by CID
    const cancelled = new Set<string>(); // of those, the ones whose fetching the user stopped
    const pinning = new Set<string>(); // packages being pinned
    const stops = new Map<string, AbortController>(); // what is being fetched or pinned, by package: to cancel it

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
    /** Stops fetching or pinning a package. */
    const cancel = (n: string) => stops.get(n)?.abort();

    /** The node changed, so it may have what wasn't found: looking at it asks again. What the user stopped stays so. */
    function mayFindNow() {
        for (const n of notFound.keys()) if (!cancelled.has(n)) notFound.delete(n);
    }

    const whyOf = ({ missing, why }: Got): Record<string, string> =>
        Object.fromEntries(missing.map((c) => [c, session.node?.error ? NO_NODE : (why?.[c] ?? NOT_THERE)]));

    /** Looking at a package gets what it lacks, once: through the IPFS node, as `dpm install` would. */
    async function getMissing(n: string) {
        if (isLocal(n) || getting.has(n) || notFound.has(n) || !lacking(n).length) return;
        cancelled.delete(n);
        try {
            await stoppable(n, getting, async (signal) => {
                const got = await host.get(n, signal);
                addPackages(got.packages, true);
                if (got.missing.length) notFound.set(n, whyOf(got));
            });
        } catch (e) {
            if (isAbort(e)) cancelled.add(n);
            const why = (e as Error).message;
            notFound.set(n, isAbort(e) ? {} : Object.fromEntries(lacking(n).map((c) => [c, why])));
        }
        nav.redraw();
    }

    /**
     * Gets a package by its CID, with what it depends on, to look at. It isn't pinned. Throws if it can't be had; what
     * it depends on may still be missing (`lacking`).
     */
    async function openCid(cid: string): Promise<void> {
        const n = cid.trim();
        if (known(n)) return;
        const got = await stoppable(n, getting, (signal) => host.get(n, signal));
        if (!got.packages.some((p) => p.cid === n)) throw new Error(whyOf(got)[n] ?? NOT_THERE);
        addPackages(got.packages, true);
        if (got.missing.length) notFound.set(n, whyOf(got));
    }

    // ---------- What is pinned ----------

    /** Whether a package is pinned in the IPFS node. Undefined when it didn't say. */
    function pinnedOf(cid: string): boolean | undefined {
        const { node } = session;
        if (!node || node.error || node.unlisted) return undefined;
        return node.packages.find((p) => p.cid === cid)?.pinned ?? false;
    }
    /** Where a published package stands. */
    function stateOf(cid: string): PackageState {
        if (known(cid)) return { k: 'ok' };
        for (const n of getting) if (lacking(n).includes(cid)) return { k: 'fetching' };
        for (const why of notFound.values()) if (why[cid]) return { k: 'unavailable', reason: why[cid] };
        return { k: 'unavailable', reason: session.node?.error ? NO_NODE : NOT_THERE };
    }
    /** What pinned packages and drafts depend on directly that isn't here. */
    function absent(): AbsentPackage[] {
        const by = new Map<string, string[]>();
        const roots = [...session.locals.keys(), ...session.packages.map((p) => p.cid).filter(pinnedOf)];
        for (const n of roots)
            for (const cid of new Set(wants(n))) if (!known(cid)) by.set(cid, [...(by.get(cid) ?? []), n]);
        return [...by].flatMap(([cid, neededBy]) => {
            const state = stateOf(cid);
            return state.k === 'ok' ? [] : [{ cid, pinned: pinnedOf(cid), state, neededBy }];
        });
    }
    /** Looks for what is unavailable again: this one. */
    function retry(cid: string) {
        for (const [n, why] of notFound) if (why[cid]) notFound.delete(n);
        nav.redraw();
    }
    /** Pins a package, with everything it depends on. Nothing is pinned if any of that can't be had. */
    async function pin(cid: string): Promise<void> {
        if (pinning.has(cid)) return;
        await stoppable(cid, pinning, (signal) => host.pin(cid, signal));
        await nav.askNode();
    }
    /** Unpins a package: this one only, not what it depends on. */
    async function unpin(cid: string): Promise<void> {
        await host.unpin(cid);
        await nav.askNode();
    }
    /** The packages being looked at: they stay while they are, whatever the node has. */
    const onScreen = (): string[] =>
        [
            state.pkgSel,
            state.scope.kind === 'browse' ? state.scope.name : null,
            state.modSel?.split('::')[0],
            ...state.mapPkgs,
        ].filter((n) => !!n) as string[];

    /** Why what a package needs isn't here. Nothing is loaded for it. */
    function lackingState(n: string, needs = lacking(n)): Lacking {
        if (getting.has(n)) return { k: 'getting', needs };
        const found = cancelled.has(n) ? {} : notFound.get(n);
        const silent = !found && session.node?.error ? NO_NODE : undefined;
        const why = needs.flatMap((c) => {
            const text = found?.[c] ?? silent;
            return text ? [[c, text]] : [];
        });
        return { k: 'missing', needs, why: Object.fromEntries(why) as Record<string, string> };
    }
    /** Whether all of a published package loaded, and if not, why. */
    function readState(n: string): ReadState {
        const L = browseLoad(n);
        const read = new Set(L.decls.filter((d) => pkgOf(d) === n).map((d) => d.module));
        if (!L.problems.length || session.modulesOf(n).every((m) => read.has(m))) return { k: 'ok' };
        const partly = read.size > 0;
        const needs = lacking(n);
        if (!needs.length) return { k: 'bad', message: clean(L.problems[0]!.message), partly };
        return { ...lackingState(n, needs), partly };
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
        pinnedOf,
        stateOf,
        absent,
        retry,
        pinning,
        pin,
        unpin,
        onScreen,
        readState,
        lackingState,
        /** Why the node, which answers, didn't list its pins. */
        get unlisted() {
            return session.node?.unlisted;
        },
        /** The packages the node has that didn't load, and why. */
        get unread() {
            return session.node?.unread ?? [];
        },
        create,
        setDeps,
        pack,
        unpack,
        rebase,
    };
}
export type PackagesData = ReturnType<typeof createPackagesData>;
