import os from 'os';
import path from 'path';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { resolveUploadRoot, resolveVercelAppUrl, resolveVercelOrigins } from '../src/config/env';
import serverlessApp from '../src/serverless';

describe('Vercel serverless helpers', () => {
  it('resolves upload directory inside os.tmpdir() on Vercel for relative paths', () => {
    expect(resolveUploadRoot('uploads', true)).toBe(path.resolve(os.tmpdir(), 'uploads'));
    expect(resolveUploadRoot('/var/data/uploads', true)).toBe(path.resolve('/var/data/uploads'));
    expect(resolveUploadRoot('uploads', false)).toBe(path.resolve(process.cwd(), 'uploads'));
  });

  it('derives deduplicated HTTPS origins and app URL from Vercel system env vars', () => {
    const vars = {
      VERCEL_PROJECT_PRODUCTION_URL: 'shopzy.vercel.app',
      VERCEL_URL: 'shopzy-git-main.vercel.app',
    } as NodeJS.ProcessEnv;

    expect(resolveVercelOrigins(vars)).toBe('https://shopzy.vercel.app,https://shopzy-git-main.vercel.app');
    expect(resolveVercelAppUrl(vars)).toBe('https://shopzy.vercel.app');

    expect(resolveVercelOrigins({ VERCEL_URL: 'shopzy.vercel.app' } as NodeJS.ProcessEnv)).toBe('https://shopzy.vercel.app');
    expect(resolveVercelOrigins({} as NodeJS.ProcessEnv)).toBe('http://localhost:5173');
    expect(resolveVercelAppUrl({} as NodeJS.ProcessEnv)).toBe('http://localhost:5173');
  });
});

describe('Serverless Express lifecycle', () => {
  it('serves /livez without waiting for ensureDb and invokes ensureDb on API & /readyz routes', async () => {
    const ensureDb = vi.fn().mockResolvedValue(undefined);
    const app = createApp({ ensureDb });

    const liveRes = await request(app).get('/livez');
    expect(liveRes.status).toBe(200);
    expect(ensureDb).not.toHaveBeenCalled();

    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(ensureDb).toHaveBeenCalledTimes(1);

    const readyRes = await request(app).get('/readyz');
    expect(readyRes.status).toBe(200);
    expect(ensureDb).toHaveBeenCalledTimes(2);
  });

  it('returns 500 JSON on API failure and avoids crashing /readyz when ensureDb rejects', async () => {
    const ensureDb = vi.fn().mockRejectedValue(new Error('Atlas network timeout'));
    const app = createApp({ ensureDb });

    const apiRes = await request(app).get('/api/v1/health');
    expect(apiRes.status).toBe(500);
    expect(apiRes.body.success).toBe(false);

    const readyRes = await request(app).get('/readyz');
    expect([200, 503]).toContain(readyRes.status);
    expect(ensureDb).toHaveBeenCalledTimes(2);
  });

  it('exports a ready-to-serve Express app from server/src/serverless', async () => {
    const live = await request(serverlessApp).get('/livez');
    expect(live.status).toBe(200);

    const health = await request(serverlessApp).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body.success).toBe(true);
  });
});
