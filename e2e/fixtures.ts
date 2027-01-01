import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { Kubo } from '@team-affix/dpm';
import { pack } from '@team-affix/dpm/client';
// @ts-expect-error a script, without types
import * as script from '../scripts/kubo.mjs';
// @ts-expect-error a script, without types
import * as packages from '../test/fixtures/node.mjs';

const { freePort, startKubo } = script as {
    freePort(): Promise<number>;
    startKubo(how?: { online?: boolean }): Promise<Node>;
};
interface Node {
    env: NodeJS.ProcessEnv;
    api: string;
    ipfs(...args: string[]): string;
    start(): Promise<void>;
    halt(): Promise<void>;
    stop(): Promise<void>;
}
const { putPackages } = packages as { putPackages(node: Node): Promise<unknown> };

/** Revival as it starts with no drafts: the packages of the test's IPFS node are on the map. Each test fails if the page throws. */
export const fresh = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto('/');
        await expect(page.locator('#start, #map .a-package').filter({ visible: true }).first()).toBeVisible();
        await use(page);
        expect(errors, 'errors in the page').toEqual([]);
    },
});
/** Whether the window is a phone's, which shows the tree or the map, one at a time. */
export const phone = (page: Page) => page.viewportSize()!.width <= 720;
/** Shows the left column: on a phone it is a tab. */
export async function showList(page: Page) {
    if (phone(page)) await page.locator('#tabs [data-tab="tree"]').click();
}
/**
 * Right-clicks a package, a module or a theorem, by its key, in the left column or else on the map: or empty space (null).
 * Sent straight to it: a pop-up may be over it, or on a phone the other tab.
 */
export const rightClick = (page: Page, key: string | null) =>
    page
        .locator(key ? `:is(#maplist, #map) [data-box="${key}"]` : '#maplist')
        .first()
        .dispatchEvent('contextmenu');
/** Does what the menu of it says. */
export async function menu(page: Page, key: string | null, act: string) {
    await rightClick(page, key);
    await page.locator(`#menu [data-act="${act}"]`).click();
}
/** Opens copies of the two drafts in test/fixtures/drafts, as a person would, and works in my-beliefs: their folder. */
export async function openDrafts(page: Page): Promise<string> {
    const dir = inHome('drafts');
    fs.cpSync(path.resolve('test/fixtures/drafts'), dir, { recursive: true });
    // The one opened last is the one worked in.
    for (const name of ['my-beliefs', 'kant-vs-mill', 'my-beliefs']) {
        await openFolder(page, path.join(dir, name));
        await expect(drafts(page).filter({ hasText: name })).toBeAttached();
    }
    await expect(page.locator('#map .map-th').first()).toBeVisible();
    await page.locator('#map').dblclick({ position: { x: 5, y: 5 } }); // all of it in view, not only what came last
    return dir;
}
/** Each test starts with those drafts open, and nothing else. */
export const test = fresh.extend({
    page: async ({ page }, use) => {
        await openDrafts(page);
        await use(page);
    },
});

export { expect };

/** A theorem on the map, by name (the first, when several packages have one of that name). */
export const theorem = (page: Page, name: string) => page.locator(`#map .map-th[data-box$=".${name}"]`).first();
export const clickTheorem = (page: Page, name: string) => theorem(page, name).click({ force: true });

/** The home folder of the Revival the tests run on (e2e/serve.mjs): where the folder picker starts. */
export const HOME = path.join(os.tmpdir(), 'revival-e2e-home');
/** A new, empty folder in that home, for one test. */
export const inHome = (prefix: string) => fs.mkdtempSync(path.join(HOME, `${prefix}-`));
/** A copy of a draft in test/fixtures/drafts, in a new folder in that home: its path. */
export function draftInHome(name: string): string {
    const dir = path.join(inHome('draft'), name);
    fs.cpSync(path.resolve('test/fixtures/drafts', name), dir, { recursive: true });
    return dir;
}

/** In the folder picker, which is open: goes from home to `dir`, a click at a time, as a person would. */
export async function goTo(page: Page, dir: string) {
    const picker = page.locator('#picker');
    await picker.locator('.crumbs .home').click();
    await expect(picker).toHaveAttribute('data-path', HOME);
    let at = HOME;
    for (const part of path.relative(HOME, dir).split(path.sep).filter(Boolean)) {
        await picker.locator(`.picker-list [data-name="${part}"]`).click();
        at = path.join(at, part);
        await expect(picker).toHaveAttribute('data-path', at);
    }
}
/** In the folder picker: goes to `dir` and chooses it. */
export async function pick(page: Page, dir: string) {
    await goTo(page, dir);
    await page.locator('#picker [data-pick="choose"]').click();
    await expect(page.locator('#picker')).toHaveCount(0);
}
/** Opens a package folder the one way there is: a right-click on empty space, Open a draft folder…, and the folder picker. */
export async function openFolder(page: Page, dir: string) {
    await menu(page, null, 'pick-open');
    await pick(page, dir);
}
/** Chooses the drafts folder, in a form that asks for it. */
export async function chooseArea(page: Page, dir: string) {
    await page.locator('[data-act="pick-area"]').click();
    await pick(page, dir);
    await expect(page.locator('#x-area')).toHaveText(dir);
}

/** The drafts, in the tree. */
export const drafts = (page: Page) => page.locator('#maplist .ml-p', { has: page.locator('> .ml-go > .is-draft') });
/** Finds a module in the tree by its name, or a package by what it is called, and clicks it. */
export async function clickInTree(page: Page, called: string, what: 'm' | 'p' = 'm') {
    await showList(page);
    await page.locator('#maplist .ml-filter').fill(called);
    const row = page.locator(`#maplist .ml-${what} > .ml-go${what === 'm' ? `[data-box$="::${called}"]` : ''}`).first();
    await row.click();
    // A phone shows the map now, not the tree.
    if (!phone(page)) await page.locator('#maplist .ml-filter').fill('');
}
/** The draft being worked in, in the tree. */
export const current = (page: Page) => page.locator('#maplist .ml-row.cur');
/** Shows its pop-up: a click on its name. */
export const setPanel = (page: Page) => current(page).locator('> .ml-go').click();
/** Opens More in a panel (#side, #pside or #mside), if it isn't open already. */
export async function more(page: Page, panel: string) {
    const d = page.locator(`${panel} details.more`);
    if ((await d.getAttribute('open')) === null) await d.locator('summary').click();
    await expect(d).toHaveAttribute('open', '');
}

/** Revival on a port of its own, with a real IPFS node of its own, empty: for a test that changes what the node has. */
export interface Own {
    url: string;
    /** Where its IPFS node answers. */
    api: string;
    /** Runs the ipfs command on that node. */
    ipfs(...args: string[]): string;
    /** Packs a package of these files into it, pinned unless told otherwise: its CID. */
    pack(files: Record<string, string>, deps?: string[], pinned?: boolean): Promise<string>;
    /** Takes a package out of it, unpinned first. */
    remove(cid: string): void;
    /** Puts the packages in test/fixtures/packages into it, none of them pinned: what the two drafts depend on. */
    putDependencies(): Promise<void>;
    /** Stops the IPFS node, and starts it again with what it had. */
    stopNode(): Promise<void>;
    startNode(): Promise<void>;
    /** Starts the IPFS node again, refusing Revival all but these of its API, such as /api/v0/version. */
    allowOnly(paths: string[]): Promise<void>;
    stop(): Promise<void>;
}
/** The secret that Revival has for that node, which asks for one only after allowOnly. */
const SECRET = 'bearer:revival-e2e';
/** An `online` node knows no other node, and looks for what it lacks until it gives up: an offline one doesn't look. */
export async function ownRevival({ online = false } = {}): Promise<Own> {
    const node = await startKubo({ online });
    const port = await freePort();
    const vite = path.resolve('node_modules/vite/bin/vite.js');
    const server = spawn(process.execPath, [vite, 'preview', '--port', `${port}`, '--strictPort'], {
        env: { ...node.env, DPM_KUBO_AUTH: SECRET, HOME, USERPROFILE: HOME },
        stdio: 'ignore',
    });
    const url = `http://localhost:${port}`;
    await expect
        .poll(
            () =>
                fetch(url)
                    .then((r) => r.ok)
                    .catch(() => false),
            { timeout: 20_000 },
        )
        .toBe(true);
    const unpin = (cid: string) => {
        try {
            node.ipfs('pin', 'rm', cid);
        } catch {
            // It wasn't pinned.
        }
    };
    const packed = new Set<string>();
    const blocks = (cid: string) => [...node.ipfs('refs', '-r', '-u', cid).split('\n').filter(Boolean), cid];
    return {
        url,
        api: node.api,
        ipfs: node.ipfs,
        stopNode: node.halt,
        startNode: node.start,
        async allowOnly(paths) {
            const allowed = { revival: { AuthSecret: SECRET, AllowedPaths: paths } };
            node.ipfs('config', '--json', 'API.Authorizations', JSON.stringify(allowed));
            await node.halt();
            await node.start();
        },
        async putDependencies() {
            await putPackages(node);
            for (const cid of fs.readdirSync('test/fixtures/packages')) unpin(cid);
        },
        async pack(files, deps = [], pinned = true) {
            const dir = inHome('package');
            fs.writeFileSync(path.join(dir, 'dpm.json'), JSON.stringify({ deps }, null, 4) + '\n');
            for (const [f, text] of Object.entries(files)) {
                fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
                fs.writeFileSync(path.join(dir, f), text);
            }
            const cid = await pack(dir, new Kubo(node.api));
            if (!pinned) unpin(cid);
            packed.add(cid);
            return cid;
        },
        remove(cid) {
            unpin(cid);
            packed.delete(cid);
            // Two packages can have a file in common, such as a dpm.json without dependencies: the other keeps it.
            const kept = new Set([...packed].flatMap(blocks));
            for (const block of blocks(cid)) if (!kept.has(block)) node.ipfs('block', 'rm', '-f', block);
        },
        async stop() {
            const over = new Promise((resolve) => server.once('exit', resolve));
            server.kill();
            await over;
            await node.stop();
        },
    };
}
/** Each test has such a Revival of its own, and starts on it with nothing there. */
export const alone = fresh.extend<{ own: Own }>({
    // eslint-disable-next-line no-empty-pattern -- Playwright wants a pattern here.
    own: async ({}, use) => {
        const own = await ownRevival();
        await use(own);
        await own.stop();
    },
    baseURL: ({ own }, use) => use(own.url),
});
/** What a package is called where its CID is too long. */
export const short = (cid: string) => `…${cid.slice(-8)}`;
