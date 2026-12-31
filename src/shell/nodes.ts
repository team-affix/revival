// What the graphs draw, one kind of node per page.
import type { Theorem } from '../model/source';
import type { GraphNode } from '../ui/graph';

export interface TheoremNode extends GraphNode {
    t: 'theorem';
    d: Theorem;
    /** The package that holds it: an open folder's name, or a CID. */
    pkg: string;
    key: string;
}
/** A module with no theorems yet: a placeholder in its circle. */
export interface EmptyNode extends GraphNode {
    t: 'empty';
    /** The open folder it is in. */
    ws: string;
    module: string;
}
export type TNode = TheoremNode | EmptyNode;
export interface PkgNode extends GraphNode {
    t: 'pkg';
    count: number;
    title: string;
    sub: string;
    status: string;
}

/** A module in the modules graph: its id is `<package>::<module>`, since two packages could hold the same name. */
export interface ModNode extends GraphNode {
    t: 'mod';
    pkg: string;
    module: string;
    /** How many theorems it holds: null while it can't be read. */
    count: number | null;
    status: string;
}
