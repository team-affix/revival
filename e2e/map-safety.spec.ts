import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { NodeStatus, Package } from '../src/model/packages';
import { clickTheorem, expect, fresh, inHome, openFolder, sampleInHome, setPanel } from './fixtures';

// What Revival promises whatever goes wrong: nothing written is lost, one bad file or package spoils nothing else,
// and what couldn't be read is never passed off as empty.

// ---------- What stands in for the disk and the node ----------

/** A new folder in the tests' home holding the published package samples/sources/logic: a draft with no dependencies. */
function logicInHome(): string {
    const dir = path.join(inHome('safety'), 'logic');
    fs.cpSync(path.resolve('samples/sources/logic'), dir, { recursive: true });
    return dir;
}
/** Opens a copy of the sample my-beliefs, on its own: gives its folder. */
async function openBeliefs(page: Page): Promise<string> {
    const dir = sampleInHome('my-beliefs');
    await openFolder(page, dir);
    await expect(page.locator('#maplist .ml-row.cur')).toHaveText(/my-beliefs\s*6/);
    return dir;
}
const read = (...at: string[]) => fs.readFileSync(path.join(...at), 'utf8');

// Real CIDs, for packages that are made up here.
const ONE = 'bafybeicrykc6zhov5yohr5hdyvb2jsiip46gk3xeuilluqf6ek3pwbxwiy';
const TWO = 'bafybeic2kkhn4gj5t7g3dguq6yiekwur46mkfiezag5nersbwxtirrxbhe';

/** Loads Revival again with a node that keeps just these packages. */
async function nodeKeeping(page: Page, packages: Package[]) {
    const node: NodeStatus = {
        api: 'http://127.0.0.1:5001',
        version: '1.2.3',
        packages: packages.map((p) => ({ ...p, kept: true })),
    };
    await page.route('**/@revival/ping', (r) => r.fulfill({ json: { api: node.api, version: node.version } }));
    await page.route('**/@revival/node', (r) => r.fulfill({ json: node }));
    await page.reload();
}

const moduleNode = (page: Page, name: string) =>
    page.locator('#map .a-module').filter({ has: page.locator('.map-who b', { hasText: name }) });
/** A module in the left column, by its name. */
const moduleRow = (page: Page, name: string) => page.locator('#maplist .ml-go', { hasText: name });

// ---------- An outside edit survives ----------

const OUTSIDE = 'edited_outside : kept everything;';

fresh('adding a theorem keeps what another editor just wrote to the file', async ({ page }) => {
    const dir = await openBeliefs(page);
    await page.locator('#new-btn').click();
    await page.locator('#f-module').selectOption('Beliefs');
    await page.fill('#f-name', 'added_here');
    await page.fill('#f-prop', 'kept too');
    await expect(page.locator('#f-status')).toHaveClass(/ok/);
    fs.appendFileSync(path.join(dir, 'Beliefs.ul'), `${OUTSIDE}\n`);
    await page.locator('#f-add').click();
    await expect.poll(() => read(dir, 'Beliefs.ul')).toContain('added_here : kept too;');
    expect(read(dir, 'Beliefs.ul')).toContain(OUTSIDE);
});

fresh('saving an edit keeps what another editor wrote above it, and changes the right theorem', async ({ page }) => {
    const dir = await openBeliefs(page);
    const file = path.join(dir, 'Beliefs.ul');
    await clickTheorem(page, 'honesty_matters');
    await page.locator('#side [data-act="edit"]').click();
    await page.fill('#f-prop', '\\Y. lies Y => harms Y');
    await expect(page.locator('#f-status')).toHaveClass(/ok/);
    const was = read(file);
    fs.writeFileSync(file, was.replace('harm_is_wrong :', `${OUTSIDE}\nharm_is_wrong :`));
    // This time Revival has seen it before Save.
    await expect(page.locator('#maplist .ml-row.cur')).toHaveText(/my-beliefs\s*7/);
    await page.locator('#f-add').click();
    await expect.poll(() => read(file)).toContain('honesty_matters : \\Y. lies Y => harms Y;');
    expect(read(file)).toBe(
        was
            .replace('harm_is_wrong :', `${OUTSIDE}\nharm_is_wrong :`)
            .replace('\\X. lies X => harms X', '\\Y. lies Y => harms Y'),
    );
});

fresh('adding a module never writes over a file of that name made meanwhile', async ({ page }) => {
    const dir = await openBeliefs(page);
    await page.locator('[data-act="new-module"]').click();
    await page.fill('#m-name', 'Stances');
    await expect(page.locator('#m-status')).toHaveText('Ready.');
    fs.writeFileSync(path.join(dir, 'Stances.ul'), `${OUTSIDE}\n`);
    await page.locator('#m-name').press('Enter');
    // Refused, or shown as the module it now is: either way, once that is settled, the file is as it was.
    await expect(page.locator('#m-status.bad').or(page.locator('#side h2', { hasText: 'Stances' }))).toBeVisible();
    expect(read(dir, 'Stances.ul')).toBe(`${OUTSIDE}\n`);
});

// ---------- A half-written theorem survives ----------

for (const [what, button] of [
    ['+ New theorem', '#new-btn'],
    ['+ New module', '#maplist [data-act="new-module"]'],
    ['+ Open or create', '#maplist [data-act="open-ws"]'],
    ['×', '#side .x'],
] as const)
    fresh(`a half-written theorem isn't lost to ${what}`, async ({ page }) => {
        await openBeliefs(page);
        await page.locator('#new-btn').click();
        await page.fill('#f-name', 'half_written');
        await page.fill('#f-prop', 'wrong ');
        await page.fill('#f-desc', 'A thought I had not finished.');
        await page.locator(button).click();
        // Still there, or back when + New theorem is next pressed.
        if (!(await page.locator('#f-name').isVisible())) await page.locator('#new-btn').click();
        await expect(page.locator('#f-name')).toHaveValue('half_written');
        await expect(page.locator('#f-prop')).toHaveValue('wrong ');
        await expect(page.locator('#f-desc')).toHaveValue('A thought I had not finished.');
    });

// ---------- One bad file or package spoils nothing else ----------

fresh("a stray file that can't be read is named, and stops no theorem in another module", async ({ page }) => {
    const dir = await openBeliefs(page);
    fs.writeFileSync(path.join(dir, 'Stray.ul'), 'Shopping list: eggs, milk\n');
    await expect(page.locator('#banner')).toBeVisible();
    await expect(page.locator('#banner')).toContainText('Stray.ul');
    await page.locator('#new-btn').click();
    await page.locator('#f-module').selectOption('Beliefs');
    await page.fill('#f-name', 'added_anyway');
    await page.fill('#f-prop', 'kept too');
    await expect(page.locator('#f-status')).toHaveClass(/ok/);
    await page.locator('#f-add').click();
    await expect.poll(() => read(dir, 'Beliefs.ul')).toContain('added_anyway : kept too;');
    expect(read(dir, 'Stray.ul')).toBe('Shopping list: eggs, milk\n');
});

fresh('a package with an oversized proposition empties neither the search nor the map', async ({ page }) => {
    const deep = 20_000;
    await nodeKeeping(page, [
        { cid: ONE, deps: [], files: { 'Huge.ul': `huge : ${'f ('.repeat(deep)}a${')'.repeat(deep)};\n` } },
        { cid: TWO, deps: [], files: { 'Notes.ul': 'small_one : a;\n' } },
    ]);
    await page.locator('#maplist .ml-all').click();
    await expect(page.locator('#maplist section', { has: page.locator('.ml-all') }).locator('.ml-row')).toHaveCount(2);
    await moduleRow(page, 'Notes').first().click();
    await expect(page.locator('#map .map-th')).toHaveText(['small_one']);
    await page.locator('#maphead [data-act="show-all"]').click();
    await expect(page.locator('#map .a-package')).toHaveCount(2);
    await page.fill('#q', 'small_one');
    await expect(page.locator('#results button', { hasText: 'small_one' })).toHaveCount(1);
});

// ---------- Packing: these need an IPFS node, as in map-actions.spec.ts ----------

async function theNode(page: Page): Promise<NodeStatus> {
    const node = (await (await page.request.post('/@revival/node', { data: {} })).json()) as NodeStatus;
    fresh.skip(!!node.error, 'needs an IPFS node: install Kubo, or set IPFS_BIN');
    return node;
}

for (const seen of [true, false])
    fresh(`doesn't pack a draft broken on disk ${seen ? 'since it last checked' : 'just now'}`, async ({ page }) => {
        await theNode(page);
        const dir = logicInHome();
        const broken = `broken_${seen ? 'seen' : 'unseen'}_${Date.now()} = no_such_theorem;`;
        await openFolder(page, dir);
        await expect(page.locator('#maplist .ml-row.cur')).toContainText('logic');
        await setPanel(page);
        const pack = page.locator('#pside [data-act="pack"]');
        await expect(pack).toBeVisible();
        fs.appendFileSync(path.join(dir, 'Logic', 'Prelude.ul'), `${broken}\n`);
        if (seen) await expect(page.locator('#banner')).toContainText('no_such_theorem');
        await pack.click({ force: true }); // it may be disabled, with the reason beside it
        try {
            await expect(page.locator('#pside')).toContainText("doesn't check");
            await expect(page.locator('#pside')).not.toContainText('Packed as');
            expect(await holding(page, broken), 'packages made').toEqual([]);
        } finally {
            // Were it packed, the node all the tests share would keep it, and other tests count what is there.
            const { api } = await theNode(page);
            for (const cid of await holding(page, broken))
                // Not page.request: Kubo refuses what says it is a browser.
                await fetch(`${api}/api/v0/pin/rm?arg=${cid}`, { method: 'POST' });
            expect(await holding(page, broken), 'broken packages left in the node').toEqual([]);
        }
    });
/** The packages the node keeps that have this text in them. */
const holding = async (page: Page, text: string) =>
    (await theNode(page)).packages
        .filter((p) => Object.values(p.files).some((f) => f.includes(text)))
        .map((p) => p.cid);

fresh("doesn't call a draft packed once it has changed since", async ({ page }) => {
    await theNode(page);
    const dir = logicInHome();
    await openFolder(page, dir);
    await setPanel(page);
    // As it is, it packs to the package the node keeps already.
    await page.locator('#pside [data-act="pack"]').click();
    // Its package is shown, and the draft says which that is.
    await expect(page.locator('#pack-status')).toHaveText('Packed from logic.');
    await setPanel(page);
    await expect(page.locator('#pack-status')).toContainText(`Packed as ${TWO}`);
    fs.appendFileSync(path.join(dir, 'Logic', 'Prelude.ul'), `${OUTSIDE}\n`);
    await expect(page.locator('#maplist .ml-row.cur')).toHaveText(/logic\s*25/);
    await setPanelOpen(page);
    await expect
        .poll(async () => {
            const says = (await page.locator('#pside').textContent()) ?? '';
            return !says.includes('Packed as') || /changed/i.test(says);
        })
        .toBe(true);
});
/** Shows the panel of the belief set being worked in, if it isn't shown already. */
async function setPanelOpen(page: Page) {
    if (!(await page.locator('#pside [data-act="pack"]').isVisible())) await setPanel(page);
    await expect(page.locator('#pside [data-act="pack"]')).toBeVisible();
}

// ---------- Modules ----------

const base: Package = { cid: ONE, deps: [], files: { 'Base.ul': 'base : a;\n' } };
const uses: Package = { cid: TWO, deps: [ONE], files: { 'Uses.ul': 'import Base;\nuses = base;\nmore : b;\n' } };
const noCount = /\b0\b|no theorems/i;

fresh('gets what a module needs when it is looked at, and never counts what it has not read', async ({ page }) => {
    let arrive!: (v?: unknown) => void;
    const held = new Promise((done) => (arrive = done));
    await page.route('**/@revival/get', async (r) => {
        await held;
        await r.fulfill({ json: { packages: [uses, base], missing: [] } });
    });
    await nodeKeeping(page, [uses]);
    const listed = moduleRow(page, 'Uses');
    await expect(listed).toBeVisible();
    await expect(listed).not.toHaveText(noCount);
    const asked = page.waitForRequest('**/@revival/get', { timeout: 5000 });
    await listed.click();
    await asked;
    const node = moduleNode(page, 'Uses');
    await expect(node).toBeVisible();
    await expect(node.locator('.map-head')).not.toHaveText(noCount);
    await expect(page.locator('#mside')).not.toHaveText(noCount);
    arrive();
    await expect(node.locator('.map-th')).toHaveCount(2);
    await expect(page.locator('#mside')).toContainText('1 axiom and 1 inference');
});

fresh("says what a module needs when that can't be had, and tries again", async ({ page }) => {
    let there = false;
    await page.route('**/@revival/get', (r) =>
        r.fulfill({ json: there ? { packages: [uses, base], missing: [] } : { packages: [uses], missing: [ONE] } }),
    );
    await nodeKeeping(page, [uses]);
    await moduleRow(page, 'Uses').click();
    const side = page.locator('#mside');
    await expect(side).toContainText("Can't be read yet");
    await expect(side).toContainText(ONE.slice(-8));
    await expect(side).not.toHaveText(noCount);
    there = true;
    await side.getByRole('button', { name: 'Try again' }).click();
    await expect(side).toContainText('1 axiom and 1 inference');
});

fresh('shows the theorems of the module asked for, not of its whole package', async ({ page }) => {
    const files = Object.fromEntries(
        ['Logic/Prelude.ul', 'Logic/Quantifiers.ul'].map((f) => [f, read('samples/sources/logic', f)]),
    );
    await nodeKeeping(page, [{ cid: TWO, deps: [], files }]);
    await moduleRow(page, 'Logic.Prelude').click();
    await page.locator('#mside').getByRole('button', { name: 'Open it' }).click();
    // Prelude's 11.
    const shown = page.locator('#map .map-th');
    await expect(shown.filter({ hasText: 'contradiction' })).toHaveCount(1);
    await expect(shown).toHaveCount(11);
});
