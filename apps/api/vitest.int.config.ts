import { defineConfig } from 'vitest/config';

const TEST_DATABASE_URL =
  process.env.DATABASE_URL_TEST ?? 'postgresql://ttb:ttb@localhost:5432/ttb_test';

/**
 * Integration tests: `fastify.inject()` against a real PostgreSQL test database.
 * `fileParallelism: false` + a forked pool makes `truncateAll()` between files safe.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.int.test.ts'],
    pool: 'forks',
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    reporters: ['default'],
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: TEST_DATABASE_URL,
      DATABASE_URL_TEST: TEST_DATABASE_URL,
      WEB_ORIGIN: 'http://localhost:5173',
      COOKIE_SECURE: 'false',
      // Keep the KDF cheap so the suite stays fast; production params come from .env.
      ARGON2_MEMORY_KIB: '8192',
      ARGON2_TIME_COST: '2',
      ARGON2_PARALLELISM: '1',
    },
  },
});
