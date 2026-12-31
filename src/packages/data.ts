// Packages, for the Packages page and for whatever looks at one: what a package lacks and getting it, how packages
// depend on each other, and what the host does with them (drafts, dependencies, packing, rebasing). No drawing.
import type { Host, Package, RebaseEvent } from '../model/packages';
import { problemText } from '../model/problems';
import { pkgOf, type Session } from '../session/session';
import type { Nav } from '../shell/page';
import type { UiState } from '../shell/state';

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

    /** Looking at a package gets what it lacks, once: through the IPFS node, as `dpm install` would. */
    async function getMissing(n: string) {
        if (isLocal(n) || getting.has(n) || notFound.has(n) || !lacking(n).length) return;
        getting.add(n);
        try {
            const got = await host.get(n);
            addPackages(got.packages);
            session.browse.clear();
            if (got.missing.length)
                notFound.set(
                    n,
                    session.node?.error ? 'no IPFS node answers' : 'nobody your IPFS node can reach has it',
                );
        } catch (e) {
            notFound.set(n, (e as Error).message);
        }
        getting.delete(n);
        // If its theorems are what is shown, there are new ones to frame.
        nav.redraw(state.view === 'beliefs' && state.scope.kind === 'browse' && state.scope.name === n);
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
        getting,
        notFound,
        getMissing,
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
