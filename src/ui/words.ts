// Propositions and proofs for reading: in words on one line, laid out as rules, and step by step.
import { syntax, type Decl, type PropExpr, type ProofTree } from '../unilog';
import { esc, plain } from './html';

type App = Extract<PropExpr, { k: 'app' }>;
type Lam = Extract<PropExpr, { k: 'lam' }>;

export const isFalse = (e: PropExpr): boolean => e.k === 'atom' && e.name === 'false';

/**
 * A quantifier other than "for every": a symbol handed a proposition with a gap, as in `exists \X. loves X lois`.
 * Unilog builds none in; any symbol can be one (exists, none, most…), so it is shown by its own name.
 */
const quant = (e: PropExpr): e is App & { arg: Lam } => e.k === 'app' && e.arg.k === 'lam';
const gapOf = (e: App & { arg: Lam }) => {
    const ps: string[] = [];
    let b: PropExpr = e.arg;
    while (b.k === 'lam') {
        ps.push(b.param);
        b = b.body;
    }
    return { ps, body: b };
};
const vars = (ps: string[]) => ps.map((n) => `<span class="var">${esc(n)}</span>`).join(', ');

/** A proposition in words, on one line, as HTML. */
export function words(e: PropExpr): string {
    switch (e.k) {
        case 'atom':
            return `<span class="sym">${esc(e.name)}</span>`;
        case 'var':
            return `<span class="var">${esc(e.name)}</span>`;
        case 'app': {
            if (quant(e)) {
                const { ps, body } = gapOf(e);
                return `<span class="q">${words(e.fn)}</span> ${vars(ps)}: ${words(body)}`;
            }
            const arg = e.arg.k === 'app' || e.arg.k === 'imp' ? `(${words(e.arg)})` : words(e.arg);
            const fn = e.fn.k === 'lam' || e.fn.k === 'imp' || quant(e.fn) ? `(${words(e.fn)})` : words(e.fn);
            return `${fn} ${arg}`;
        }
        case 'imp': {
            if (isFalse(e.to)) return `<span class="kw">not</span> ${wrap(e.from)}`;
            // A => B => ... => false: these can't all be true, whichever comes last.
            const all: PropExpr[] = [];
            let f: PropExpr = e;
            while (f.k === 'imp') {
                all.push(f.from);
                f = f.to;
            }
            if (isFalse(f) && all.length === 2)
                return `<span class="kw">not both</span> ${wrap(all[0]!)} <span class="kw">and</span> ${wrap(all[1]!)}`;
            if (isFalse(f)) return `<span class="kw">not all of</span>: ${all.map(wrap).join('; ')}`;
            const premises: PropExpr[] = [];
            let c: PropExpr = e;
            while (c.k === 'imp' && !isFalse(c.to)) {
                premises.push(c.from);
                c = c.to;
            }
            return `<span class="kw">if</span> ${premises.map(wrap).join(' <span class="kw">and</span> ')}, <span class="kw">then</span> ${words(c)}`;
        }
        case 'lam': {
            const names: string[] = [];
            let b: PropExpr = e;
            while (b.k === 'lam') {
                names.push(b.param);
                b = b.body;
            }
            return `<span class="kw">for every</span> ${vars(names)}: ${words(b)}`;
        }
    }
}
const wrap = (e: PropExpr) => (e.k === 'imp' || e.k === 'lam' || quant(e) ? `(${words(e)})` : words(e));

/** A proposition (as Unilog source) in words, as a sentence: its first word capitalised. */
export function reading(prop: string): string {
    try {
        return words(syntax(prop)).replace(
            /^(<span class="kw">)(\w)/,
            (_m, a: string, c: string) => a + c.toUpperCase(),
        );
    } catch {
        return esc(prop);
    }
}

/** A proposition (as Unilog source) in words, as a phrase. */
export const phrase = (prop: string): string => {
    try {
        return words(syntax(prop));
    } catch {
        return esc(prop);
    }
};

/** A proposition with nothing to lay out: a symbol, an unknown, or a predicate applied to things. */
export const simple = (e: PropExpr): boolean => e.k === 'atom' || e.k === 'var' || (e.k === 'app' && !quant(e));

const block = (head: string, body: PropExpr) =>
    `<div class="pv-for"><div class="pv-q">${head}</div><div class="pv-in">${layout(body)}</div></div>`;

/**
 * A proposition laid out: each "for every", or other quantifier, opens an indented block, and a chain
 * of implications is a rule, one line per antecedent, a bar, and the conclusion under it. Antecedents that are
 * rules themselves are laid out the same way, inside. `names` labels the top antecedents with the names the
 * proof gives them.
 */
export function layout(e: PropExpr, names: string[] = []): string {
    if (simple(e)) return `<div class="pv-line">${words(e)}</div>`;
    if (quant(e)) {
        const { ps, body } = gapOf(e);
        return block(`<span class="q">${words(e.fn)}</span> ${vars(ps)}`, body);
    }
    if (e.k === 'lam') {
        const ps: string[] = [];
        let b: PropExpr = e;
        while (b.k === 'lam') {
            ps.push(b.param);
            b = b.body;
        }
        return block(`<span class="kw">for every</span> ${vars(ps)}`, b);
    }
    const prem: PropExpr[] = [];
    let c: PropExpr = e;
    while (c.k === 'imp') {
        prem.push(c.from);
        c = c.to;
    }
    if (isFalse(c) && prem.length === 1 && simple(prem[0]!))
        return `<div class="pv-line"><span class="kw">not</span> ${words(prem[0]!)}</div>`;
    const part = (x: PropExpr) => (simple(x) ? words(x) : layout(x));
    const row = (x: PropExpr, i: number) =>
        `<span class="pv-k">${i === 0 ? 'if' : 'and'}</span><div class="pv-b">${part(x)}${names[i] ? `<code class="pv-name" title="Its name in the proof">${esc(names[i])}</code>` : ''}</div>`;
    const concl = isFalse(c)
        ? `<span class="pv-k">then</span><div class="pv-b"><span class="pv-false">⊥ false</span> <span class="pv-note">${prem.length === 1 ? 'so it is not true' : `so ${prem.length === 2 ? 'not both' : 'not all of them'} can be true`}</span></div>`
        : `<span class="pv-k">then</span><div class="pv-b">${part(c)}</div>`;
    return `<div class="pv-rule">${prem.map(row).join('')}<div class="pv-bar"></div>${concl}</div>`;
}

/**
 * A proof, step by step, forwards: each step that applies a rule shows the rule as applied here (its "for every"s
 * filled in, as Unilog matched them), then what it is applied to, each its own step, indented, then "so" and
 * what follows. A step that is a theorem or an assumption on its own is one line. Assumptions open a scope,
 * marked down its side, which ends by proving the implication they make. `lookup` finds the theorems it uses.
 */
export function steps(n: ProofTree, lookup: (key: string) => Decl | undefined, root = true): string {
    const line = (prop: string, by: string, cls = '') =>
        `<div class="st-line${cls}"><span class="st-prop">${prop}</span>${by ? `<span class="st-by">${by}</span>` : ''}</div>`;
    const so = (prop: string, by = '') => line(`<span class="kw st-so">so</span> ${prop}`, by, ' st-concl');
    if (n.k === 'lam') {
        const lams: Extract<ProofTree, { k: 'lam' }>[] = [];
        let b: ProofTree = n;
        while (b.k === 'lam') {
            lams.push(b);
            b = b.body;
        }
        const assumed = (l: ProofTree) => {
            try {
                let e = syntax(l.prop);
                while (e.k === 'lam') e = e.body;
                return e.k === 'imp' ? words(e.from) : esc(l.prop);
            } catch {
                return esc(l.prop);
            }
        };
        const scope = `<div class="st-scope">${lams.map((l) => line(`<span class="kw">assume</span> ${assumed(l)}`, `as <code>${esc(l.param)}</code>`, ' st-assume')).join('')}${steps(b, lookup, false)}</div>`;
        return root
            ? scope
            : `<div class="st-node">${scope}${so(phrase(n.prop), `discharging ${lams.map((l) => `<code>${esc(l.param)}</code>`).join(', ')}`)}</div>`;
    }
    let h: ProofTree = n;
    const args: ProofTree[] = [];
    while (h.k === 'app') {
        args.unshift(h.arg);
        h = h.fn;
    }
    let by = 'a step';
    if (h.k === 'use') {
        const d = lookup(h.key);
        const general = d ? plain(reading(d.view || d.prop)) : h.key;
        by = `by ${d?.kind === 'axiom' ? '<span class="st-kind">axiom</span> ' : ''}<button type="button" class="st-ref" data-key="${esc(h.key)}" title="${esc(h.key)}: ${esc(general)}">${esc(h.key.slice(h.key.lastIndexOf('.') + 1))}</button>`;
    } else if (h.k === 'var') by = `by assumption <code>${esc(h.name)}</code>`;
    if (!args.length) return `<div class="st-node">${line(phrase(n.prop), by)}</div>`;
    // The rule as "if …, then …", even when it ends in false, so that it lines up with the steps under it.
    const head = h;
    const rule = (() => {
        try {
            const e = syntax(head.prop);
            if (e.k !== 'imp') return phrase(head.prop);
            const prem: PropExpr[] = [];
            let c: PropExpr = e;
            while (c.k === 'imp' && prem.length < args.length) {
                prem.push(c.from);
                c = c.to;
            }
            return `<span class="kw">if</span> ${prem.map(wrap).join(' <span class="kw">and</span> ')}, <span class="kw">then</span> ${isFalse(c) ? '<span class="pv-false">⊥ false</span>' : words(c)}`;
        } catch {
            return phrase(head.prop);
        }
    })();
    return `<div class="st-node">${line(rule, by, ' st-rule')}<div class="st-args">${args.map((a) => steps(a, lookup, false)).join('')}</div>${so(n.prop === 'false' ? '<span class="pv-false">⊥ false</span>' : phrase(n.prop))}</div>`;
}

/** The symbols (atoms) a proposition uses. */
export function atomsOf(e: PropExpr, out = new Set<string>()): Set<string> {
    if (e.k === 'atom') out.add(e.name);
    if (e.k === 'app') {
        atomsOf(e.fn, out);
        atomsOf(e.arg, out);
    }
    if (e.k === 'imp') {
        atomsOf(e.from, out);
        atomsOf(e.to, out);
    }
    if (e.k === 'lam') atomsOf(e.body, out);
    return out;
}

/** What a theorem says, laid out (a heading alone, when there is nothing to lay out). */
export function statement(d: Decl): string {
    let e: PropExpr;
    const prop = d.view || d.prop;
    try {
        e = syntax(prop);
    } catch {
        return `<h2>${esc(prop)}</h2>`;
    }
    const sentence = reading(prop);
    if (simple(e) || (e.k === 'imp' && isFalse(e.to) && simple(e.from))) return `<h2>${sentence}</h2>`;
    // The proof's own names for the antecedents, when it starts by assuming them.
    const names: string[] = [];
    for (let p = d.proof; p?.k === 'lam'; p = p.body) names.push(p.param);
    return `<h2 class="vh">${esc(plain(sentence))}</h2><div class="pretty">${layout(e, e.k === 'imp' ? names : [])}</div>`;
}
