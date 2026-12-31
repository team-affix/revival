// The first screen, from plain data: what it lists, and what it says when there is nothing to list.
import { describe, expect, it } from 'vitest';
import { startScreen, type Start, type StartDraft, type StartPackage } from '../src/shell/start';
import { plain } from '../src/ui/html';

const draft = (name: string, more: Partial<StartDraft> = {}): StartDraft => ({
    name,
    path: `/drafts/${name}`,
    modules: ['Beliefs'],
    ...more,
});
const pkg = (cid: string, deps: string[] = []): StartPackage => ({ cid, deps, modules: ['Ethics.Kant'] });
const screen = (s: Partial<Start>) => startScreen({ drafts: [], packages: [], node: 'ok', ...s });
const count = (html: string, what: string) => html.split(what).length - 1;

describe('the first screen', () => {
    it('with nothing at all: New draft, the samples, and that the node is empty', () => {
        const html = screen({});
        expect(html).toContain('class="primary" data-act="new-pkg"');
        expect(html).toContain('data-act="open-samples"');
        expect(plain(html)).toContain('Your IPFS node keeps no packages yet.');
        expect(html).not.toContain('<h2>');
    });

    it('says how the node is, and never that it is empty when it was not asked or did not say', () => {
        expect(plain(screen({ node: 'asking' }))).toContain('Looking in your IPFS node…');
        expect(plain(screen({ node: 'silent', api: 'http://127.0.0.1:5001' }))).toContain(
            'No IPFS node answers at http://127.0.0.1:5001.',
        );
        expect(plain(screen({ node: 'unlisted' }))).toContain("doesn't let Revival list what it keeps");
        for (const node of ['asking', 'silent', 'unlisted'] as const)
            expect(plain(screen({ node }))).not.toContain('keeps no packages');
    });

    it('has one filled button at most, and none beside drafts to open', () => {
        expect(count(screen({ packages: [pkg('bafyone')] }), 'class="primary"')).toBe(1);
        const html = screen({ drafts: [draft('mine')] });
        expect(html).not.toContain('class="primary"');
        expect(html).toContain('data-act="open-draft" data-path="/drafts/mine"');
    });

    it('lists six of many, with the way to the rest', () => {
        const drafts = Array.from({ length: 14 }, (_, i) => draft(`d${i}`));
        const packages = Array.from({ length: 40 }, (_, i) => pkg(`bafy${i}`));
        const html = screen({ drafts, packages });
        expect(count(html.split('<details>')[0]!, 'data-act="open-draft"')).toBe(6);
        expect(count(html, 'data-act="open-draft"')).toBe(14);
        expect(html).toContain('<summary>8 more</summary>');
        expect(count(html, 'data-act="show-pkg"')).toBe(6);
        expect(html).toContain('data-act="all-packages">All 40 packages<');
        // Seven are all listed: a line for one more would take the same room.
        expect(screen({ drafts: drafts.slice(0, 7) })).not.toContain('<details>');
    });

    it('lists packages that others depend on last', () => {
        const html = screen({ packages: [pkg('bafybase'), pkg('bafytop', ['bafybase'])] });
        expect(html.indexOf('bafytop')).toBeLessThan(html.indexOf('bafybase'));
    });

    it('keeps a broken draft in the list, and says why; and why the drafts folder could not be read', () => {
        const html = screen({
            drafts: [draft('ok'), draft('old', { modules: [], error: '/drafts/old/dpm.json <isn\'t> "valid"' })],
        });
        expect(html).toContain('data-path="/drafts/old"');
        expect(html).toContain('Can&#39;t be read: dpm.json &lt;isn&#39;t&gt; &quot;valid&quot;');
        expect(screen({ draftsError: 'it was moved' })).toContain("Your drafts folder can't be read: it was moved");
    });
});
