import { defineConfig, devices } from '@playwright/test';

// Browser tests of the built app: `npm run e2e` builds it, serves it, and drives it in Chromium.
export default defineConfig({
    testDir: 'e2e',
    fullyParallel: true,
    reporter: process.env.CI ? 'github' : 'list',
    use: {
        baseURL: 'http://localhost:4174',
        trace: 'off',
        // Reduced motion: the graph settles at once, so a test sees where things end up.
        contextOptions: { reducedMotion: 'reduce' },
    },
    projects: [
        { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } } },
        { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /layout\.spec\.ts/ },
        {
            name: 'mid',
            use: { ...devices['Desktop Chrome'], viewport: { width: 1000, height: 800 } },
            testMatch: /layout\.spec\.ts/,
        },
    ],
    webServer: {
        command: 'npx vite preview --port 4174 --strictPort',
        port: 4174,
        reuseExistingServer: !process.env.CI,
    },
});
