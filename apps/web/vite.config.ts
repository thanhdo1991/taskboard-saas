/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Dev proxy: every `/api/*` request is forwarded to the Fastify server on :3001 so the
 * browser sees one origin and the session cookie stays first-party (§5.6, §7.2).
 */
export default defineConfig({
  plugins: [react()],
  // A stable project-local cache avoids Windows temp-dir cleanup races in Vitest's module
  // transform cache (`EPERM` on %TEMP% when several test files run back-to-back).
  cacheDir: path.resolve(rootDir, 'node_modules/.vite-web'),
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'src'),
      // §10.9: `@ttb/shared` → packages/shared/src/index.ts. The web bundle compiles the shared
      // TypeScript source directly, so there is no CJS/ESM interop layer between the two.
      '@ttb/shared': path.resolve(rootDir, '../../packages/shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.VITE_DEV_API_TARGET ?? 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.VITE_DEV_API_TARGET ?? 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    chunkSizeWarningLimit: 900,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    globals: false,
    restoreMocks: true,
    clearMocks: true,
    testTimeout: 15_000,
  },
});
