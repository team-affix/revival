// What the Modules page says when it has no modules to draw: why, and what to do about it. Plain data in, HTML out.
import { esc } from '../ui/html';

export interface NothingToDraw {
    /** The IPFS node: null until it has been asked. */
    node: { api: string; error?: string } | null;
    /** How many packages Revival knows of, all with no modules. */
    packages: number;
    /** The draft being worked in, if one is open: it has no modules yet. */
    draft?: string;
}

const button = (act: string, text: string, cls = 'primary') =>
    `<button type="button" class="${cls}" data-act="${act}">${text}</button>`;

export function noModules({ node, packages, draft }: NothingToDraw): string {
    if (draft !== undefined)
        return (
            `<p><b>${esc(draft)}</b> has no modules yet. Theorems are written in modules: add its first one.</p>` +
            `<div class="btn-row">${button('new-module', '+ New module')}</div>`
        );
    const open = button('open-ws', '+ Open or create');
    if (!node) return `<p>Looking for packages in your IPFS node…</p>`;
    if (node.error)
        return (
            `<p>The modules of your drafts, and of the packages your IPFS node keeps, show here. Nothing is open, and ` +
            (node.api
                ? `no node answers at <code>${esc(node.api)}</code>.`
                : `the node can't be asked: ${esc(node.error)}`) +
            `</p><p>Start it (<code>ipfs daemon</code>), or open a draft.</p>` +
            `<div class="btn-row">${open}${button('node', 'Ask again', 'ghost')}</div>`
        );
    if (packages)
        return (
            `<p>${packages === 1 ? 'The only package here holds' : `None of the ${packages} packages here holds`}` +
            `${packages === 1 ? ' no' : ' any'} modules, and no draft is open.</p><div class="btn-row">${open}</div>`
        );
    return (
        `<p>There are no modules to show: your IPFS node keeps no packages yet, and nothing is open.</p>` +
        `<p>Open or make a draft, and its modules show here, with what each one imports.</p>` +
        `<div class="btn-row">${open}</div>`
    );
}
