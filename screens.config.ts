import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * Retakes the homepage screenshots in public/screens from the real app with example data:
 *   npx playwright test -c screens.config.ts
 * Not part of the test run (it writes files). Uses the same stand-in server as the tests.
 */
export default defineConfig({
  ...base,
  testDir: './scripts',
  testMatch: /screens\.spec\.ts/,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  projects: [
    {
      name: 'screens',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.PW_CHROMIUM ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } } : {}),
      },
    },
  ],
});
