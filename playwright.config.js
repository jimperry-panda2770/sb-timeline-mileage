'use strict';
// Real-browser tests, in Chromium: the engine inside Chrome and Edge, and the only one our apps support.
// Run with: npm run test:browser
const { defineConfig, devices } = require('@playwright/test');

const timezoneId = 'America/New_York';
process.env.TZ = timezoneId; // the tests and the browser have to agree on the time, also on GitHub's computers

module.exports = defineConfig({
  testDir: 'tests/browser',
  testMatch: '*.spec.js',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0, // a test that only passes sometimes is a problem to fix, not to hide
  timeout: 45_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }], ['github']] : [['list']],
  use: { trace: 'retain-on-failure', locale: 'en-US', timezoneId },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // A phone's size, with touch. Drawn with fewer pixels than a real phone has, because GitHub's computers have no graphics chip. Sizes and layout stay the same.
    { name: 'phone', use: { ...devices['Pixel 7'], deviceScaleFactor: 1 } }
  ]
});
