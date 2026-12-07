import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5180', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) } }],
  webServer: [
    {
      command: 'node --import tsx server/e2e/serve.ts',
      url: 'http://127.0.0.1:4100/readyz',
      timeout: 120_000,
      reuseExistingServer: false,
      env: { NODE_ENV: 'development', PORT: '4100', CLIENT_ORIGIN: 'http://127.0.0.1:5180', APP_URL: 'http://127.0.0.1:5180', MONGODB_URI: '', REDIS_URL: '', SMS_PROVIDER: 'development', EMAIL_PROVIDER: 'development', STORAGE_DRIVER: 'local', UPLOAD_DIR: '.cache/e2e-uploads', BCRYPT_ROUNDS: '4', RATE_LIMIT_GENERAL: '10000', RATE_LIMIT_AUTH: '1000', RATE_LIMIT_SEARCH: '1000' },
    },
    {
      command: 'npm run dev -w web -- --host 127.0.0.1 --port 5180 --strictPort',
      url: 'http://127.0.0.1:5180',
      timeout: 120_000,
      reuseExistingServer: false,
      env: { API_PROXY_TARGET: 'http://127.0.0.1:4100' },
    },
  ],
});
