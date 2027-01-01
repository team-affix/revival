// A contradiction, imported as proof by contradiction to a draft: one theorem, true by logic alone, that its axioms can't all be true.
import type { Decl, ProofTree } from '../unilog';

export interface Refutation {
    /** The axioms the contradiction rests on, in the order they are assumed: each a premise. */
    hyps: string[];
    /** `(A1) => ... => (An) => false`. */
    prop: string;
    /** `\H1 ... Hn. body`: the contradiction's proof, every inference written out down to the premises. */
    proof: string;
}

type Node =
    | { k: 'h'; key: string }
    | { k: 'var'; name: string }
    | { k: 'app'; fn: Node; arg: Node }
    | { k: 'lam'; param: string; body: Node };

/**
 * A contradiction as one theorem that rests on nothing: every axiom the contradiction rests on becomes a premise
 * (an assumption), and every inference it goes through is written out in full, down to those axioms. It proves
 * "(A1) => ... => (An) => false": constructively, that A1..An can't all be true. It is true by logic alone, so
 * adding it adopts none of the Ai, and it needs no import. With one premise, it is "not A1".
 */
export function refutation(d: Decl, byKey: ReadonlyMap<string, Decl>): Refutation {
    const hyps = new Map<string, string | null>(); // key -> the assumption's name
    const params = new Set<string>();
    const get = (key: string): Decl => {
        const x = byKey.get(key);
        if (!x) throw new Error(`${key} is not loaded`);
        return x;
    };
    const conv = (p: ProofTree): Node => {
        if (p.k === 'use') return expand(p.key);
        if (p.k === 'var') return { k: 'var', name: p.name };
        if (p.k === 'app') return { k: 'app', fn: conv(p.fn), arg: conv(p.arg) };
        params.add(p.param);
        return { k: 'lam', param: p.param, body: conv(p.body) };
    };
    const expand = (key: string): Node => {
        const x = get(key);
        if (x.kind === 'axiom' || !x.proof) {
            hyps.set(key, null);
            return { k: 'h', key };
        }
        return conv(x.proof);
    };
    const body = expand(d.key);
    for (const key of hyps.keys()) {
        const nm = get(key).name;
        let n = /^[a-z]/.test(nm) ? nm.charAt(0).toUpperCase() + nm.slice(1) : `H${nm}`;
        while (params.has(n) || [...hyps.values()].includes(n)) n += "'";
        hyps.set(key, n);
    }
    const pr = (n: Node): string => {
        if (n.k === 'h') return hyps.get(n.key) ?? n.key;
        if (n.k === 'var') return n.name;
        if (n.k === 'lam') {
            const ps: string[] = [];
            let b: Node = n;
            while (b.k === 'lam') {
                ps.push(b.param);
                b = b.body;
            }
            return `\\${ps.join(' ')}. ${pr(b)}`;
        }
        const fn = n.fn.k === 'lam' ? `(${pr(n.fn)})` : pr(n.fn);
        const arg = n.arg.k === 'app' || n.arg.k === 'lam' ? `(${pr(n.arg)})` : pr(n.arg);
        return `${fn} ${arg}`;
    };
    const keys = [...hyps.keys()];
    const premise = (k: string) => {
        const p = get(k).prop;
        return /=>|\\/.test(p) ? `(${p})` : p;
    };
    return {
        hyps: keys,
        prop: [...keys.map(premise), 'false'].join(' => '),
        proof: (keys.length ? `\\${keys.map((k) => hyps.get(k)).join(' ')}. ` : '') + pr(body),
    };
}
