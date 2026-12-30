import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: 'test',
    testMatch: '*.spec.ts',
    // Every test makes its own story, so they do not meet; each worker has its own relay port (story.spec.ts).
    fullyParallel: true,
    workers: 4,
    // Five sizes with an axe run at each take longer than the usual 30 seconds on a busy machine.
    timeout: 60_000,
    reporter: [['list']],
    // The same journeys in both shells (ADR-0006 point 5); what only the new one has is in workspace.spec.ts.
    projects: [
        { name: 'workspace' },
        { name: 'classic', testMatch: 'story.spec.ts' },
    ],
    use: { baseURL: 'http://127.0.0.1:5290', browserName: 'chromium' },
    webServer: { command: 'npx vite build && node test/serve.mjs 5290', url: 'http://127.0.0.1:5290/health/ready', reuseExistingServer: false, timeout: 180_000 },
});
