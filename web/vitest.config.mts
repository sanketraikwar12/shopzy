import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api/v1') },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
