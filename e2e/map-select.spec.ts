import type { Page } from '@playwright/test';
import { expect, test, theorem } from './fixtures';

const nodeOf = (page: Page, name: string) => theorem(page, name);
/**
 * Clicks a theorem, with the mouse where it can be seen. Where the pop-up is over it, as it can be beside the theorem
 * clicked before, it is chosen with the keyboard instead: Enter, with the same keys held.
 */
async function click(page: Page, name: string, modifiers: ('Shift' | 'Control' | 'Meta')[] = []) {
    const body = nodeOf(page, name).locator('i');
    const b = (await body.boundingBox())!;
    const seen = await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('#map .map-th'),
        [b.x + b.width / 2, b.y + b.height / 2],
    );
    if (seen) return body.click({ force: true, modifiers });
    await nodeOf(page, name).focus();
    await page.keyboard.press([...modifiers, 'Enter'].join('+'));
}
/** The theorems lit as selected in the graph. */
const selected = (page: Page) => page.locator('#map .map-th.sel span');
/** Their names, in order. */
const names = (page: Page) => async () => (await selected(page).allTextContents()).sort();
const side = (page: Page) => page.locator('#side');
/** Every theorem pop-up shown: the last clicked's (#side), and one for each other theorem selected. */
const popups = (page: Page) => page.locator('#side:visible, .also-pop:visible');
/** The pop-up of one theorem, by its name. */
const popOf = (page: Page, name: string) =>
    popups(page).filter({ has: page.locator('.fields .formal code', { hasText: new RegExp(`^${name}$`) }) });
/** The names in the pop-ups shown, in order. */
const popNames = (page: Page) => async () =>
    (await popups(page).locator('.fields .formal:last-of-type code').allTextContents()).sort();

/** Once the graph has stopped moving, so that where a node is stays true. */
async function settle(page: Page, name: string) {
    let last = '';
    await expect
        .poll(async () => {
            const b = (await nodeOf(page, name).boundingBox())!;
            const now = `${Math.round(b.x)},${Math.round(b.y)}`;
            const same = now === last;
            last = now;
            return same;
        })
        .toBe(true);
}

test('shift and a click selects several theorems, each with its own pop-up beside it', async ({ page }) => {
    await click(page, 'harm_is_wrong');
    await expect(popups(page)).toHaveCount(1);
    await click(page, 'lie_is_wrong', ['Shift']);
    await expect.poll(names(page)).toEqual(['harm_is_wrong', 'lie_is_wrong']);
    await expect(popups(page)).toHaveCount(2);
    await expect.poll(popNames(page)).toEqual(['harm_is_wrong', 'lie_is_wrong']);
    // Each is the theorem's own pop-up: what it is, its proposition and proof as Unilog has them, and its name.
    await expect(popOf(page, 'harm_is_wrong').locator('.badge')).toHaveText('Axiom');
    await expect(popOf(page, 'harm_is_wrong').locator('.fields h3')).toHaveText(['Proposition', 'Name']);
    await expect(popOf(page, 'harm_is_wrong').locator('.fields .formal code').first()).toHaveText(
        '\\X. harms X => wrong X',
    );
    await expect(popOf(page, 'lie_is_wrong').locator('.badge')).toHaveText('∴ Inference');
    await expect(popOf(page, 'lie_is_wrong').locator('.fields .formal code')).toHaveText([
        'wrong answering_the_murderer',
        'lying_is_wrong lie_to_murderer',
        'lie_is_wrong',
    ]);
    // Ctrl, or cmd, does the same.
    await click(page, 'honesty_matters', ['Control']);
    await click(page, 'lie_harms', ['Meta']);
    await expect(popups(page)).toHaveCount(4);
    await expect.poll(popNames(page)).toEqual(['harm_is_wrong', 'honesty_matters', 'lie_harms', 'lie_is_wrong'].sort());
});

test('a pop-up takes the keyboard at once, not from what is gone to next', async ({ page }) => {
    // At once: before any other event, however busy the browser is.
    const focused = (sel: string) =>
        page.evaluate((sel) => {
            const el = document.querySelector<HTMLElement>(sel)!;
            el.focus();
            if (el.closest('.stage')) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            else el.click(); // what Enter does on a button
            return Promise.resolve().then(() => document.activeElement?.id);
        }, sel);
    expect(await focused('#map .map-th')).toBe('side');
    await page.keyboard.press('Escape');
    await page.locator('#maphead [data-tab="cards"]').click();
    expect(await focused('#mapcards .card')).toBe('side');
});

test('with little room, every pop-up is still in the window, which stays where it is', async ({ page }) => {
    await page.evaluate(() => {
        document.addEventListener('scroll', () => (document.body.dataset.scrolled = 'yes'), true);
    });
    await settle(page, 'harm_is_wrong');
    for (const [i, name] of ['harm_is_wrong', 'lie_is_wrong', 'honesty_matters'].entries()) {
        await nodeOf(page, name).focus();
        await page.keyboard.press(i ? 'Shift+Enter' : 'Enter');
        // The last chosen's pop-up has the keyboard before the next is chosen.
        await expect(side(page)).toBeFocused();
        await expect(popups(page)).toHaveCount(i + 1);
    }
    for (const pop of await popups(page).all()) await expect(pop).toBeInViewport({ ratio: 1 });
    // Two frames: a scroll is told of in the next.
    await page.evaluate(() => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))));
    await expect(page.locator('body')).not.toHaveAttribute('data-scrolled');
    expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('the pop-ups stand beside their own theorems, cover none of one another, and follow the graph', async ({
    page,
}) => {
    await settle(page, 'harm_is_wrong');
    // Where there is room for a pop-up on both sides of it: the middle.
    const map = (await page.locator('#map').boundingBox())!;
    const mark = (await nodeOf(page, 'harm_is_wrong').boundingBox())!;
    const from = { x: map.x + (mark.x > map.x + map.width / 2 ? map.width - 20 : 20), y: map.y + map.height - 20 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + map.x + map.width / 2 - mark.x, from.y, { steps: 8 });
    await page.mouse.up();
    await settle(page, 'harm_is_wrong');
    await click(page, 'harm_is_wrong');
    await click(page, 'honesty_matters', ['Shift']);
    await click(page, 'lie_is_wrong', ['Shift']);
    await expect(popups(page)).toHaveCount(3);
    const boxes = async () => {
        const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
        for (const n of ['harm_is_wrong', 'honesty_matters', 'lie_is_wrong']) {
            const b = (await popOf(page, n).boundingBox())!;
            out[n] = { x: b.x, y: b.y, w: b.width, h: b.height };
        }
        return out;
    };
    await expect
        .poll(async () => {
            const b = Object.values(await boxes());
            // No two overlap.
            return b.every((p, i) =>
                b.every(
                    (q, j) => i === j || p.x >= q.x + q.w || q.x >= p.x + p.w || p.y >= q.y + q.h || q.y >= p.y + p.h,
                ),
            );
        })
        .toBe(true);
    // Beside its own theorem and its name: next to their right or left side.
    for (const n of ['harm_is_wrong', 'honesty_matters', 'lie_is_wrong']) {
        const node = (await nodeOf(page, n).boundingBox())!;
        const p = (await popOf(page, n).boundingBox())!;
        const gap = Math.min(Math.abs(p.x - (node.x + node.width)), Math.abs(p.x + p.width - node.x));
        expect(gap, n).toBeLessThan(40);
    }
    // Pan the graph, down, where there is room for them all: every pop-up moves with it.
    const before = await boxes();
    const stage = (await page.locator('#map').boundingBox())!;
    await page.mouse.move(stage.x + 20, stage.y + stage.height - 60);
    await page.mouse.down();
    await page.mouse.move(stage.x + 60, stage.y + stage.height - 20, { steps: 8 });
    await page.mouse.up();
    await expect
        .poll(async () => {
            const after = await boxes();
            return Object.keys(before).every(
                (n) => Math.abs(after[n]!.x - before[n]!.x - 40) <= 1 && Math.abs(after[n]!.y - before[n]!.y - 40) <= 1,
            );
        })
        .toBe(true);
    await expect(popups(page)).toHaveCount(3);
});

test("each pop-up's ×, Edit and More are its own theorem's", async ({ page }) => {
    await click(page, 'harm_is_wrong');
    await click(page, 'honesty_matters', ['Shift']);
    await click(page, 'lie_is_wrong', ['Shift']);
    // More opens in that pop-up alone.
    await popOf(page, 'honesty_matters').locator('details.more summary').click();
    await expect(popOf(page, 'honesty_matters').locator('details.more')).toHaveAttribute('open', '');
    await expect(popOf(page, 'harm_is_wrong').locator('details.more')).not.toHaveAttribute('open', '');
    await expect(popOf(page, 'lie_is_wrong').locator('details.more')).not.toHaveAttribute('open', '');
    // × takes that one out of the selection, and puts its pop-up away.
    await popOf(page, 'honesty_matters').locator('.side-head .x').click();
    await expect.poll(names(page)).toEqual(['harm_is_wrong', 'lie_is_wrong']);
    await expect.poll(popNames(page)).toEqual(['harm_is_wrong', 'lie_is_wrong']);
    // And so does the last clicked's.
    await popOf(page, 'lie_is_wrong').locator('.side-head .x').click();
    await expect.poll(names(page)).toEqual(['harm_is_wrong']);
    await expect(popups(page)).toHaveCount(1);
    // Edit, in the pop-up of a theorem that wasn't clicked last, edits that one.
    await click(page, 'honesty_matters', ['Shift']);
    await popOf(page, 'harm_is_wrong').locator('[data-act="edit"]').click();
    await expect(page.locator('#f-name')).toHaveValue('harm_is_wrong');
    await expect(page.locator('.also-pop:visible')).toHaveCount(0);
});

test('shift and a click on a selected theorem takes it out, down to one', async ({ page }) => {
    await click(page, 'harm_is_wrong');
    await click(page, 'lie_is_wrong', ['Shift']);
    await click(page, 'honesty_matters', ['Shift']);
    await expect(popups(page)).toHaveCount(3);
    await click(page, 'lie_is_wrong', ['Shift']);
    await expect.poll(names(page)).toEqual(['harm_is_wrong', 'honesty_matters']);
    await expect.poll(popNames(page)).toEqual(['harm_is_wrong', 'honesty_matters']);
    await click(page, 'honesty_matters', ['Shift']);
    await expect(popups(page)).toHaveCount(1);
    await expect(side(page).locator('.badge')).toHaveText('Axiom');
    await click(page, 'harm_is_wrong', ['Shift']);
    await expect(selected(page)).toHaveCount(0);
    await expect(popups(page)).toHaveCount(0);
});

test("from several: a plain click, a link to another theorem, and the background's click or Escape", async ({
    page,
}) => {
    await click(page, 'harm_is_wrong');
    await click(page, 'lie_is_wrong', ['Shift']);
    // A plain click on one of several selects it alone, rather than nothing.
    await click(page, 'lie_is_wrong');
    await expect.poll(names(page)).toEqual(['lie_is_wrong']);
    await expect(popups(page)).toHaveCount(1);
    // Shift and a click on the background keeps them; a plain click puts them all away, and so does Escape.
    await click(page, 'harm_is_wrong', ['Shift']);
    const stage = (await page.locator('#map').boundingBox())!;
    await page.keyboard.down('Shift');
    await page.mouse.click(stage.x + 8, stage.y + stage.height - 8);
    await page.keyboard.up('Shift');
    await expect(popups(page)).toHaveCount(2);
    await page.mouse.click(stage.x + 8, stage.y + stage.height - 8);
    await expect(selected(page)).toHaveCount(0);
    await expect(popups(page)).toHaveCount(0);
    await click(page, 'harm_is_wrong');
    await click(page, 'lie_is_wrong', ['Shift']);
    await page.keyboard.press('Escape');
    await expect(selected(page)).toHaveCount(0);
    await expect(popups(page)).toHaveCount(0);
});

test('shift and a drag draws a box, and selects the theorems in it', async ({ page }) => {
    await settle(page, 'harm_is_wrong');
    const boxAround = async (name: string) => {
        const b = (await nodeOf(page, name).locator('i').boundingBox())!;
        const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
        await page.mouse.move(x - 12, y - 12);
        await page.keyboard.down('Shift');
        await page.mouse.down();
        await page.mouse.move(x + 12, y + 12, { steps: 6 });
        await expect(page.locator('#map .map-select:visible')).toHaveCount(1);
        await page.mouse.up();
        await page.keyboard.up('Shift');
    };
    const before = await page.locator('#map .map-world').getAttribute('style');
    await boxAround('harm_is_wrong');
    await expect(page.locator('#map .map-select:visible')).toHaveCount(0);
    await expect.poll(names(page)).toEqual(['harm_is_wrong']);
    // Another one of the same module, that the pop-up isn't over.
    let other = '';
    for (const name of ['lie_is_wrong', 'honesty_matters', 'lie_harms']) {
        const b = (await nodeOf(page, name).locator('i').boundingBox())!;
        const at = [b.x + b.width / 2, b.y + b.height / 2] as const;
        if (await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#map'), at)) other ||= name;
    }
    expect(other, 'the pop-up is over every other theorem').not.toBe('');
    await boxAround(other);
    await expect.poll(names(page)).toEqual(['harm_is_wrong', other].sort());
    await expect(popups(page)).toHaveCount(2);
    // Drawing a box doesn't pan the graph.
    expect(await page.locator('#map .map-world').getAttribute('style')).toBe(before);
});

test('shift and a click selects several cards too, each with its pop-up', async ({ page }) => {
    await page.locator('#maphead [data-tab="cards"]').click();
    const card = (name: string) =>
        page.locator('#mapcards .card[data-box^="t:my-beliefs::"]', {
            has: page.locator('.nm', { hasText: new RegExp(`^${name}$`) }),
        });
    await card('harm_is_wrong').click();
    await card('lie_is_wrong').click({ modifiers: ['Shift'] });
    await expect(page.locator('.card.sel .nm')).toHaveText(['harm_is_wrong', 'lie_is_wrong']);
    await expect(popups(page)).toHaveCount(2);
    // And they stay selected in the graph.
    await page.locator('#maphead [data-tab="map"]').click();
    await expect(selected(page)).toHaveCount(2);
    await expect(popups(page)).toHaveCount(2);
});

test('only theorems of the set being worked in join a selection', async ({ page }) => {
    await click(page, 'harm_is_wrong');
    // kant-vs-mill's own theorem: not in my-beliefs' set.
    await click(page, 'clash', ['Shift']);
    await expect.poll(names(page)).toEqual(['harm_is_wrong']);
    await expect(popups(page)).toHaveCount(1);
});
