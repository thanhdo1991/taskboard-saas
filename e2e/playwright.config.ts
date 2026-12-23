import { defineConfig, devices } from '@playwright/test';

/**
 * T-41 — one worker because all specs share the single Postgres database; `webServer` boots
 * both the Fastify API and the Vite web client against `DATABASE_URL`.
 * Run `npm run db:migrate` and `npm run db:seed` before `npm run test:e2e`.
 */
export const API_ORIGIN = process.env.E2E_API_URL ?? 'http://localhost:3001';
export const WEB_ORIGIN = process.env.E2E_WEB_URL ?? 'http://localhost:5173';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_ORIGIN,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    locale: 'en-US',
    timezoneId: 'UTC',
    ...devices['Desktop Chrome'],
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run dev:api',
      cwd: '..',
      url: `${API_ORIGIN}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        DATABASE_URL:
          process.env.DATABASE_URL ?? 'postgresql://ttb:ttb@localhost:5432/ttb',
        WEB_ORIGIN,
        COOKIE_SECURE: 'false',
        // Every spec seeds a fresh user via /auth/signup; the production 10/min per-IP cap
        // trips on a full E2E run (and 3x determinism runs), so relax it for the E2E API only.
        RATE_LIMIT_AUTH_PER_MIN: '100',
      },
    },
    {
      command: 'npm run dev:web',
      cwd: '..',
      url: WEB_ORIGIN,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { VITE_DEV_API_TARGET: API_ORIGIN },
    },
  ],
});
