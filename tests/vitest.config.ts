import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['unit/**/*.test.ts', 'integration/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Each integration file creates its own uniquely named table, so files may run in parallel.
  },
});
