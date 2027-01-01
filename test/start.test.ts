// The first screen, from plain data: what there is to go on with, and how the node is.
import { describe, expect, it } from 'vitest';
import { startScreen, type Start } from '../src/shell/start';
import { plain } from '../src/ui/html';

const screen = (s: Partial<Start>) => startScreen({ node: 'ok', ...s });

describe('the first screen', () => {
    it('with nothing at all: New draft, a folder to open, and that the node is empty', () => {
        const html = screen({});
        expect(html).toContain('class="primary" data-act="new-pkg"');
        expect(html).toContain('data-act="pick-open"');
        expect(plain(html)).toContain('No packages are pinned in your IPFS node yet.');
        expect(html).not.toContain('<h2>');
    });

    it('says how the node is, and never that it is empty when it was not asked or did not say', () => {
        expect(plain(screen({ node: 'asking' }))).toContain('Looking in your IPFS node…');
        expect(plain(screen({ node: 'silent', api: 'http://127.0.0.1:5001' }))).toContain(
            'No IPFS node answers at http://127.0.0.1:5001.',
        );
        expect(plain(screen({ node: 'unlisted' }))).toContain("doesn't let Revival list its pins");
        for (const node of ['asking', 'silent', 'unlisted'] as const)
            expect(plain(screen({ node }))).not.toContain('No packages are pinned');
    });

    it('says why the drafts folder did not load', () => {
        expect(plain(screen({ draftsError: 'it <was> moved' }))).toContain('Drafts folder: it <was> moved');
    });
});
