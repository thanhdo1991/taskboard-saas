import { defineConfig } from 'vitest/config';

/**
 * Unit tests only — no database, no network. `tests/**\/*.int.test.ts` runs under
 * `vitest.int.config.ts` and needs a live PostgreSQL (`npm run test:int`).
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    reporters: ['default'],
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      // Never connected to: `env.ts` only needs the variable to be present.
      DATABASE_URL: 'postgresql://ttb:ttb@localhost:5432/ttb',
      ARGON2_MEMORY_KIB: '8192',
      ARGON2_TIME_COST: '2',
      ARGON2_PARALLELISM: '1',
    },
  },
});
