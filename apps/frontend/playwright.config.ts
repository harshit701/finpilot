import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke test (QA re-test 19 Dec, recommendation 1). It drives the
 * built app the way a person would: the production frontend from
 * `vite preview`, which forwards /api to the built backend, exactly as Vercel
 * forwards it to Render.
 *
 * In CI the smoke job builds both apps and migrates a fresh database first.
 * Locally: build both apps, migrate a database whose name ends in _test, set
 * the backend env, then `npx playwright test`. A server already running on
 * port 3000 or 4173 is reused.
 */
const API_PORT = 3000;
const WEB_PORT = 4173;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'node dist/src/main.js',
      cwd: '../backend',
      url: `http://localhost:${API_PORT}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { PORT: String(API_PORT) },
      stdout: 'pipe',
    },
    {
      command: `npx vite preview --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
    },
  ],
});
