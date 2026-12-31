// Packages arranged for a person to tell apart. A package has no name, so those that hold the same modules are put
// together, and each says what the others in its group don't have. Holding the same modules doesn't prove that one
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

/** One way a package differs from the others in its group. */
export type Difference =
    /** A theorem it has, and others don't. */
    | { k: 'has'; name: string }
    /** A theorem it doesn't have, and most others do. */
    | { k: 'lacks'; name: string }
    /** A theorem others have under the same name, with another proposition: this is its own. */
    | { k: 'says'; name: string; prop: string }
    /** A package it depends on, and others don't. */
    | { k: 'uses'; cid: string }
    /** A package it doesn't depend on, and most others do. */
    | { k: 'spares'; cid: string };

export interface GroupedPackage extends PackageFacts {
    /** The end of its CID. */
    short: string;
    usedBy: {
        /** Open drafts that depend on it, themselves or through another package. */
        drafts: string[];
        /** Packages that depend on it themselves. */
        packages: string[];
    };
    differs: Difference[];
    /** Others in its group that it can't be told from by theorems and dependencies: only their files differ. */
    sameAs: string[];
}

export interface PackageGroup {
    /** The modules every package in it holds, sorted: they are what makes it a group. */
    modules: string[];
    title: string;
    packages: GroupedPackage[];
}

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
 * groups by their modules' names; in a group, those with the fewest theorems first, then by CID.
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
            members.sort((a, b) => (a.theorems?.length ?? 0) - (b.theorems?.length ?? 0) || byText(a.cid, b.cid));
            const modules = [...members[0]!.modules].sort(byText);
            const differs = differences(members);
            const told = members.map((p, i) => p.theorems && JSON.stringify(differs[i]));
            return {
                modules,
                title: titleOfModules(modules),
                packages: members.map((p, i) => ({
                    ...p,
                    short: shortCid(p.cid),
                    usedBy: { drafts: users.drafts.get(p.cid) ?? [], packages: users.packages.get(p.cid) ?? [] },
                    differs: differs[i]!,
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

/**
 * What sets each package apart. What at most half of them have is said of those that have it; what more than half
 * have, of those that don't. So any two that differ say different things, and none lists what most of them share.
 */
function differences(members: PackageFacts[]): Difference[][] {
    const read = members.filter((p) => p.theorems);
    const key = (t: { module: string; name: string }) => `${t.module}.${t.name}`;
    const props = new Map(read.map((p) => [p, new Map(p.theorems!.map((t) => [key(t), t.prop]))]));
    // A name says its module only if two modules in the group have a theorem of that name.
    const names = new Map(read.flatMap((p) => p.theorems!.map((t) => [key(t), t.name])));
    const times = new Map<string, number>();
    for (const n of names.values()) times.set(n, (times.get(n) ?? 0) + 1);
    const label = (k: string) => (times.get(names.get(k)!)! > 1 ? k : names.get(k)!);
    const all = [...names.keys()].sort(byText);
    const cids = [...new Set(members.flatMap((p) => p.deps))].sort(byText);

    return members.map((p) => {
        const out: Difference[] = [];
        const mine = props.get(p);
        for (const k of mine ? all : []) {
            const holders = read.filter((q) => props.get(q)!.has(k));
            const few = holders.length * 2 <= read.length;
            if (!mine!.has(k)) {
                if (!few) out.push({ k: 'lacks', name: label(k) });
                continue;
            }
            const prop = mine!.get(k)!;
            const alike = holders.filter((q) => props.get(q)!.get(k) === prop);
            if (few) out.push({ k: 'has', name: label(k) });
            if (alike.length * 2 <= holders.length) out.push({ k: 'says', name: label(k), prop });
        }
        for (const cid of cids) {
            const few = members.filter((q) => q.deps.includes(cid)).length * 2 <= members.length;
            if (p.deps.includes(cid) ? few : !few) out.push({ k: few ? 'uses' : 'spares', cid });
        }
        return out;
    });
}

/** A difference in words: "+ permitted_is_not_wrong". */
export function differenceText(d: Difference): string {
    if (d.k === 'has') return `+ ${d.name}`;
    if (d.k === 'lacks') return `− ${d.name}`;
    if (d.k === 'says') return `its own ${d.name}: ${d.prop}`;
    return `${d.k === 'uses' ? 'depends on' : "doesn't depend on"} ${shortCid(d.cid)}`;
}
