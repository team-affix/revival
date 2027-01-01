import { defineConfig, devices } from '@playwright/test';

// Each checkout tests its own server: with several at work at once, give each a port of its own.
const port = Number(process.env.E2E_PORT ?? 4174);

// Browser tests of the built app: `npm run e2e` builds it, serves it, and drives it in Chromium.
export default defineConfig({
    testDir: 'e2e',
    fullyParallel: true,
    reporter: process.env.CI ? 'github' : 'list',
    use: {
        baseURL: `http://localhost:${port}`,
        trace: 'off',
        // Reduced motion: the graph settles at once, so a test sees where things end up.
        contextOptions: { reducedMotion: 'reduce' },
    },
    projects: [
        {
            name: 'desktop',
            use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
            testIgnore: /(drafts|map-actions)\.spec\.ts/,
        },
        // Packing and rebasing add packages to the test's IPFS node, which every page lists: these run once the
        // others are done, so that what the others count stays the same.
        {
            name: 'node',
            use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
            testMatch: /(drafts|map-actions)\.spec\.ts/,
            dependencies: ['desktop'],
        },
        { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /(layout|footer)\.spec\.ts/ },
        {
            name: 'mid',
            use: { ...devices['Desktop Chrome'], viewport: { width: 1000, height: 800 } },
            testMatch: /layout\.spec\.ts/,
        },
    ],
    webServer: {
        // The preview server, with an IPFS node of its own holding the sample packages when Kubo is installed.
        command: `node e2e/serve.mjs ${port}`,
        port,
        reuseExistingServer: !process.env.CI,
    },
});
