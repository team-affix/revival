import { describe, expect, it } from 'vitest';
import { noModules } from '../src/modules/empty';
import {
    modulePopup,
    type ModuleImport,
    type ModuleReading,
    type ModuleView,
    type PackageRef,
} from '../src/modules/popup';
import { plain } from '../src/ui/html';

const pkg = (id: string): PackageRef => ({ id, title: `…${id}`, color: 'red' });
const view = (more: Partial<ModuleView> = {}): ModuleView => ({
    id: 'a::Ethics.Kant',
    name: 'Ethics.Kant',
    pkg: pkg('a'),
    file: 'Ethics/Kant.ul',
    reading: { k: 'read', axioms: 2, inferences: 1 },
    imports: [],
    importedBy: [],
    ...more,
});
const text = (v: ModuleView) => plain(modulePopup(v));
const beliefs = { id: 'd::Beliefs', name: 'Beliefs', pkg: pkg('d') };

describe('the module pop-up', () => {
    it('says what it imports and what imports it before More', () => {
        const html = modulePopup(view({ importedBy: [beliefs] }));
        expect(html.indexOf('Imported by')).toBeGreaterThan(0);
        expect(html.indexOf('Imported by')).toBeLessThan(html.indexOf('<summary>More'));
        expect(html).toContain('<dt>Imports</dt><dd>nothing</dd>');
        expect(html).toContain('data-id="d::Beliefs"');
    });

    it('offers a first theorem before anything else in an empty module', () => {
        const none = { k: 'read', axioms: 0, inferences: 0 } as const;
        expect(modulePopup(view({ draft: {}, reading: none }))).toContain('class="primary" data-act="new-in"');
        expect(modulePopup(view({ draft: {} }))).toContain('class="ghost" data-act="new-in"');
    });

    it('says where a file is in its package, not in a deps folder it may not be in', () => {
        expect(modulePopup(view())).toContain('<code>Ethics/Kant.ul</code>');
        expect(modulePopup(view())).not.toContain('deps/');
    });

    it('never counts the theorems of a module it could not read', () => {
        const unread: ModuleReading[] = [
            { k: 'needs', needs: ['…b'] },
            { k: 'getting', needs: ['…b'] },
            { k: 'broken', message: 'No' },
            { k: 'lacks' },
            { k: 'ambiguous', name: 'M', in: [pkg('x'), pkg('y')] },
            { k: 'blocked', by: beliefs },
            { k: 'misnamed', message: 'No' },
        ];
        for (const reading of unread) {
            const html = modulePopup(view({ reading }));
            expect(plain(html)).not.toMatch(/axiom|inference|theorems/);
        }
        const needs = modulePopup(view({ reading: { k: 'needs', needs: ['…b', '…c'], why: 'no-node' } }));
        expect(plain(needs)).toContain("Can't be read yet: it needs …b and …c, and no IPFS node answers. Try again");
        expect(needs).toContain('data-act="get" data-pkg="a"');
        const say = (reading: ModuleReading) => text(view({ reading }));
        expect(say({ k: 'needs', needs: ['…b'], why: 'not-found' })).toContain("which couldn't be found. Try again");
        expect(say({ k: 'needs', needs: ['…b', '…c', '…d', '…e'] })).toContain('needs …b, …c and 2 more. Get it');
        expect(say({ k: 'getting', needs: ['…b'] })).not.toContain('Cancel');
        expect(say({ k: 'getting', needs: ['…b'], cancel: true })).toContain('Getting what it needs: …b… Cancel');
    });

    it('says where a module does not check, with what it says made safe', () => {
        const html = modulePopup(
            view({ reading: { k: 'broken', file: 'Ethics/Kant.ul', line: 7, message: 'expected <name>' } }),
        );
        expect(html).toContain('Ethics/Kant.ul, line 7');
        expect(html).toContain('expected &lt;name&gt;');
    });

    it('puts what is wrong where it is: in another module, or in a name', () => {
        const blocked = modulePopup(view({ reading: { k: 'blocked', by: beliefs } }));
        expect(plain(blocked)).toContain("it depends on Beliefs, which can't be read. Nothing is wrong here.");
        expect(blocked).toContain('data-act="mod" data-id="d::Beliefs"');
        expect(plain(blocked)).not.toContain("Doesn't check");
        expect(text(view({ name: 'M', reading: { k: 'ambiguous', name: 'M', in: [pkg('x'), pkg('y')] } }))).toContain(
            '2 packages hold a module named M: …x and …y.',
        );
        expect(text(view({ reading: { k: 'ambiguous', name: 'M', in: [] } }))).toContain('is in more than one package');
        expect(text(view({ reading: { k: 'lacks' } }))).toContain('an import is missing');
        expect(text(view({ reading: { k: 'misnamed', message: 'my-notes' } }))).toContain("Can't be a module");
    });

    it('tells apart the ways an import can go wrong', () => {
        const say = (i: ModuleImport, more: Partial<ModuleView> = {}) => text(view({ imports: [i], ...more }));
        expect(say({ k: 'ambiguous', name: 'M', in: [pkg('x'), pkg('y')] })).toContain('is in 2 packages');
        const elsewhere: ModuleImport = { k: 'elsewhere', name: 'M', in: [pkg('x')] };
        expect(say(elsewhere)).toContain("M is in …x, which …a doesn't depend on.");
        expect(say(elsewhere)).not.toContain('Change what it depends on');
        expect(say(elsewhere, { draft: {} })).toContain('Change what it depends on');
        expect(say({ k: 'missing', name: 'M' })).toContain('is in no package here');
        expect(say({ k: 'missing', name: 'M' }, { reading: { k: 'needs', needs: ['…b'] } })).toContain(
            "M isn't here yet",
        );
    });

    it('deletes only a module of a draft that nothing imports, and asks twice', () => {
        expect(text(view())).not.toContain('Delete');
        const held = modulePopup(view({ draft: {}, importedBy: [beliefs, { ...beliefs, name: 'Trolley' }] }));
        expect(plain(held)).toContain('Beliefs and Trolley still import it');
        expect(held).not.toContain('data-act="mod-delete"');
        expect(modulePopup(view({ draft: {} }))).toContain('data-act="mod-delete"');
        const sure = modulePopup(view({ draft: { deleting: { k: 'sure' } } }));
        expect(sure).toContain('data-sure="yes"');
        expect(plain(sure)).toContain('Deletes Ethics/Kant.ul and its 3 theorems');
    });
});

describe('a Modules page with nothing in it', () => {
    const node = { api: 'http://127.0.0.1:5001' };
    it('says why, and gives something to do', () => {
        expect(noModules({ node: null, packages: 0 })).toContain('Looking in your IPFS node…');
        expect(noModules({ node: { ...node, error: 'refused' }, packages: 0 })).toContain(node.api);
        expect(noModules({ node: { ...node, error: 'refused' }, packages: 0 })).toContain('data-act="node"');
        expect(noModules({ node: { ...node, error: 'x', unlisted: 'no pin/ls' }, packages: 0 })).toContain(
            "answers, but doesn't let Revival list",
        );
        expect(noModules({ node, packages: 0 })).toContain('keeps no packages yet');
        expect(noModules({ node, packages: 1 })).toContain('The only package here holds no modules');
        expect(noModules({ node, packages: 3 })).toContain('None of the 3 packages here holds any modules');
        expect(noModules({ node, packages: 3 })).toContain('data-act="open-ws"');
        expect(noModules({ node, packages: 3, draft: 'notes' })).toContain('data-act="new-module"');
    });
});

describe('the module pop-up, on the map', () => {
    it('opens or closes its box, in place of going to its theorems', () => {
        expect(text(view({ open: false }))).toContain('Open it');
        expect(text(view({ open: true }))).toContain('Close it');
        expect(text(view({ open: false }))).not.toContain('Show its theorems');
    });
    it("doesn't offer to open what has nothing in it to show", () => {
        expect(text(view({ open: false, reading: { k: 'read', axioms: 0, inferences: 0 } }))).not.toContain('Open it');
        expect(text(view({ open: false, reading: { k: 'lacks' } }))).not.toContain('Open it');
    });
    it('says how many other packages hold a module of its name', () => {
        expect(text(view({ others: 1 }))).toContain('Another package holds a module of this name');
        expect(text(view({ others: 2 }))).toContain('2 other packages hold a module of this name');
        expect(text(view({ others: 0 }))).not.toContain('of this name');
    });
});
