import fs from 'node:fs';
import { expect, test } from '@playwright/test';

test('opening Revival asks nothing of any other site, and has its typefaces', async ({ page, baseURL }) => {
    const outside: string[] = [];
    page.on('request', (r) => {
        const url = new URL(r.url());
        if (/^(https?|wss?):$/.test(url.protocol) && url.origin !== new URL(baseURL!).origin) outside.push(r.url());
    });
    await page.goto('/');
    await expect(page.locator('#link')).not.toHaveAttribute('data-state', 'asking');
    const loaded = await page.evaluate(async () => {
        await Promise.all([document.fonts.load("15px 'Inter'"), document.fonts.load("12px 'JetBrains Mono'")]);
        const names: string[] = [];
        document.fonts.forEach((f) => {
            if (f.status === 'loaded') names.push(f.family.replace(/["']/g, ''));
        });
        return names;
    });
    expect(loaded).toEqual(expect.arrayContaining(['Inter', 'JetBrains Mono']));
    expect(outside).toEqual([]);
});

test('text in a page can run no script and reach no other site', async ({ page }) => {
    await page.goto('/');
    const tried = await page.evaluate(async () => {
        const ran: string[] = [];
        const mark = (what: string) => ran.push(what);
        Object.assign(window, { mark });
        const inline = document.createElement('script');
        inline.textContent = "mark('inline script')";
        document.head.append(inline);
        const holder = document.createElement('div');
        holder.innerHTML = `<img src="nowhere.png" onerror="mark('event handler')">`;
        document.body.append(holder);
        // The policy stops these before anything is sent: each says so in an event.
        const stopped = new Set<string>();
        document.addEventListener('securitypolicyviolation', (e) => stopped.add(e.effectiveDirective));
        const script = document.createElement('script');
        script.src = 'https://elsewhere.invalid/a.js';
        document.head.append(script);
        const picture = document.createElement('img');
        picture.src = 'https://elsewhere.invalid/a.png';
        document.body.append(picture);
        await fetch('https://elsewhere.invalid/').then(
            () => mark('connection'),
            () => undefined,
        );
        await new Promise((r) => setTimeout(r, 300));
        return { ran, stopped: [...stopped] };
    });
    expect(tried.ran).toEqual([]);
    expect(tried.stopped).toEqual(expect.arrayContaining(['script-src-elem', 'img-src', 'connect-src']));
});

test('the typefaces come with their licenses, as those ask', async ({ request }) => {
    const css = fs.readFileSync('src/styles/fonts.css', 'utf8');
    const fonts = [...new Set([...css.matchAll(/@fontsource-variable\/([\w-]+)/g)].map((m) => m[1]!))];
    expect(fonts).toEqual(['inter', 'jetbrains-mono']);
    for (const font of fonts) {
        const sent = await request.get(`/licenses/${font}.txt`);
        // The same text as in the package the typeface comes from, whose version it is.
        expect(await sent.text()).toBe(fs.readFileSync(`node_modules/@fontsource-variable/${font}/LICENSE`, 'utf8'));
    }
});
