// SPDX-License-Identifier: GPL-2.0-only
// Browser tests: serve the folder, open each tab, solve its challenge by clicking.
// CI installs Playwright's Chromium. Locally, set CHROME_PATH to use an installed Chrome instead.
// SITE_DIR serves another folder instead of the source, such as the stamped copy that is deployed:
//   node scripts/build-site.mjs _site test && SITE_DIR=_site npx playwright test
import { defineConfig } from '@playwright/test';

const siteDir = process.env.SITE_DIR || '.';

export default defineConfig({
  testDir: 'tests/browser',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173/',
    viewport: { width: 1280, height: 900 },
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: {
    command: `python3 -m http.server 4173 --bind 127.0.0.1 --directory ${JSON.stringify(siteDir)}`,
    url: 'http://127.0.0.1:4173/index.html',
    reuseExistingServer: !process.env.CI,
    stdout: 'ignore',
    stderr: 'ignore',
  },
});
