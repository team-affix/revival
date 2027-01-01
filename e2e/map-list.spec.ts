import fs from 'node:fs';
import path from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { build } from 'vite';
import type * as List from '../src/map/list';
import { groupModules } from '../src/packages/groups';

// The left column of the map on a page of its own, with Revival's styles: its filter, its folds and its keys.
declare const L: typeof List;

const root = path.resolve('src');
const test = base.extend<object, { script: string }>({
    script: [
        // eslint-disable-next-line no-empty-pattern
        async ({}, use) => {
            const built = await build({
                configFile: false,
                logLevel: 'silent',
                build: { write: false, lib: { entry: `${root}/map/list.ts`, formats: ['iife'], name: 'L' } },
            });
            const [out] = Array.isArray(built) ? built : [built];
            if (!out || !('output' in out)) throw new Error('The list was not built');
            await use(out.output[0].code);
        },
        { scope: 'worker' },
    ],
});

const colors = ['var(--accent)', 'var(--p2)', 'var(--p3)', 'var(--p4)'];
const names = [
    'Ethics.Core',
    'Ethics.Kant',
    'Ethics.MurdererAtTheDoor',
    'Logic.Prelude',
    'Topic.Animals',
    'Topic.Climate',
];
/** Five drafts and forty packages, each module held by several. */
const boxes = [
    ...['my-beliefs', 'kant-vs-mill', 'notes', 'politics', 'a-draft-with-quite-a-long-name'].map((id, i) => ({
        id,
        title: id,
        draft: true,
        color: colors[i % 4]!,
        modules: i ? [`Notes${i}`] : ['Beliefs', 'Trolley', 'Ethics.Core'],
        count: i * 7 + 2,
        ...(i === 1 ? { trouble: "Doesn't check: Notes1.ul, line 3" } : {}),
    })),
    ...Array.from({ length: 40 }, (_, i) => ({
        id: `bafybei${'a'.repeat(44)}${String(i).padStart(4, 'z')}7x2i`,
        title: `…${String(i).padStart(4, 'z')}7x2i`,
        color: colors[i % 4]!,
        modules: [names[i % 6]!, ...(i % 9 === 0 ? ['Shared.Words'] : [])],
        kept: i % 5 > 0,
        ...(i === 6 ? { nickname: 'core, corrected' } : {}),
    })),
];
const view: Parameters<ReturnType<typeof List.createMapList>['render']>[0] = {
    boxes,
    modules: groupModules(boxes, ['my-beliefs']),
    current: 'my-beliefs',
    canAdd: true,
};

async function show(page: Page, script: string) {
    const index = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
    const css = [...index.matchAll(/@import '\.\/(.*?)'/g)].map((m) => fs.readFileSync(path.join(root, m[1]!), 'utf8'));
    await page.setContent(
        `<style>${css.join('\n')}</style><div id="app"><aside id="rail"><div id="scopes"></div></aside><div id="main"></div></div>`,
    );
    await page.addScriptTag({ content: script });
    await page.evaluate((v) => {
        const w = window as unknown as { list: ReturnType<typeof L.createMapList>; asked: string[] };
        w.list = L.createMapList(document.getElementById('scopes')!);
        w.asked = [];
        document.addEventListener('click', (e) => {
            const b = (e.target as Element).closest<HTMLElement>('[data-act]');
            if (b) w.asked.push([b.dataset.act, b.dataset.mod, b.dataset.id].filter(Boolean).join(' '));
        });
        w.list.render(v);
    }, view);
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: string[] }).asked);

test('unfolds a module to its packages, and stays as it was when drawn again', async ({ page, script }) => {
    await show(page, script);
    const core = page.locator('.ml-row', { has: page.locator('> [data-mod="Ethics.Core"]') }).first();
    await core.locator('> .ml-fold').click();
    await expect(core.locator('.ml-holders .ml-row')).toHaveCount(8);
    await page.locator('#scopes').evaluate((e) => (e.scrollTop = 120));
    await core.locator('.ml-holders button', { hasText: 'core, corrected' }).focus();
    await page.evaluate((v) => {
        const w = window as unknown as { list: ReturnType<typeof L.createMapList> };
        w.list.render({ ...v, chosen: { k: 'box', id: 'notes' } });
    }, view);
    await expect(core.locator('.ml-holders .ml-row')).toHaveCount(8);
    await expect(core.locator('.ml-holders button', { hasText: 'core, corrected' })).toBeFocused();
    expect(await page.locator('#scopes').evaluate((e) => e.scrollTop)).toBe(120);
    await expect(page.locator('.ml-row.on')).toHaveText(/notes/);
    // Folding is the list's own; a row is for the page to open.
    expect(await asked(page)).toEqual([]);
    await page.keyboard.press('Enter');
    expect(await asked(page)).toEqual([`map-module Ethics.Core ${boxes[11]!.id}`]);
    // Nothing is cut off at the side.
    expect(await page.locator('#scopes').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
});

test('works with the keys alone: filter, move, unfold, fold', async ({ page, script }) => {
    await show(page, script);
    const filter = page.getByRole('searchbox');
    await filter.fill('ethics.core');
    await expect(page.locator('#scopes h3').first()).toHaveText('Modules, in every package');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(':focus')).toContainText('in 8 packages');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.ml-holders .ml-row')).toHaveCount(8);
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(':focus')).toContainText('my-beliefs');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator(':focus')).toContainText('in 8 packages');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.ml-holders')).toHaveCount(0);
    await page.keyboard.press('ArrowUp');
    await expect(filter).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(filter).toHaveValue('');
    await expect(page.locator('#scopes h3').first()).toHaveText('Drafts');
});
