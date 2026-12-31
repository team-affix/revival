// Modules, for the Modules page: every module on this computer, and what each imports. No drawing.
import type { Files } from '../model/packages';
import { importsOf, moduleOfPath } from '../model/source';
import type { PackagesData } from '../packages/data';
import { pkgOf, type Session } from '../session/session';

export const modId = (pkg: string, m: string) => `${pkg}::${m}`;
export interface ModuleInfo {
    id: string;
    pkg: string;
    module: string;
    file: string;
    /** The modules it imports, as Unilog finds them from its package: ids, or the name when none is found. */
    imports: string[];
}

export function createModulesData(session: Session, { pkgLayout }: PackagesData) {
    const { browseLoad, filesOf, holderOf, treeOf } = session;

    const filesNow = (pkg: string): Files => (pkg === session.mine ? session.files : filesOf(pkg));
    /** Every module on this computer: those in the open sets' trees, then those of pinned packages outside them. */
    function allModules(): Map<string, ModuleInfo> {
        const { tree, pins } = pkgLayout();
        const out = new Map<string, ModuleInfo>();
        const named = new Map<string, string[]>(); // package -> its modules
        for (const pkg of [...tree, ...pins]) named.set(pkg, Object.keys(filesNow(pkg)).map(moduleOfPath));
        // Unilog looks for an imported module in the package's own tree: the package, then what it depends on.
        const find = (pkg: string, name: string) => {
            const p = treeOf(pkg).find((q) => named.get(q)?.includes(name));
            return p == null ? name : modId(p, name);
        };
        for (const pkg of [...tree, ...pins])
            for (const [file, text] of Object.entries(filesNow(pkg))) {
                const module = moduleOfPath(file);
                const id = modId(pkg, module);
                out.set(id, { id, pkg, module, file, imports: importsOf(text).map((m) => find(pkg, m)) });
            }
        return out;
    }
    const theoremsOf = (pkg: string, module: string) =>
        (holderOf(pkg) || browseLoad(pkg)).decls.filter((d) => pkgOf(d) === pkg && d.module === module);
    const modRelated = (mods: Map<string, ModuleInfo>, id: string) =>
        new Set([
            ...(mods.get(id)?.imports ?? []),
            ...[...mods.values()].filter((m) => m.imports.includes(id)).map((m) => m.id),
        ]);

    return { allModules, theoremsOf, modRelated };
}
