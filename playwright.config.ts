import { defineConfig, devices } from '@playwright/test';

// The browser suite runs against the real app and a real database: the CI job starts Postgres,
// seeds it, then lets Playwright drive the page a customer and the salon see.
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['json', { outputFile: 'playwright-report.json' }]] : 'list',
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3115',
    trace: 'retain-on-failure',
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        // Its own server on its own port: the browser suite must not share the write rate limiter
        // with the API suite that ran before it, or a legitimate booking is refused with a 429.
        command: 'node server.js',
        url: 'http://127.0.0.1:3115/api/health',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
        env: { PORT: '3115', THROTTLE_LIMIT: '200', ORDER_THROTTLE_LIMIT: '50' },
      },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
