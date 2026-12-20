import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const nodeOf = (page: Page, name: string) =>
    page
        .locator('#stage .node')
        .filter({ has: page.locator('text.label', { hasText: new RegExp(`^${name}$`) }) })
        .first();
/**
 * Clicks a theorem, with the mouse where it can be seen. Where the pop-up is over it, as it can be beside the theorem
 * clicked before, it is chosen with the keyboard instead: Enter, with the same keys held.
 */
async function click(page: Page, name: string, modifiers: ('Shift' | 'Control' | 'Meta')[] = []) {
    const body = nodeOf(page, name).locator('.body');
    const b = (await body.boundingBox())!;
    const seen = await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('#stage .node'),
        [b.x + b.width / 2, b.y + b.height / 2],
    );
    if (seen) return body.click({ force: true, modifiers });
    await nodeOf(page, name).focus();
    await page.keyboard.press([...modifiers, 'Enter'].join('+'));
}
/** The theorems lit as selected in the graph. */
const selected = (page: Page) => page.locator('#stage .node.sel text.label');
/** Their names, in order. */
const names = (page: Page) => async () => (await selected(page).allTextContents()).sort();
const side = (page: Page) => page.locator('#side');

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

test('shift and a click selects several theorems, and the pop-up shows each one as Unilog has it', async ({ page }) => {
    await click(page, 'harm_is_wrong');
    await expect(side(page).locator('.badge')).toHaveText('Axiom');
    await click(page, 'lie_is_wrong', ['Shift']);
    await expect.poll(names(page)).toEqual(['harm_is_wrong', 'lie_is_wrong']);
    await expect(side(page).locator('.badge')).toHaveText('2 theorems');
    const items = side(page).locator('.several li');
    await expect(items.locator('.several-head code')).toHaveText(['harm_is_wrong', 'lie_is_wrong']);
    // An axiom has a proposition; an inference a proposition and a proof.
    await expect(items.nth(0).locator('h3')).toHaveText(['Proposition']);
    await expect(items.nth(0).locator('.formal code')).toHaveText(['\\X. harms X => wrong X']);
    await expect(items.nth(1).locator('h3')).toHaveText(['Proposition', 'Proof']);
    await expect(items.nth(1).locator('.formal code')).toHaveText([
        'wrong answering_the_murderer',
        'lying_is_wrong lie_to_murderer',
    ]);
    // Ctrl, or cmd, does the same.
    await click(page, 'honesty_matters', ['Control']);
    await click(page, 'lie_harms', ['Meta']);
    await expect(side(page).locator('.badge')).toHaveText('4 theorems');
});

test('shift and a click on a selected theorem takes it out, down to one', async ({ page }) => {
    await click(page, 'harm_is_wrong');
    await click(page, 'lie_is_wrong', ['Shift']);
    await click(page, 'honesty_matters', ['Shift']);
    await expect(side(page).locator('.badge')).toHaveText('3 theorems');
    await click(page, 'lie_is_wrong', ['Shift']);
    await expect(selected(page)).toHaveCount(2);
    await expect(side(page).locator('.several-head code')).toHaveText(['harm_is_wrong', 'honesty_matters']);
    await click(page, 'honesty_matters', ['Shift']);
    // One left: its own pop-up.
    await expect(side(page).locator('.badge')).toHaveText('Axiom');
    await expect(side(page).locator('.fields .formal code').last()).toHaveText('harm_is_wrong');
    await click(page, 'harm_is_wrong', ['Shift']);
    await expect(selected(page)).toHaveCount(0);
    await expect(side(page)).toBeHidden();
});

test("from several: a plain click, a name in the pop-up, or its ×, and the background's click", async ({ page }) => {
    await click(page, 'harm_is_wrong');
    await click(page, 'lie_is_wrong', ['Shift']);
    await click(page, 'honesty_matters', ['Shift']);
    // × takes one out.
    await side(page).locator('[data-act="unchoose"][data-key$=".lie_is_wrong"]').click();
    await expect(side(page).locator('.several-head code')).toHaveText(['harm_is_wrong', 'honesty_matters']);
    // A name selects that one alone.
    await side(page).locator('.several-head button', { hasText: 'harm_is_wrong' }).click();
    await expect.poll(names(page)).toEqual(['harm_is_wrong']);
    await expect(side(page).locator('.badge')).toHaveText('Axiom');
    // A plain click on one of several selects it alone, rather than nothing.
    await click(page, 'lie_is_wrong', ['Shift']);
    await click(page, 'lie_is_wrong');
    await expect.poll(names(page)).toEqual(['lie_is_wrong']);
    await expect(side(page).locator('.badge')).toHaveText('∴ Inference');
    // Shift and a click on the background keeps them; a plain click puts them all away, and so does Escape.
    await click(page, 'harm_is_wrong', ['Shift']);
    const stage = (await page.locator('#stage').boundingBox())!;
    await page.mouse.click(stage.x + 8, stage.y + stage.height - 8);
    await expect(selected(page)).toHaveCount(0);
    await click(page, 'harm_is_wrong');
    await click(page, 'lie_is_wrong', ['Shift']);
    await page.keyboard.press('Escape');
    await expect(selected(page)).toHaveCount(0);
    await expect(side(page)).toBeHidden();
});

test('shift and a drag draws a box, and selects the theorems in it', async ({ page }) => {
    await settle(page, 'harm_is_wrong');
    const boxAround = async (name: string) => {
        const b = (await nodeOf(page, name).locator('.body').boundingBox())!;
        const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
        await page.mouse.move(x - 12, y - 12);
        await page.keyboard.down('Shift');
        await page.mouse.down();
        await page.mouse.move(x + 12, y + 12, { steps: 6 });
        await expect(page.locator('#stage .select-box')).toHaveCount(1);
        await page.mouse.up();
        await page.keyboard.up('Shift');
    };
    const before = await page.locator('#stage g.viewport').getAttribute('transform');
    await boxAround('harm_is_wrong');
    await expect(page.locator('#stage .select-box')).toHaveCount(0);
    await expect.poll(names(page)).toEqual(['harm_is_wrong']);
    await boxAround('lie_is_wrong');
    await expect(side(page).locator('.badge')).toHaveText('2 theorems');
    await expect.poll(names(page)).toEqual(['harm_is_wrong', 'lie_is_wrong']);
    // Drawing a box doesn't pan the graph.
    expect(await page.locator('#stage g.viewport').getAttribute('transform')).toBe(before);
});

test('shift and a click selects several cards too', async ({ page }) => {
    await page.locator('[data-mode="cards"]').click();
    const card = (name: string) =>
        page.locator('.card', { has: page.locator('.nm', { hasText: new RegExp(`^${name}$`) }) });
    await card('harm_is_wrong').click();
    await card('lie_is_wrong').click({ modifiers: ['Shift'] });
    await expect(page.locator('.card.sel .nm')).toHaveText(['harm_is_wrong', 'lie_is_wrong']);
    await expect(side(page).locator('.badge')).toHaveText('2 theorems');
    // And they stay selected in the graph.
    await page.locator('[data-mode="graph"]').click();
    await expect(selected(page)).toHaveCount(2);
});

test('only theorems of the set being worked in join a selection', async ({ page }) => {
    await click(page, 'harm_is_wrong');
    // kant-vs-mill's own theorem: not in my-beliefs' set.
    await click(page, 'clash', ['Shift']);
    await expect.poll(names(page)).toEqual(['harm_is_wrong']);
    await expect(side(page).locator('.badge')).toHaveText('Axiom');
});
