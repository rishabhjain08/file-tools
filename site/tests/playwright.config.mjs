// Network audit for the built site. Run from the repo root after a build:
//   npx --prefix site playwright test --config site/tests/playwright.config.mjs
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './audit',
  outputDir: '../test-results/playwright',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: process.env.CI ? 2 : 3,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: '../test-results/audit-report.json' }]],
  use: {
    browserName: 'chromium',
    acceptDownloads: true,
    trace: 'off',
    viewport: { width: 1280, height: 900 },
  },
});
