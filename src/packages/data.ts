// Packages, for whatever looks at one: what a package lacks and getting it, how packages
// depend on each other, and what the host does with them (drafts, dependencies, packing, rebasing). No drawing.
import {
    type AbsentPackage,
    type Got,
    type Host,
    NO_NODE,
    NOT_LOCATED,
    type Package,
    type PackageState,
    type RebaseEvent,
} from '../model/packages';
import { problemText } from '../model/problems';
import { clean, pkgOf, type Session } from '../session/session';
import { reasonText } from './words';
import type { Nav } from '../shell/page';
import type { UiState } from '../shell/state';

/** Whether all of a package loaded, and if not, why: `needs` is what it depends on that isn't here. */
export type Lacking =
    | { k: 'getting'; needs: string[] }
    /** `why`, by CID: why each is unavailable. */
    | { k: 'missing'; needs: string[]; why: Record<string, string> };
export type ReadState = { k: 'ok' } | (Lacking & { partly: boolean }) | { k: 'bad'; message: string; partly: boolean };

/** How long what comes is gathered before it is shown, in milliseconds: a tree of packages comes all at once. */
const GATHER = 30;

export function createPackagesData(host: Host, session: Session, state: UiState, nav: Nav) {
    const { addPackages, browseLoad, isLocal, known, lacking, loadOf, local, onDisk, relFile, reread, takeIn, wants } =
        session;

    // ---------- Fetching ----------

    // Everything a pinned package or a draft depends on is fetched by itself, all the way down, and so is what the
    // user opens by its CID. The host is asked once for all of it, and says each as it comes. Nothing is pinned by it.
    const fetching = new Set<string>(); // the CIDs being looked for
    const lost = new Map<string, string>(); // those that couldn't be had, and why: not looked for again by itself
    const opening = new Map<string, { promise: Promise<void>; done: (e?: Error) => void }>(); // being opened by CID
    let stream: AbortController | undefined; // what the host was asked last
    const older = new Set<AbortController>(); // and before, until it looks for all that too
    let come: Package[] = []; // what came, and isn't taken in yet
    let gathering: ReturnType<typeof setTimeout> | undefined;

    /** What is needed and isn't here: by every package there is, every draft, and what is being opened. */
    function needed(): string[] {
        const all = [...session.locals.keys(), ...session.packages.map((p) => p.cid)].flatMap(wants);
        return [...new Set([...all, ...opening.keys()])].filter((c) => !known(c));
    }
    /** Looks for what is needed: what isn't being looked for yet, and wasn't already in vain, unless `again`. */
    function fetchNeeded(again = false) {
        takeCome();
        if (again) lost.clear();
        // The node answers now, though it didn't when one of these was looked for.
        if (session.node && !session.node.error) for (const [c, why] of lost) if (why === NO_NODE) lost.delete(c);
        const need = session.node?.error ? [] : needed().filter((c) => !lost.has(c));
        for (const c of fetching) if (!need.includes(c)) fetching.delete(c);
        if (!need.length) {
            endOlder();
            stream?.abort();
            stream = undefined;
            if (session.node?.error) for (const { done } of [...opening.values()]) done(new Error(NO_NODE));
            return;
        }
        if (need.every((c) => fetching.has(c))) return;
        for (const c of need) fetching.add(c);
        // One question takes the place of the one before, once the host looks for all of it: so the node is asked
        // nothing twice, and no search starts over.
        if (stream) older.add(stream);
        const mine = (stream = new AbortController());
        const over = (why: string) => {
            older.delete(mine);
            if (stream !== mine) return;
            endOlder();
            takeCome();
            stream = undefined;
            for (const c of fetching) lost.set(c, why);
            fetching.clear();
            soon();
        };
        host.get(
            need,
            (got) => {
                if (stream === mine) endOlder();
                if (!mine.signal.aborted) took(got);
            },
            mine.signal,
        ).then(
            () => over(NOT_LOCATED),
            (e: Error) => over(e.message),
        );
        soon();
    }
    function endOlder() {
        for (const s of older) s.abort();
        older.clear();
    }
    function took({ packages, missing, why }: Got) {
        come.push(...packages);
        for (const c of missing) {
            fetching.delete(c);
            if (!known(c)) lost.set(c, why?.[c] ?? NOT_LOCATED);
        }
        if (packages.length || missing.length) soon();
    }
    /** Takes in what came. What that depends on, the host is looking for already. */
    function takeCome() {
        const ps = come;
        come = [];
        addPackages(ps);
        for (const { cid } of ps) {
            fetching.delete(cid);
            lost.delete(cid);
        }
        if (stream) for (const c of ps.flatMap((p) => p.deps)) if (!known(c) && !lost.has(c)) fetching.add(c);
        for (const [c, { done }] of [...opening]) {
            if (known(c)) done();
            else if (lost.has(c)) done(new Error(lost.get(c)));
        }
    }
    /** Shows, in a moment, what came or changed. */
    function soon() {
        gathering ??= setTimeout(() => {
            gathering = undefined;
            takeCome();
            nav.redraw();
        }, GATHER);
    }
    session.needs = fetchNeeded;

    /** Looks again for a package that is unavailable. */
    function retry(cid: string) {
        lost.delete(cid);
        fetchNeeded();
        nav.redraw();
    }
    /**
     * Gets a package by its CID, with what it depends on, to look at. It isn't pinned. Done once the package is here,
     * whether or not all it depends on is. Throws if it can't be had.
     */
    async function openCid(cid: string): Promise<void> {
        const n = cid.trim();
        if (known(n)) return;
        let it = opening.get(n);
        if (!it) {
            let done: (e?: Error) => void = () => undefined;
            const promise = new Promise<void>((resolve, reject) => {
                done = (e) => {
                    opening.delete(n);
                    if (e) reject(e);
                    else resolve();
                };
            });
            opening.set(n, (it = { promise, done }));
            lost.delete(n);
            fetchNeeded();
        }
        await it.promise;
    }

    const pinning = new Map<string, AbortController>(); // packages being pinned: to cancel it
    /** Stops pinning a package, or opening one by its CID. */
    function cancel(n: string) {
        pinning.get(n)?.abort();
        const it = opening.get(n);
        if (!it) return;
        it.done(new DOMException('Cancelled', 'AbortError'));
        fetchNeeded();
    }

    // ---------- What is pinned ----------

    /** Whether a package is pinned in the IPFS node. Undefined when it didn't say. */
    function pinnedOf(cid: string): boolean | undefined {
        const { node } = session;
        if (!node || node.error || node.unlisted) return undefined;
        return [...node.packages, ...(node.unread ?? [])].find((p) => p.cid === cid)?.pinned ?? false;
    }
    /** Where a published package stands. One that wasn't looked for yet is about to be. */
    function stateOf(cid: string): PackageState {
        if (known(cid)) return { k: 'ok' };
        const reason = session.node?.error ? NO_NODE : fetching.has(cid) ? undefined : lost.get(cid);
        return reason ? { k: 'unavailable', reason } : { k: 'fetching' };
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
    /** Pins a package, with everything it depends on. Nothing is pinned if any of that can't be had. */
    async function pin(cid: string): Promise<void> {
        if (pinning.has(cid)) return;
        const stop = new AbortController();
        pinning.set(cid, stop);
        try {
            await host.pin(cid, stop.signal);
        } finally {
            pinning.delete(cid);
        }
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
        const states = needs.map((c) => [c, stateOf(c)] as const);
        if (states.some(([, s]) => s.k === 'fetching')) return { k: 'getting', needs };
        const why = states.flatMap(([c, s]) => (s.k === 'unavailable' ? [[c, s.reason]] : []));
        return { k: 'missing', needs, why: Object.fromEntries(why) as Record<string, string> };
    }
    session.whyLacking = (cids) => reasonText(lackingState('', cids));
    /** Whether all of a package loaded, and if not, why: of a draft, as Revival shows it, once it was loaded. */
    function readState(n: string): ReadState {
        if (isLocal(n) && !session.cutShort(n) && !session.problemsOf(n).length) return { k: 'ok' };
        const L = isLocal(n) ? loadOf(n) : browseLoad(n);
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
        const [problem] = session.problemsOf(r);
        if (!problem && onDisk(r).problems.length)
            throw new Error(`It can't be checked, so it can't be packed. ${session.whyLacking(lacking(r))}.`);
        if (problem) throw new Error(`It doesn't check, so it can't be packed. ${problemText(problem, relFile)}`);
        const p = await host.pack(local(r).path);
        addPackages([p]);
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
