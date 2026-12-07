import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/seed/**', 'src/index.ts', 'src/scripts/**', 'src/docs/**'],
      // A floor, not a target: it exists so a change that deletes tests or adds
      // a large untested module fails CI instead of silently eroding coverage.
      thresholds: {
        lines: 70,
        functions: 60,
        statements: 70,
        branches: 55,
      },
    },
  },
});
