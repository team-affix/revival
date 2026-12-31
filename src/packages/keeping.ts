// TEMPORARY until packages-backend's data.ts lands: the same names, answered from what is here already.
import type { Session } from '../session/session';
import { clean, pkgOf } from '../session/session';
import type { PackagesData } from './data';

export type ReadState =
    | { k: 'ok' }
    | { k: 'getting' | 'lost' | 'cancelled' | 'nonode'; needs: string[]; partly: boolean }
    | { k: 'bad'; message: string; partly: boolean };
export interface Keeping {
    keptOf(cid: string): boolean | undefined;
    keep(cid: string): Promise<void>;
    stopKeeping(cid: string): Promise<void>;
    keeping: Set<string>;
    cancel(cid: string): void;
    readState(cid: string): ReadState;
    unlisted: string | undefined;
}
export function withKeeping(data: PackagesData, session: Session): PackagesData & Keeping {
    if ('keptOf' in data) return data as PackagesData & Keeping;
    return Object.assign({}, data, {
        keptOf: (cid: string) =>
            !session.node || session.node.error || session.node.unlisted
                ? undefined
                : (session.node.packages.find((p) => p.cid === cid)?.kept ?? false),
        keep: () => Promise.reject(new Error('Not here yet.')),
        stopKeeping: () => Promise.reject(new Error('Not here yet.')),
        keeping: new Set<string>(),
        cancel: () => undefined,
        readState(n: string): ReadState {
            const L = session.browseLoad(n);
            const read = new Set(L.decls.filter((d) => pkgOf(d) === n).map((d) => d.module));
            const not = session.modulesOf(n).filter((m) => !read.has(m));
            if (!L.problems.length || !not.length) return { k: 'ok' };
            const partly = read.size > 0;
            const needs = data.lacking(n);
            if (!needs.length) return { k: 'bad', message: clean(L.problems[0]!.message), partly };
            const k = data.getting.has(n) ? 'getting' : session.node?.error ? 'nonode' : 'lost';
            return { k, needs, partly };
        },
        get unlisted() {
            return session.node?.unlisted;
        },
    });
}
