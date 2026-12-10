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
    baseURL: process.env.BASE_URL ?? 'http://localhost:3100',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'unit', testMatch: /unit\/.*\.spec\.ts/ },
    { name: 'chromium', testIgnore: /unit\//, use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', testIgnore: /unit\//, use: { ...devices['Pixel 7'] } },
  ],
  // Tests run their own server on port 3100 against a stand-in Supabase project ("searwise-test"),
  // so they never touch the real database and never clash with `npm run dev` on port 3001.
  // The browser answers every Supabase call with fakes (tests/helpers.ts).
  webServer: process.env.BASE_URL
    ? undefined
    : {
        // CI tests the production build; locally, the dev server.
        command: process.env.CI ? 'npm run build && npm run start -- -p 3100' : 'npm run dev -- -p 3100',
        url: 'http://localhost:3100',
        reuseExistingServer: false,
        timeout: 180_000,
        env: {
          NEXT_PUBLIC_SUPABASE_URL: 'https://searwise-test.supabase.co',
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
          NEXT_DIST_DIR: '.next-test',
          // Stand-ins so the invoice route gets past its setup check; no test ever reaches the AI
          // or the real database (the API test stops at "sign in first").
          ANTHROPIC_API_KEY: 'test-not-a-real-key',
          SUPABASE_SECRET_KEY: 'test-not-a-real-key',
        },
      },
});
