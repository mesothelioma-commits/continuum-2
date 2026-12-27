import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: 'test',
    testMatch: '*.spec.ts',
    workers: 1,
    reporter: [['list']],
    use: { baseURL: 'http://127.0.0.1:5290', browserName: 'chromium' },
    webServer: { command: 'npx vite build && node test/serve.mjs 5290', url: 'http://127.0.0.1:5290/health/ready', reuseExistingServer: false, timeout: 60_000 },
});
