import type { Page } from '@playwright/test';
import { clickInTree, clickTheorem, expect, phone, showList, test, theorem } from './fixtures';

test('fits the window without scrolling sideways', async ({ page }) => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('the pop-up of a module or a package is off its whole box, not only its name', async ({ page }) => {
    test.skip(phone(page), 'on a phone it is a sheet along the bottom');
    await page.setViewportSize({ width: 1440, height: 900 });
    await clickInTree(page, 'Ethics.Core');
    const key = (await page.locator('#maplist .ml-row.on > .ml-go').getAttribute('data-box'))!;
    for (const [box, pop] of [
        [key, '#mside'],
        [`p:${key.slice(2).split('::')[0]}`, '#pside'],
    ] as const) {
        const face = page.locator(`#map [data-act="box-pick"][data-box="${box}"]`);
        if (pop === '#pside') {
            await page.keyboard.press('Escape'); // the module's pop-up may be over it
            await face.click();
        }
        await expect(page.locator(pop)).toBeVisible();
        const whole = page.locator('#map .map-box.sel');
        // Once the map is still.
        await expect
            .poll(async () => {
                const [b, p] = [(await whole.boundingBox())!, (await page.locator(pop).boundingBox())!];
                return Math.max(b.x - p.x - p.width, p.x - b.x - b.width, b.y - p.y - p.height, p.y - b.y - b.height);
            })
            .toBeGreaterThan(5);
    }
});

test('shows what is clicked in a pop-up beside it, inside the window', async ({ page }) => {
    await expect(page.locator('#side')).toBeHidden();
    await settled(page, 'lie_is_wrong');
    await clickTheorem(page, 'lie_is_wrong');
    const pop = page.locator('#side');
    await expect(pop.locator('.badge')).toHaveText('∴ Inference');
    const p = (await pop.boundingBox())!;
    const view = page.viewportSize()!;
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(view.width + 1);
    expect(p.y + p.height).toBeLessThanOrEqual(view.height + 1);
    if (phone(page)) {
        // On a phone: a sheet along the bottom, the screen's width.
        expect(p.width).toBeGreaterThan(view.width - 2);
        expect(p.y + p.height).toBeGreaterThan(view.height - 2);
        return;
    }
    // Next to the theorem: beside it and level with it, or under or over it, and not on it.
    const node = (await page.locator('#map .map-th.sel').first().boundingBox())!;
    const across = Math.max(p.x - (node.x + node.width), node.x - (p.x + p.width));
    const down = Math.max(p.y - (node.y + node.height), node.y - (p.y + p.height));
    expect(Math.max(across, down)).toBeGreaterThanOrEqual(0);
    expect(Math.max(across, down)).toBeLessThan(40);
});

/** Where a theorem is on screen, once the graph has stopped moving. */
async function settled(page: Page, name: string): Promise<number[]> {
    const node = theorem(page, name);
    let last: number[] = [];
    await expect
        .poll(async () => {
            // The theorem's own mark: its name may show, or change sides, when it is clicked.
            const b = (await node.locator('i').boundingBox())!;
            const now = [Math.round(b.x), Math.round(b.y)];
            const same = now.join() === last.join();
            last = now;
            return same;
        })
        .toBe(true);
    return last;
}

test('clicking a theorem leaves the graph where it is', async ({ page }) => {
    const [x0 = 0, y0 = 0] = await settled(page, 'lie_is_wrong');
    await clickTheorem(page, 'lie_is_wrong');
    await expect(page.locator('#side .badge')).toHaveText('∴ Inference');
    await page.waitForTimeout(800);
    const [x = 0, y = 0] = await settled(page, 'lie_is_wrong');
    expect(Math.abs(x - x0)).toBeLessThanOrEqual(3);
    expect(Math.abs(y - y0)).toBeLessThanOrEqual(3);
});

test('the pop-up follows what it is about when the graph moves', async ({ page }) => {
    test.skip(phone(page), 'On a phone the pop-up is a sheet along the bottom.');
    // Moves the map by dragging it, from where there is nothing else to drag.
    const pan = async (x: number, y: number) => {
        await settled(page, 'lie_is_wrong');
        const from = await page.evaluate(() => {
            const r = document.querySelector('#map')!.getBoundingClientRect();
            for (let y = r.bottom - 10; y > r.top; y -= 20)
                for (let x = r.right - 10; x > r.left; x -= 20) {
                    const on = document.elementFromPoint(x, y);
                    if (on?.closest('#map') && !on.closest('[data-box], .legend, .map-note')) return [x, y] as const;
                }
            throw new Error('nothing but things on the map');
        });
        await page.mouse.move(...from);
        await page.mouse.down();
        await page.mouse.move(from[0] + x, from[1] + y, { steps: 8 });
        await page.mouse.up();
        await settled(page, 'lie_is_wrong');
    };
    // First to the top left, where there is room for its pop-up on a narrow window too, wherever that goes.
    const [x = 0, y = 0] = await settled(page, 'lie_is_wrong');
    const map = (await page.locator('#map').boundingBox())!;
    await pan(map.x + 260 - x, map.y + 75 - y);
    await clickTheorem(page, 'lie_is_wrong');
    const pop = page.locator('#side');
    await expect(pop).toBeVisible();
    const before = (await pop.boundingBox())!;
    await pan(-60, -40);
    await expect
        .poll(async () => {
            const after = (await pop.boundingBox())!;
            // Within a pixel: the pop-up is placed on whole pixels.
            return Math.abs(after.x - before.x + 60) <= 1 && Math.abs(after.y - before.y + 40) <= 1;
        })
        .toBe(true);
});

test('opens a form beside what was right-clicked', async ({ page }) => {
    test.skip(phone(page), 'On a phone the pop-up is a sheet along the bottom.');
    await page.locator('#maplist [data-box="p:my-beliefs"]').first().click({ button: 'right' });
    const column = (await page.locator('#maplist').boundingBox())!;
    await page.locator('#menu [data-act="create-module"]').click();
    const p = (await page.locator('#side').boundingBox())!;
    expect(p.x).toBeGreaterThanOrEqual(column.x + column.width);
    expect(p.x - (column.x + column.width)).toBeLessThan(40);
});

test('Escape puts the pop-up away, and so does a click on the background', async ({ page }) => {
    await clickTheorem(page, 'lie_is_wrong');
    await expect(page.locator('#side')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#side')).toBeHidden();
    await clickTheorem(page, 'lie_is_wrong');
    await expect(page.locator('#side')).toBeVisible();
    // Somewhere with nothing of the map: on a phone, a package can be in any corner.
    const nothing = await page.locator('#map').evaluate((map) => {
        const { left, top, width } = map.getBoundingClientRect();
        for (let y = 5; y < 200; y += 10)
            for (let x = 5; x < width; x += 10)
                if (document.elementFromPoint(left + x, top + y) === map) return { x, y };
        return null;
    });
    await page.locator('#map').click({ position: nothing! });
    await expect(page.locator('#side')).toBeHidden();
});

test('the header, the left column and the footer start at the same left edge', async ({ page }) => {
    test.skip(page.viewportSize()!.width <= 860, 'On narrower windows the left column is a row.');
    await page.setViewportSize({ width: 1900, height: 1000 }); // wide, where they would drift apart
    const left = async (what: string) => (await page.locator(what).first().boundingBox())!.x;
    const column = (await left('#maplist button.ml-fold')) + 9; // where its chevron is drawn
    expect(Math.abs((await left('.brand .mark')) + 2 - column)).toBeLessThanOrEqual(1);
    expect(Math.abs((await left('#link')) - column)).toBeLessThanOrEqual(1);
});

test('the left column goes to what is clicked in it', async ({ page }) => {
    const set = page.locator('#maplist .ml-p', { hasText: 'kant-vs-mill' });
    await showList(page);
    await set.locator('> .ml-go').click();
    await expect(page.locator('#mapview')).toBeVisible();
    await expect(page.locator('#pside h2')).toHaveText('kant-vs-mill');
    await showList(page);
    await expect(set).toHaveClass(/cur/);
    await clickInTree(page, 'Debate.Clash');
    await expect(page.locator('#map')).toBeVisible();
    await expect(page.locator('#mside h2')).toHaveText('Debate.Clash');
});

test('the arrow keys go through what a search finds; Enter goes into its pop-up, and Escape back out', async ({
    page,
}) => {
    const found = page.locator('#results button');
    await page.locator('#q').click();
    await page.fill('#q', 'lie');
    await page.keyboard.press('ArrowDown');
    await expect(found.nth(0)).toHaveClass(/at/);
    await page.keyboard.press('ArrowDown');
    await expect(found.nth(1)).toHaveClass(/at/);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(found.last()).toHaveClass(/at/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const key = (await found.nth(1).getAttribute('data-key'))!;
    await page.keyboard.press('Enter');
    await expect(page.locator('#side')).toBeFocused();
    await expect(page.locator('#side')).toContainText(key.split('.').pop()!);
    await page.keyboard.press('Escape');
    await expect(page.locator('#side')).toBeHidden();
    await expect(page.locator(`#map .map-th[data-box$="::${key}"]`)).toBeFocused();
    // From the graph too.
    const node = page.locator('#map .map-th').first();
    await node.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#side')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(node).toBeFocused();
});

test('the pop-up covers less of what a theorem rests on, given room on both sides', async ({ page }) => {
    test.skip(phone(page), 'On a phone the pop-up is a sheet along the bottom.');
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.locator('#map').dblclick({ position: { x: 5, y: 5 } });
    // One with things lit on some sides of it and not on others.
    await settled(page, 'Clash.lie_is_wrong');
    await clickTheorem(page, 'Clash.lie_is_wrong');
    await expect(page.locator('#side')).toBeVisible();
    // How many of the things lit with it are under the pop-up, and how many would be in each place next to the theorem.
    const [covered, others] = await page.evaluate(() => {
        const p = document.querySelector('#side')!.getBoundingClientRect();
        const n = document.querySelector('#map .map-th.sel')!.getBoundingClientRect();
        const at = (left: number, top: number) =>
            Array.from(document.querySelectorAll('#map :is(.map-th, .map-box:not(.open)):not(.dim, .sel)')).filter(
                (e) => {
                    const b = e.getBoundingClientRect();
                    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
                    return x > left && x < left + p.width && y > top && y < top + p.height;
                },
            ).length;
        const mid = n.left + n.width / 2 - p.width / 2;
        // A place that isn't all in the map is none.
        const m = document.querySelector('#map')!.getBoundingClientRect();
        const fits = ([left, top]: number[]) =>
            left! >= m.left && left! + p.width <= m.right && top! >= m.top && top! + p.height <= m.bottom;
        return [
            at(p.left, p.top),
            [
                [n.left - 14 - p.width, p.top],
                [n.right + 14, n.top - 10],
                [mid, n.bottom + 14],
                [mid, n.top - 14 - p.height],
            ]
                .filter(fits)
                .map(([left, top]) => at(left!, top!)),
        ] as const;
    });
    expect(covered).toBe(Math.min(...others));
    expect(covered).toBeLessThan(Math.max(...others));
});
