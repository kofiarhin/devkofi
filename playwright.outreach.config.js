// @ts-check
// Isolated Playwright run for the Admin → Outreach flows (IDE-262).
// Uses only a local disposable *_e2e database and synthetic Gmail fixtures.
const path = require('path');
const { defineConfig, devices } = require('@playwright/test');

const API_PORT = 5055;
const WEB_PORT = 5175;
const env = {
  MONGO_URI: process.env.OUTREACH_E2E_MONGO_URI || 'mongodb://127.0.0.1:27999/devkofi_outreach_e2e',
  ADMIN_EMAIL: 'e2e-admin@devkofi.test',
  ADMIN_PASSWORD: 'E2E-Synthetic-Pass-2026!',
};
Object.assign(process.env, { OUTREACH_E2E_API: `http://127.0.0.1:${API_PORT}`, OUTREACH_E2E_WEB: `http://127.0.0.1:${WEB_PORT}`, ...env });

const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

module.exports = defineConfig({
  testDir: './e2e/outreach',
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  outputDir: '.tmp/e2e-results',
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: 'on',
    screenshot: 'on',
    launchOptions: { executablePath },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], launchOptions: { executablePath } } },
  ],
  webServer: [
    {
      command: 'node server/server.js',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      env: {
        ...env,
        NODE_ENV: 'development',
        OUTREACH_ADMIN_ENABLED: 'true',
        PORT: String(API_PORT),
        JWT_SECRET: 'synthetic-e2e-jwt-secret',
        // The flows log in once per test across two viewports; keep the limiter on but above that count.
        LOGIN_RATE_LIMIT_MAX: '50',
        IDEAHUB_API_URL: 'http://127.0.0.1:3999',
        CLIENT_URL: `http://127.0.0.1:${WEB_PORT}`,
        OUTREACH_GMAIL_FIXTURE_FILE: path.join(__dirname, 'server/tests/fixtures/gmailThreads.fixture.json'),
      },
    },
    {
      command: `npm --prefix client run dev -- --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      env: { VITE_API_URL: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
