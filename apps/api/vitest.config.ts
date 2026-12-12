import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@thermal/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)) },
    // packages/shared uses this package's copies, so it needs no install of its own.
    dedupe: ['h3-js', 'zod'],
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
