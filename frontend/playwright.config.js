import { defineConfig, devices } from '@playwright/test';

/**
 * BTI Platform Playwright Smoke Tests
 *
 * Runs against a live dev or preview server.
 * Start the backend first, then either:
 *   npm run dev            (port 5173, proxied to backend at :8000)
 *   docker compose up      (frontend on port 3000, backend on port 8000)
 *
 * Run all smoke tests:
 *   npm run test:e2e
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: 'list',

  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
    // Give the app extra time on first load (backend cold-start)
    navigationTimeout: 15000,
    actionTimeout: 10000,
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
