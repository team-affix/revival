// The tooltip over the graphs: what the pointer is on, in short. A click says more.
import type { TheoremsData } from '../theorems/data';
import type { Placed } from '../ui/graph';
import { $, esc } from '../ui/html';
import { reading } from '../ui/words';
import type { ModNode, PkgNode, TNode } from './nodes';
import type { App } from './page';

export type Tip = (n: ((TNode | PkgNode | ModNode) & Placed) | null, e: Event) => void;

export function createTip({ session, state }: App, { chosen, gid, writing }: TheoremsData): Tip {
    const { cidOf, holds, isLocal, titleOf } = session;

    function tip(n: ((TNode | PkgNode | ModNode) & Placed) | null, e: Event) {
        const t = $('tip');
        // What has a pop-up open says it there: no tooltip on top of it.
        const open =
            n &&
            ((n.t === 'pkg' && n.id === state.pkgSel) ||
                (n.t === 'mod' && n.id === state.modGraphSel) ||
                (n.t === 'theorem' && chosen().some((k) => gid(k) === n.id)));
        if (!n || open) {
            t.hidden = true;
            return;
        }
        if (n.t === 'mod')
            t.innerHTML = `<b>${esc(n.module)}</b><small>${n.count === null ? "can't be read yet" : `${n.count} theorem${n.count === 1 ? '' : 's'}`} · in ${esc(titleOf(n.pkg))} · ${esc(n.status)}</small>`;
        else if (n.t === 'pkg')
            t.innerHTML = `<b>${esc(isLocal(n.id) ? n.id : cidOf(n.id))}</b><small>Holds ${esc(holds(n.id, 99) || 'no modules')} · ${n.count} theorems · ${esc(n.status)}${isLocal(n.id) ? ' · not published' : ''}</small>`;
        else if (n.t === 'empty')
            t.innerHTML = `<b>${esc(n.module)}</b><small>A module of ${esc(titleOf(n.ws))} with no theorems yet. Click to see it.</small>`;
        else {
            const d = n.d;
            const usable = session.loaded.byKey.has(n.key) && gid(n.key, session.loaded) === n.id;
            t.innerHTML =
                `<b>${reading(d.view || d.prop)}</b>${d.desc ? `<p>${esc(d.desc)}</p>` : ''}<small>${d.prop === 'false' ? 'Contradiction' : d.kind === 'axiom' ? 'Axiom' : '∴ Inference'} · ${esc(d.key)} · in ${esc(titleOf(n.pkg))}</small>` +
                (writing()
                    ? usable
                        ? `<em>Click to use it in the proof</em>`
                        : `<em>Not in ${esc(titleOf(session.mine))}'s belief set</em>`
                    : '');
        }
        t.hidden = false;
        let x: number, y: number;
        if (e instanceof MouseEvent) {
            x = e.clientX;
            y = e.clientY;
        } else {
            const r = (e.target as Element).getBoundingClientRect();
            x = r.right;
            y = r.bottom;
        }
        const w = t.offsetWidth,
            h = t.offsetHeight;
        t.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - w - 8))}px`;
        t.style.top = `${y + 16 + h > innerHeight ? y - h - 12 : y + 16}px`;
    }
    return tip;
}
