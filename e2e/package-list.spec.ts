import fs from 'node:fs';
import path from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { build } from 'vite';
import type * as Picker from '../src/packages/picker';
import type * as Rebase from '../src/packages/rebase-view';
import { groupPackages, type PackageFacts } from '../src/packages/groups';

// The list of packages on a page of its own, with Revival's styles: its filter and its keys.
declare const P: typeof Picker & typeof Rebase;

const root = path.resolve('src');
const test = base.extend<object, { script: string }>({
    script: [
        // eslint-disable-next-line no-empty-pattern
        async ({}, use) => {
            const id = path.join(root, 'package-list-test.ts'); // no such file: what it exports is given below
            const built = await build({
                configFile: false,
                logLevel: 'silent',
                plugins: [
                    {
                        name: 'package-list-test',
                        enforce: 'pre',
                        resolveId: (s) => (s === id ? id : null),
                        load: (s) =>
                            s === id
                                ? ['picker', 'rebase-view']
                                      .map((f) => `export * from ${JSON.stringify(`${root}/packages/${f}.ts`)};`)
                                      .join('')
                                : null,
                    },
                ],
                build: { write: false, lib: { entry: id, formats: ['iife'], name: 'P' } },
            });
            const [out] = Array.isArray(built) ? built : [built];
            if (!out || !('output' in out)) throw new Error('The list was not built');
            await use(out.output[0].code);
        },
        { scope: 'worker' },
    ],
});

const cid = (i: number) => `bafybeiaaaaaaaaaaaaaaaaaa${i}x${i}yz${String(i).padStart(3, '2')}`;
const pkg = (i: number, module: string, names: string[], deps: string[] = []): PackageFacts => ({
    cid: cid(i),
    modules: [module],
    theorems: names.map((name) => ({ module, name, prop: 'p' })),
    deps,
});
const PACKAGES = [
    pkg(1, 'Core', ['wrong_excludes_permitted']),
    pkg(2, 'Core', ['wrong_excludes_permitted', 'permitted_is_not_wrong']),
    ...[3, 4, 5, 6, 7, 8, 9].map((i) => pkg(i, `Topic${i}`, [`about_${i}`], i === 3 ? [cid(1)] : [])),
];
const groups = groupPackages(PACKAGES);

async function blank(page: Page, script: string) {
    const css = ['style.css', 'styles/package-list.css'].map((f) => fs.readFileSync(path.join(root, f), 'utf8'));
    await page.setContent(`<style>${css.join('\n')}</style><div id="main"><aside id="pside"></aside></div>`);
    await page.addScriptTag({ content: script });
}
/** Draws a list of every package in a form with a button, and makes it work. */
async function draw(page: Page, script: string, choice: 'one' | 'many') {
    await blank(page, script);
    await page.evaluate(
        ({ choice, groups }) => {
            const side = document.querySelector<HTMLElement>('#pside')!;
            side.innerHTML = `<form id="form">${P.packageList({ id: 'list', label: 'packages', choice, parts: [{ groups }] })}${P.listActions('<button class="primary">Go</button>')}</form>`;
            side.querySelector('form')!.addEventListener('submit', (e) => {
                e.preventDefault();
                side.dataset.sent = 'yes';
            });
            P.wirePackageList(side.querySelector<HTMLElement>('#list')!);
        },
        { choice, groups },
    );
}
const shown = (page: Page) => page.locator('.pkg-row:visible');

test('the filter finds packages by theorem, says which, and clears with Escape', async ({ page, script }) => {
    await draw(page, script, 'many');
    await expect(shown(page)).toHaveCount(9);
    await page.locator('.pkg-filter').fill('not_wrong');
    await expect(shown(page)).toHaveCount(1);
    await expect(page.locator('.pkg-hit:visible')).toHaveText('holds permitted_is_not_wrong');
    await page.locator('.pkg-filter').press('Escape');
    await expect(shown(page)).toHaveCount(9);
    await page.locator('.pkg-filter').fill('nothing like it');
    await expect(page.locator('.pkg-none')).toHaveText('No package matches “nothing like it”.');
    await expect(page.locator('.pkg-group')).toBeHidden();
});

test('Enter in the filter chooses the one package left, and never sends the form', async ({ page, script }) => {
    await draw(page, script, 'many');
    await page.locator('.pkg-filter').fill(cid(5).slice(-8));
    await page.locator('.pkg-filter').press('Enter');
    await page.locator('.pkg-filter').press('Enter');
    await page.locator('.pkg-filter').fill('');
    await expect(page.locator('.pkg-pick input:checked')).toHaveValue(cid(5));
    await expect(page.locator('.pkg-chosen')).toContainText(`…${cid(5).slice(-8)}`);
    await expect(page.locator('#pside')).not.toHaveAttribute('data-sent');
});

test('the arrow keys move through what is shown, and Tab leaves the list', async ({ page, script }) => {
    await draw(page, script, 'many');
    const at = () => page.evaluate(() => (document.activeElement as HTMLInputElement).value);
    await page.locator('.pkg-filter').fill('topic');
    await page.keyboard.press('ArrowDown');
    expect(await at()).toBe(cid(3));
    await page.keyboard.press('ArrowDown');
    expect(await at()).toBe(cid(4));
    await page.keyboard.press('End');
    expect(await at()).toBe(cid(9));
    await page.keyboard.press('Space');
    await expect(page.locator('.pkg-pick input:checked')).toHaveValue(cid(9));
    await page.keyboard.press('Tab');
    await expect(page.locator('.primary')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    expect(await at()).toBe(cid(9));
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.pkg-filter')).toBeFocused();
});

for (const height of [900, 420])
    test(`the button is in view in a window ${height}px high`, async ({ page, script }) => {
        await page.setViewportSize({ width: 390, height });
        await draw(page, script, 'many');
        await expect(page.locator('.primary')).toBeInViewport({ ratio: 1 });
    });

test('a rebase is ready once both packages are chosen', async ({ page, script }) => {
    await blank(page, script);
    await page.evaluate(
        ({ groups, root, tree }) => {
            const side = document.querySelector<HTMLElement>('#pside')!;
            const o = { root, tree, groups };
            side.innerHTML = P.rebaseForm(o, () => 'x');
            P.wireRebaseForm(side.querySelector('form')!, o);
        },
        { groups, root: cid(3), tree: [cid(1), cid(4)] },
    );
    const go = page.locator('#r-go');
    await expect(go).toBeDisabled();
    await expect(page.locator('#r-to')).toContainText('First choose what to swap out.');
    await page.locator(`#r-from input[value="${cid(1)}"]`).check();
    await expect(page.locator('#r-to .pkg-pick input').first()).toHaveValue(cid(2));
    await expect(go).toBeDisabled();
    await page.locator(`#r-to input[value="${cid(2)}"]`).check();
    await expect(go).toBeEnabled();
    // Another package to swap out: what to use instead is chosen again.
    await page.locator(`#r-from input[value="${cid(4)}"]`).check();
    await expect(go).toBeDisabled();
});
