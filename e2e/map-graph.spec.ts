import { expect, test as base, type Page } from '@playwright/test';
// @ts-expect-error a script, without types
import { hasKubo } from '../scripts/kubo.mjs';
import { openDrafts, ownRevival } from './fixtures';

// The map itself, on the one page: its boxes open where they are, and what is picked stands out.

const test = base.extend({
    page: async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto('/');
        await expect(page.locator('#map .map-world')).toBeAttached();
        await openDrafts(page);
        await expect(box(page, 'p:my-beliefs')).toBeVisible();
        await expect(box(page, 'p:kant-vs-mill')).toBeVisible();
        await use(page);
        expect(errors, 'errors in the page').toEqual([]);
    },
});
/** Presses a button with these data- attributes, as any part of the page may have one. */
const act = (page: Page, data: Record<string, string>) =>
    page.evaluate((data) => {
        const b = document.createElement('button');
        Object.assign(b.dataset, data);
        document.body.append(b);
        b.click();
        b.remove();
    }, data);
const box = (page: Page, key: string) => page.locator(`#map .map-box[data-key="${key}"]`);
const theorem = (page: Page, name: string) => page.locator(`#map .map-th[data-box="t:my-beliefs::${name}"]`);
const toggle = (page: Page, key: string) => box(page, key).locator('> .map-head .map-toggle');
const face = (page: Page, key: string) => box(page, key).locator('> .map-head .map-face');
const closeAll = (page: Page) => act(page, { act: 'collapse-all' });
/** Where every package is, on the screen. */
const places = (page: Page) =>
    page.locator('#map .a-package').evaluateAll((els) =>
        els.map((e) => {
            const { x, y, width, height } = e.getBoundingClientRect();
            const { dataset, style } = e as HTMLElement;
            return { key: dataset.key!, middle: style.transform, x, y, r: x + width, b: y + height };
        }),
    );

test('a box opens and closes where it is, and nothing is ever over anything', async ({ page }) => {
    await closeAll(page);
    await expect(page.locator('#map .map-th')).toHaveCount(0);
    const shut = await places(page);
    expect(shut.length).toBeGreaterThan(5);
    await toggle(page, 'p:my-beliefs').click();
    await expect(toggle(page, 'p:my-beliefs')).toHaveAttribute('aria-expanded', 'true');
    await expect(box(page, 'm:my-beliefs::Beliefs')).toBeVisible();
    const open = await places(page);
    const at = (ps: typeof shut, key: string) => ps.find((p) => p.key === key)!;
    expect(at(open, 'p:my-beliefs').middle).toBe(at(shut, 'p:my-beliefs').middle);
    for (const [i, a] of open.entries())
        for (const b of open.slice(i + 1))
            expect(a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b, `${a.key} over ${b.key}`).toBe(false);
    // What is in it opens in it, and the keyboard is still on its button.
    await toggle(page, 'm:my-beliefs::Beliefs').click();
    await expect(toggle(page, 'm:my-beliefs::Beliefs')).toBeFocused();
    await expect(theorem(page, 'Beliefs.lie_is_wrong')).toBeVisible();
    await toggle(page, 'p:my-beliefs').click();
    await expect(page.locator('#map .map-th')).toHaveCount(0);
    for (const p of await places(page)) {
        expect(p.x).toBeCloseTo(at(shut, p.key).x, 0);
        expect(p.y).toBeCloseTo(at(shut, p.key).y, 0);
    }
});

test('what is opened comes near enough to read, and the view goes back once it is closed', async ({ page }) => {
    await closeAll(page);
    // From as far off as the view goes.
    const r = (await page.locator('#map').boundingBox())!;
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 200);
    const world = page.locator('#map .map-world');
    const was = (await world.getAttribute('style'))!;
    const name = theorem(page, 'Trolley.killing_is_wrong').locator('span');
    for (const key of ['p:my-beliefs', 'm:my-beliefs::Trolley'])
        await toggle(page, key).evaluate((b: HTMLElement) => b.click());
    await expect(name).toBeInViewport({ ratio: 1 });
    // Its letters are 11 pixels or more.
    const scale = await name.evaluate((e: HTMLElement) => e.getBoundingClientRect().width / e.offsetWidth);
    expect(scale * 11.5).toBeGreaterThanOrEqual(11);
    await toggle(page, 'p:my-beliefs').click();
    await expect(world).toHaveAttribute('style', was);
});

test('what is picked stands out with what it rests on, until nothing is picked', async ({ page }) => {
    await theorem(page, 'Beliefs.lie_harms').click();
    await expect(theorem(page, 'Beliefs.lie_harms')).toHaveClass(/\bsel\b/);
    await expect(theorem(page, 'Beliefs.honesty_matters')).not.toHaveClass(/\bdim\b/);
    await expect(theorem(page, 'Beliefs.harm_is_wrong')).toHaveClass(/\bdim\b/);
    await expect(page.locator('#map .map-line.hl').last()).toHaveAttribute('d', /^M/);
    await expect(page.locator('#side')).toContainText('lie_harms');
    const r = (await page.locator('#map').boundingBox())!;
    await page.mouse.click(r.x + r.width - 12, r.y + r.height - 12);
    await expect(page.locator('#map .dim:is(.map-box, .map-th)')).toHaveCount(0);
    await expect(page.locator('#side')).toBeHidden();
});

test('one module picked everywhere lights its boxes, and no arrow from what has faded', async ({ page }) => {
    // A proof in kant-vs-mill, which fades, uses what is in it.
    await act(page, { act: 'everywhere', module: 'Ethics.Core' });
    await expect(page.locator('#map .map-box.held').first()).toBeVisible();
    await expect(page.locator('#map .map-line.box.dim')).toHaveAttribute('d', /^M/);
    for (const line of await page.locator('#map .map-line.hl').all()) await expect(line).toHaveAttribute('d', '');
});

test('a click counts even if the map is drawn again while the button is down', async ({ page }) => {
    const at = (await theorem(page, 'Beliefs.lie_harms').boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + 14);
    await page.mouse.down();
    await toggle(page, 'p:kant-vs-mill').evaluate((b: HTMLElement) => b.click());
    await expect(toggle(page, 'p:kant-vs-mill')).toHaveAttribute('aria-expanded', 'false');
    await page.mouse.up();
    await expect(theorem(page, 'Beliefs.lie_harms')).toHaveClass(/\bsel\b/);
});

test('moving and zooming the map picks and opens nothing; two clicks on a box open it', async ({ page }) => {
    await closeAll(page);
    const name = face(page, 'p:kant-vs-mill');
    const was = (await name.boundingBox())!;
    await page.mouse.move(was.x + 20, was.y + 20);
    await page.mouse.down();
    await page.mouse.move(was.x + 90, was.y + 60, { steps: 4 });
    await page.mouse.up();
    const now = (await name.boundingBox())!;
    expect(now.x - was.x).toBeCloseTo(70, 0);
    expect(now.y - was.y).toBeCloseTo(40, 0);
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100);
    await expect.poll(async () => (await name.boundingBox())!.width).toBeGreaterThan(now.width * 1.5);
    await expect(page.locator('#map .map-box.open, #map .map-box.sel')).toHaveCount(0);
    await name.dblclick();
    await expect(box(page, 'p:kant-vs-mill')).toHaveClass(/\bopen\b/);
});

test('a circle goes where it is dragged, what is linked to it comes along, and it stays there', async ({ page }) => {
    await closeAll(page);
    const spotOf = async (key: string) => {
        const [x, y] = (await box(page, key).evaluate((e: HTMLElement) => e.style.transform))
            .match(/-?[\d.]+(?=px)/g)!
            .map(Number);
        return { x: x!, y: y! };
    };
    const drag = async (key: string, x: number, y: number) => {
        const r = (await face(page, key).boundingBox())!;
        const from = { x: r.x + r.width / 2, y: r.y + 12 };
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + x, from.y + y, { steps: 6 });
        await page.mouse.up();
    };
    const linked = (
        await page.locator('#map .a-package').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key!))
    ).filter((k) => k !== 'p:my-beliefs');
    const was = await spotOf('p:my-beliefs');
    const before = await Promise.all(linked.map(spotOf));
    await drag('p:my-beliefs', -90, 60);
    const now = await spotOf('p:my-beliefs');
    expect(now.x).toBeLessThan(was.x - 60);
    expect(now.y).toBeGreaterThan(was.y + 40);
    const after = await Promise.all(linked.map(spotOf));
    expect(after.some((p, i) => p.x < before[i]!.x - 15 && p.y > before[i]!.y + 10)).toBe(true);
    await expect(page.locator('#map .sel, #map .map-box.open')).toHaveCount(0);

    await toggle(page, 'p:my-beliefs').click();
    await expect(face(page, 'm:my-beliefs::Trolley')).toBeInViewport();
    const module = await spotOf('m:my-beliefs::Trolley');
    await drag('m:my-beliefs::Trolley', 50, 40);
    await expect
        .poll(async () => JSON.stringify(await spotOf('m:my-beliefs::Trolley')))
        .not.toBe(JSON.stringify(module));
    await expect(page.locator('#map .sel')).toHaveCount(0);

    await page.reload();
    await expect(box(page, 'p:my-beliefs')).toBeVisible();
    await expect.poll(() => spotOf('p:my-beliefs')).toEqual({ x: Math.round(now.x), y: Math.round(now.y) });
});

test('a right-click, a long press and the Menu key say what they are on', async ({ page }) => {
    const menu = page.locator('#menu');
    const shut = async () => {
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
    };
    await theorem(page, 'Beliefs.lie_harms').click({ button: 'right' });
    await expect(menu).toBeVisible();
    await expect(page.locator('#map .sel')).toHaveCount(0);
    await shut();
    // Inside a module, where there is nothing: both can be created there.
    const blob = (await box(page, 'm:my-beliefs::Beliefs').boundingBox())!;
    await page.mouse.click(blob.x + blob.width / 2, blob.y + blob.height - 4, { button: 'right' });
    await expect(menu).toContainText('Create theorem under this');
    await expect(menu).toContainText('Create module under this');
    await shut();
    await face(page, 'p:my-beliefs').focus();
    await page.keyboard.press('Shift+F10');
    await expect(menu).toContainText('Create module under this');
    await expect(menu).not.toContainText('Create theorem under this');
    await shut();
    await expect(face(page, 'p:my-beliefs')).toBeFocused();
    // A finger that stays, on nothing.
    const r = (await page.locator('#map').boundingBox())!;
    const finger = {
        pointerId: 7,
        pointerType: 'touch',
        bubbles: true,
        clientX: r.x + r.width - 12,
        clientY: r.y + 12,
    };
    await page.locator('#map').dispatchEvent('pointerdown', finger);
    await expect(menu).toContainText('New draft');
    await page.locator('#map').dispatchEvent('pointerup', finger);
    await expect(menu).toBeVisible();
});

test('a box drawn with Shift picks the theorems in it, and Shift and a click adds one', async ({ page }) => {
    const [a, b] = await Promise.all(
        ['Beliefs.lie_harms', 'Beliefs.honesty_matters'].map((n) => theorem(page, n).boundingBox()),
    );
    await page.keyboard.down('Shift');
    await page.mouse.move(Math.min(a!.x, b!.x) - 4, Math.min(a!.y, b!.y) - 4);
    await page.mouse.down();
    await page.mouse.move(Math.max(a!.x + a!.width, b!.x + b!.width), Math.max(a!.y, b!.y) + 30, { steps: 4 });
    await expect(page.locator('#map .map-select')).toBeVisible();
    await page.mouse.up();
    await expect(page.locator('#map .map-select')).toBeHidden();
    await expect(page.locator('#map .map-th.sel')).toHaveCount(2);
    await theorem(page, 'Beliefs.harm_is_wrong').evaluate((e) =>
        e.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })),
    );
    await expect(page.locator('#map .map-th.sel')).toHaveCount(3);
    await page.keyboard.up('Shift');
});

test('the arrow keys open a box, go into it, and out again', async ({ page }) => {
    await closeAll(page);
    await face(page, 'p:my-beliefs').focus();
    await page.keyboard.press('ArrowRight');
    await expect(box(page, 'p:my-beliefs')).toHaveClass(/\bopen\b/);
    await expect(face(page, 'p:my-beliefs')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    const beliefs = face(page, 'm:my-beliefs::Beliefs');
    await expect(beliefs).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#map .map-th:focus')).toHaveCount(1);
    await page.keyboard.press('ArrowLeft');
    await expect(beliefs).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(box(page, 'm:my-beliefs::Beliefs')).not.toHaveClass(/\bopen\b/);
});

test('Enter on a theorem goes into its pop-up, and Escape back to it', async ({ page }) => {
    await theorem(page, 'Beliefs.lie_harms').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#side:focus, #side :focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#side')).toBeHidden();
    await expect(theorem(page, 'Beliefs.lie_harms')).toBeFocused();
});

for (const held of ['Shift', 'Control', 'Meta'])
    test(`${held} and Enter adds a theorem and goes into its pop-up; a miss with it held drops none`, async ({
        page,
    }) => {
        await theorem(page, 'Beliefs.harm_is_wrong').click();
        await theorem(page, 'Beliefs.lie_harms').focus();
        await page.keyboard.press(`${held}+Enter`);
        await expect(page.locator('#map .map-th.sel')).toHaveCount(2);
        await expect(page.locator('#side:focus, #side :focus')).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(theorem(page, 'Beliefs.lie_harms')).toBeFocused();
        await theorem(page, 'Beliefs.lie_harms').click();
        const r = (await page.locator('#map').boundingBox())!;
        await page.keyboard.down(held);
        await page.mouse.click(r.x + r.width - 12, r.y + r.height - 12);
        await page.keyboard.up(held);
        await expect(page.locator('#map .map-th.sel')).toHaveCount(1);
    });

test('the pointer on a theorem says what it means, and the legend what its mark is', async ({ page }) => {
    await theorem(page, 'Beliefs.lie_harms').hover();
    await expect(page.locator('#tip')).toContainText('Beliefs.lie_harms');
    await expect(page.locator('#map .map-legend')).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page.locator('#tip')).toBeHidden();
    await closeAll(page);
    await expect(page.locator('#map .map-legend').getByText('Axiom')).toBeHidden();
});

test('on a phone, what is picked is above its pop-up', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 839 });
    await expect(theorem(page, 'Beliefs.lie_harms')).toBeVisible();
    await theorem(page, 'Trolley.pulling_the_lever_is_wrong').evaluate((b: HTMLElement) => b.click());
    await expect(page.locator('#side')).toBeVisible();
    const top = (await page.locator('#side').boundingBox())!.y;
    await expect
        .poll(async () => {
            const r = (await theorem(page, 'Trolley.pulling_the_lever_is_wrong').boundingBox())!;
            return r.y > 0 && r.y + r.height <= top;
        })
        .toBe(true);
});

base(
    'a package that is not pinned glows, and still does once nobody has it, as a circle that says so',
    async ({ page }) => {
        base.skip(!hasKubo(), 'needs Kubo');
        const own = await ownRevival();
        try {
            const core = await own.pack({ 'Core.ul': 'a : p x;\n' }, [], false);
            const top = await own.pack({ 'Top.ul': 'import Core;\nb : p y;\n' }, [core]);
            await page.goto(own.url);
            const [c, t] = [box(page, `p:${core}`), box(page, `p:${top}`)];
            const count = c.locator('.map-count');
            await expect(count).toHaveText('1');
            // A glow, and none round what is pinned.
            await expect(count).toHaveCSS('box-shadow', /px/);
            await expect(t.locator('.map-count')).toHaveCSS('box-shadow', 'none');
            const legend = page.locator('#map .map-legend');
            await expect(legend.getByText('Not pinned')).toBeVisible();
            await expect(legend.getByText('Unavailable')).toBeHidden();
            await toggle(page, `p:${core}`).click();
            await expect(page.locator('#map .map-halo:not([r="0"])')).toHaveCount(1);

            own.remove(core);
            await page.reload();
            await expect(count).toHaveText('?', { timeout: 20_000 });
            await expect(count).toHaveCSS('box-shadow', /px/);
            await expect(face(page, `p:${core}`)).toContainText('could not be located');
            await expect(toggle(page, `p:${core}`)).toHaveCount(0);
            await expect(t).toContainText('is unavailable');
            await expect(legend.getByText('Unavailable')).toBeVisible();
            await expect(page.locator('#map .map-line.box:not(.dim):not(.hl)')).toHaveAttribute('d', /^M/);
            await face(page, `p:${core}`).dblclick();
            await expect(c).not.toHaveClass(/\bopen\b/);
        } finally {
            await own.stop();
        }
    },
);

base('what is opened leaves every name in the window, while there is room for the whole map', async ({ page }) => {
    base.skip(!hasKubo(), 'needs Kubo');
    const own = await ownRevival();
    try {
        const axioms = (n: number, of: string) =>
            Array.from({ length: n }, (_, i) => `a${i} : ${of} x${i};\n`).join('');
        const core = await own.pack({ 'Ethics/Core.ul': axioms(6, 'core') }, [], false);
        const duty = await own.pack({ 'Ethics/Duty.ul': axioms(13, 'duty') }, [core]);
        const logic = await own.pack({ 'Logic.ul': axioms(24, 'logic') }, [duty], false);
        await own.pack({ 'Mill.ul': axioms(12, 'mill') }, [logic, duty]);
        await own.pack({ 'Numbers.ul': axioms(17, 'numbers') }, [logic]);
        own.remove(core); // "could not be located" is wider than its name
        await page.goto(own.url);
        await expect(page.locator('#map .a-package')).toHaveCount(5);
        await expect(face(page, `p:${core}`)).toContainText('could not be located');
        await toggle(page, `p:${logic}`).click();
        await expect(box(page, `p:${logic}`)).toHaveClass(/\bopen\b/);
        const cut = () =>
            page.locator('#map').evaluate((map) => {
                const w = map.getBoundingClientRect();
                return Array.from(map.querySelectorAll('.a-package > .map-head .map-who > *'))
                    .filter((e) => {
                        const r = e.getBoundingClientRect();
                        return r.left < w.left || r.right > w.right || r.top < w.top || r.bottom > w.bottom;
                    })
                    .map((e) => e.textContent);
            });
        await expect.poll(cut).toEqual([]);
    } finally {
        await own.stop();
    }
});
