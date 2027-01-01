// Packages arranged for a person to tell apart. A package has no name, so those that hold the same modules are put
// together, and each says how it differs from the first in its group. Holding the same modules doesn't prove that one
// was made from another, so nothing here calls a package a version of another. No page code.
import { shortCid } from '../model/packages';

/** What is known of a package, as the page has it. */
export interface PackageFacts {
    cid: string;
    /** The names of the modules it holds itself. */
    modules: string[];
    /** Its own theorems. Left out while they can't be read: what it depends on is missing, or it doesn't check. */
    theorems?: { module: string; name: string; prop: string }[];
    /** What its dpm.json says it depends on. */
    deps: string[];
    /** Whether the IPFS node keeps it. Left out while no node says. */
    kept?: boolean;
    /** What the user calls it, on this computer only. */
    nickname?: string;
}

/** An open draft, for saying which packages it uses. */
export interface DraftFacts {
    name: string;
    deps: string[];
}

/** How a package, or a module in it, differs from another that holds the same. A theorem goes by its name. */
export interface Difference {
    /** The package, or the draft, it is compared to. */
    from: string;
    /** Theorems it has and the other doesn't, and the other way round. */
    adds: string[];
    lacks: string[];
    /** Theorems both have by name, with another proposition here. */
    restates: { name: string; prop: string }[];
    /** Packages it depends on and the other doesn't, and the other way round. */
    uses: string[];
    spares: string[];
}

export interface GroupedPackage extends PackageFacts {
    /** The end of its CID. */
    short: string;
    usedBy: {
        /** Open drafts that depend on it, themselves or through another package. */
        drafts: string[];
        /** Packages that depend on it themselves. */
        packages: string[];
    };
    /** How it differs from the first package in its group: nothing for the first itself. */
    differs?: Difference;
    /** Others in its group that it can't be told from by theorems and dependencies: only their files differ. */
    sameAs: string[];
}

export interface PackageGroup {
    /** The modules every package in it holds, sorted: they are what makes it a group. */
    modules: string[];
    title: string;
    packages: GroupedPackage[];
}

const size = (p: PackageFacts) => p.theorems?.length ?? 1e9;
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Modules as a title: every one of the first few, then how many more there are. */
export const titleOfModules = (modules: string[], most = 3): string =>
    !modules.length
        ? 'No modules'
        : modules.length > most
          ? `${modules.slice(0, most - 1).join(', ')} + ${modules.length - most + 1} more`
          : modules.join(', ');

/**
 * Groups packages by the modules they hold. The order comes from the packages alone, not from when each was found:
 * groups by their modules' names; in a group, those with the fewest theorems first, then by CID, and those that
 * can't be read last.
 */
export function groupPackages(packages: PackageFacts[], drafts: DraftFacts[] = []): PackageGroup[] {
    const byCid = new Map(packages.map((p) => [p.cid, p]));
    const groups = new Map<string, PackageFacts[]>();
    for (const p of byCid.values()) {
        const key = [...p.modules].sort(byText).join('\n');
        groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    const users = usersOf([...byCid.values()], drafts);
    return [...groups]
        .sort(([a], [b]) => byText(a, b))
        .map(([, members]) => {
            members.sort((a, b) => size(a) - size(b) || byText(a.cid, b.cid));
            const modules = [...members[0]!.modules].sort(byText);
            const differs = members.map((p) => difference(members, p));
            const told = members.map((p, i) => p.theorems && JSON.stringify(differs[i]));
            return {
                modules,
                title: titleOfModules(modules),
                packages: members.map((p, i) => ({
                    ...p,
                    short: shortCid(p.cid),
                    usedBy: { drafts: users.drafts.get(p.cid) ?? [], packages: users.packages.get(p.cid) ?? [] },
                    ...(i ? { differs: differs[i]! } : {}),
                    sameAs: told[i] ? members.filter((_, j) => j !== i && told[j] === told[i]).map((q) => q.cid) : [],
                })),
            };
        });
}

function usersOf(packages: PackageFacts[], drafts: DraftFacts[]) {
    const deps = new Map(packages.map((p) => [p.cid, p.deps]));
    const add = (to: Map<string, string[]>, cid: string, user: string) => {
        const has = to.get(cid) ?? to.set(cid, []).get(cid)!;
        if (!has.includes(user)) has.push(user);
    };
    const byPackage = new Map<string, string[]>();
    for (const p of packages) for (const d of p.deps) add(byPackage, d, p.cid);
    const byDraft = new Map<string, string[]>();
    for (const f of drafts) {
        const seen = new Set<string>();
        const visit = (cid: string) => {
            if (seen.has(cid)) return;
            seen.add(cid);
            add(byDraft, cid, f.name);
            deps.get(cid)?.forEach(visit);
        };
        f.deps.forEach(visit);
    }
    for (const list of [...byPackage.values(), ...byDraft.values()]) list.sort(byText);
    return { drafts: byDraft, packages: byPackage };
}

/** What can be compared: a package, or one module in a package. */
type Compared = Pick<PackageFacts, 'cid' | 'theorems' | 'deps'>;

/** How `p` differs from the first of `members`, all those it is compared with. */
function difference(members: Compared[], p: Compared): Difference {
    const first = members[0]!;
    // A name says its module only if two modules in the group have a theorem of that name.
    const homes = new Map<string, Set<string>>();
    for (const t of members.flatMap((m) => m.theorems ?? []))
        (homes.get(t.name) ?? homes.set(t.name, new Set()).get(t.name)!).add(t.module);
    // Nothing is said of theorems when either package's can't be read.
    const read = p.theorems && first.theorems;
    const props = (m: Compared) =>
        new Map(
            (read ? (m.theorems ?? []) : []).map((t) => [
                homes.get(t.name)!.size > 1 ? `${t.module}.${t.name}` : t.name,
                t.prop,
            ]),
        );
    const [was, now] = [props(first), props(p)];
    const names = [...new Set([...was.keys(), ...now.keys()])].sort(byText);
    return {
        from: first.cid,
        adds: names.filter((n) => !was.has(n)),
        lacks: names.filter((n) => !now.has(n)),
        restates: names
            .filter((n) => was.has(n) && now.has(n) && was.get(n) !== now.get(n))
            .map((name) => ({ name, prop: now.get(name)! })),
        uses: p.deps.filter((d) => !first.deps.includes(d)).sort(byText),
        spares: first.deps.filter((d) => !p.deps.includes(d)).sort(byText),
    };
}

// ---------- By module, across packages ----------

/** A module name, and every package or open draft that holds a module of that name. */
export interface ModuleGroup {
    name: string;
    /** CIDs, and names of drafts: those in `first` in its order, then the rest by CID. */
    holders: string[];
}

/**
 * Every module name there is, with what holds one. Only names are needed for it, so it is ready before any theorem is
 * read. `first` is what comes first: the current draft, the other open ones, then what they use. The current draft's
 * modules come before the other drafts', and those before the rest; names are in order otherwise.
 */
export function groupModules(
    boxes: { id: string; modules: string[]; draft?: boolean }[],
    first: string[] = [],
): ModuleGroup[] {
    const byName = new Map<string, Set<string>>();
    for (const b of boxes) for (const m of b.modules) (byName.get(m) ?? byName.set(m, new Set()).get(m)!).add(b.id);
    const drafts = new Set(boxes.filter((b) => b.draft).map((b) => b.id));
    const current = first.find((id) => drafts.has(id));
    const rank = (ids: string[]) =>
        current !== undefined && ids.includes(current) ? 0 : ids.some((id) => drafts.has(id)) ? 1 : 2;
    const at = new Map(first.map((id, i) => [id, i]));
    const place = (id: string) => at.get(id) ?? 1e9;
    return [...byName]
        .map(([name, ids]) => ({
            name,
            holders: [...ids].sort((a, b) => place(a) - place(b) || byText(a, b)),
        }))
        .sort((a, b) => rank(a.holders) - rank(b.holders) || byText(a.name, b.name));
}

/** A module as one package or draft holds it. */
export interface HolderFacts {
    /** The package's CID, or the draft's name. */
    id: string;
    /** The module's own theorems. Left out while they can't be read. */
    theorems?: { name: string; prop: string }[];
    /** The packages it imports from: the same theorem can mean something else when these differ. */
    from?: string[];
}
export interface ComparedHolder extends HolderFacts {
    /** How it differs from the first: nothing for the first itself. Says nothing of theorems if either can't be read. */
    differs?: Difference;
    /** Others it can't be told from by its theorems and what it imports from. Empty while it can't be read. */
    sameAs: string[];
}

/**
 * The holders of one module name, each compared with the first. That is the first one of `first` that can be read
 * (what the user's drafts use), or else the one with the fewest theorems; those that can't be read come last. Sharing
 * a name doesn't prove that one was made from another: nothing here says so.
 */
export function compareModule(name: string, holders: HolderFacts[], first: string[] = []): ComparedHolder[] {
    const place = (h: HolderFacts) => (first.includes(h.id) ? first.indexOf(h.id) : 1e9);
    const sorted = [...holders].sort(
        (a, b) =>
            +!a.theorems - +!b.theorems ||
            place(a) - place(b) ||
            (a.theorems?.length ?? 0) - (b.theorems?.length ?? 0) ||
            byText(a.id, b.id),
    );
    const all = sorted.map((h) => ({
        cid: h.id,
        theorems: h.theorems?.map((t) => ({ ...t, module: name })),
        deps: h.from ?? [],
    }));
    const differs = all.map((h) => difference(all, h));
    const told = sorted.map((h, i) => h.theorems && JSON.stringify(differs[i]));
    return sorted.map((h, i) => ({
        ...h,
        ...(i ? { differs: differs[i]! } : {}),
        sameAs: told[i] ? sorted.filter((_, j) => j !== i && told[j] === told[i]).map((o) => o.id) : [],
    }));
}
