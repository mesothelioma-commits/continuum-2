import { defineConfig } from '@playwright/test';
export default defineConfig({
    testDir: 'test',
    workers: 1,
    reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
    use: { baseURL: 'http://127.0.0.1:5180', browserName: 'chromium' },
    webServer: { command: 'node server.mjs 5180', url: 'http://127.0.0.1:5180/api/v2/capabilities', reuseExistingServer: false },
});
