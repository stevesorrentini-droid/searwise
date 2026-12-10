import { defineConfig, devices } from '@playwright/test';

/**
 * Same setup as Shakewise: `unit` runs the costing engine with no browser,
 * `chromium` runs the screens against a local dev server (or BASE_URL).
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'unit', testMatch: /unit\/.*\.spec\.ts/ },
    { name: 'chromium', testIgnore: /unit\//, use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', testIgnore: /unit\//, use: { ...devices['Pixel 7'] } },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        // CI tests the production build (the workflow runs `npm run build` first); locally, the dev server.
        command: process.env.CI ? 'npm run start' : 'npm run dev',
        url: 'http://localhost:3000',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
