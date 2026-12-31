// What the Modules page says when it has no modules to draw: why, and what to do about it. Plain data in, HTML out.
import { esc } from '../ui/html';

export interface NothingToDraw {
    /** The IPFS node: null until it has been asked. */
    node: { api: string; error?: string; /** It answers, but won't say what it keeps. */ unlisted?: boolean } | null;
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
    if (!node) return `<p>Looking in your IPFS node…</p>`;
    if (node.unlisted)
        return (
            `<p>Your IPFS node answers, but doesn't let Revival list what it keeps. The modules of a draft show here too: open or make one.</p>` +
            `<div class="btn-row">${open}${button('node', 'Try again', 'ghost')}</div>`
        );
    if (node.error)
        return (
            (node.api
                ? `<p>No IPFS node answers at <code>${esc(node.api)}</code>. <span title="ipfs daemon">Start it</span>, and the modules of the packages it keeps show here.</p>`
                : `<p>Your IPFS node can't be asked: ${esc(node.error)}</p>`) +
            `<p>The modules of a draft show here too: open or make one.</p>` +
            `<div class="btn-row">${open}${button('node', 'Try again', 'ghost')}</div>`
        );
    if (packages)
        return (
            `<p>${packages === 1 ? 'The only package here holds' : `None of the ${packages} packages here holds`}` +
            `${packages === 1 ? ' no' : ' any'} modules, and no draft is open.</p><div class="btn-row">${open}</div>`
        );
    return (
        `<p>Your IPFS node keeps no packages yet, and no draft is open.</p>` +
        `<p>Open or make a draft: its modules show here, with what each one imports.</p>` +
        `<div class="btn-row">${open}</div>`
    );
}
