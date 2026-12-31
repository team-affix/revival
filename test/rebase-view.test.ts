import { describe, expect, it } from 'vitest';
import type { RebaseEvent } from '../src/model/packages';
import { groupPackages, type PackageFacts } from '../src/packages/groups';
import { rebaseAfter, rebaseForm, rebaseLine, rebaseView, startRebase } from '../src/packages/rebase-view';
import { plain } from '../src/ui/html';

const title = (cid: string) => `<${cid}>`;
const run = (...events: RebaseEvent[]) => events.reduce(rebaseAfter, startRebase('root', 'old', 'new'));
const text = (html: string) => plain(html.replaceAll('<li', ' <li')).replace(/\s+/g, ' ');
const PLAN: RebaseEvent = { k: 'plan', order: ['mid', 'root'] };

describe('a rebase as it goes', () => {
    it('says how far it is', () => {
        expect(text(rebaseView(run(), title))).toContain('Getting what it needs…');
        const at = run(
            PLAN,
            { k: 'check', cid: 'mid' },
            { k: 'made', cid: 'mid', made: 'mid2' },
            { k: 'check', cid: 'root' },
        );
        const said = text(rebaseView(at, title));
        expect(said).toContain('Rebasing: 1 of 2 made…');
        expect(said).toContain('<mid> …mid checks: now …mid2');
        expect(said).toContain('<root> …root checking with Unilog…');
        expect(text(rebaseLine(at, title))).toBe('Rebasing <root>: 1 of 2');
    });

    it('ends with the new package, and says the old one is unchanged', () => {
        const html = rebaseView(
            run(
                PLAN,
                { k: 'made', cid: 'mid', made: 'mid2' },
                { k: 'made', cid: 'root', made: 'root2' },
                { k: 'done', root: 'root2', made: {} },
            ),
            title,
        );
        expect(text(html)).toContain('Done: 2 packages rebuilt. The new package is <root2> …root2.');
        expect(text(html)).toContain('is unchanged');
        expect(html).toContain('data-act="pkg-of" data-pkg="root2"');
    });

    it('stops at the first that fails, says why, and what is left behind', () => {
        const at = run(
            PLAN,
            { k: 'made', cid: 'mid', made: 'mid2' },
            { k: 'failed', cid: 'root', message: 'x is <not> declared' },
        );
        const html = rebaseView(at, title);
        expect(text(html)).toContain(
            "The rebase stopped at <root> …root, which doesn't check. The 1 package made before it checked, and is kept in your node.",
        );
        expect(text(html)).toContain("doesn't check: x is <not> declared");
        expect(html).toContain('data-act="rebase" data-pkg="root"');
        expect(html).not.toContain('<not>');
        expect(text(rebaseView(run(PLAN, { k: 'failed', cid: 'mid', message: '' }), title))).toContain(
            'Nothing was made.',
        );
        expect(rebaseLine(at, title)).toContain('bad');
    });

    it('leaves nothing looking busy when it breaks off', () => {
        const html = rebaseView(
            run(PLAN, { k: 'check', cid: 'mid' }, { k: 'error', message: 'The node stopped.' }),
            title,
        );
        expect(text(html)).toContain('The rebase stopped: The node stopped. Nothing was made.');
        expect(text(html)).not.toContain('checking');
    });
});

describe('the rebase form', () => {
    const pkg = (cid: string, module: string, deps: string[] = []): PackageFacts => ({
        cid,
        modules: [module],
        theorems: [],
        deps,
    });
    const groups = groupPackages([
        pkg('root', 'Kant', ['old']),
        pkg('old', 'Core'),
        pkg('new', 'Core'),
        pkg('logic', 'Logic'),
    ]);
    it('offers those holding the same modules first, and never the package itself', () => {
        const to = rebaseForm({ root: 'root', tree: ['old'], groups }, title).split('id="r-to-list"')[1]!;
        const cids = [...to.matchAll(/value="(\w+)"/g)].map((m) => m[1]);
        expect(cids).toEqual(['new', 'logic']);
        expect(to.indexOf('Holding the same modules')).toBeLessThan(to.indexOf('Every other package'));
    });
    it('chooses what to swap out only when there is one choice', () => {
        expect(rebaseForm({ root: 'root', tree: ['old'], groups }, title)).toMatch(/value="old" checked/);
        const two = rebaseForm({ root: 'root', tree: ['old', 'logic'], groups }, title);
        expect(two).not.toContain('checked');
        expect(text(two)).toContain('First choose what to swap out.');
    });
    it('says there is nothing to swap in a package that depends on nothing', () => {
        const html = rebaseForm({ root: 'logic', tree: [], groups }, title);
        expect(text(html)).toContain('It depends on nothing, so there is nothing to swap.');
        expect(html).not.toContain('<form');
    });
});
