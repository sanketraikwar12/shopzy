import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ok = (data: unknown = {}) => new Response(JSON.stringify({ success: true, data }), { status: 200 });
const unauthorized = () => new Response(JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }), { status: 401 });

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('document', { cookie: '' });
  vi.stubGlobal('sessionStorage', { getItem: vi.fn().mockReturnValue(null), setItem: vi.fn() });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('API request handling', () => {
  it('preserves explicit false and zero query values', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok());
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');
    await api.get('/shops', { openNow: false, minPrice: 0, q: '', missing: undefined });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/shops?openNow=false&minPrice=0');
  });

  it('keeps API access working when session storage is blocked', async () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('Storage blocked'); } });
    const fetchMock = vi.fn().mockImplementation(async () => ok({ available: true }));
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');
    await expect(api.get('/categories')).resolves.toHaveProperty('data.available', true);
    await api.get('/categories');
    const first = fetchMock.mock.calls[0][1].headers['X-Session-Id'];
    expect(first).toMatch(/^[a-f\d-]{36}$/i);
    expect(fetchMock.mock.calls[1][1].headers['X-Session-Id']).toBe(first);
  });

  it('sends a stable Idempotency-Key on protected writes so retries cannot duplicate', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => ok({ id: 'shop-1' }));
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');

    const body = { basicInfo: { name: 'Blue Bottle Coffee' } };
    await api.post('/shops', body);
    await api.post('/shops', body);
    const firstKey = fetchMock.mock.calls[0][1].headers['Idempotency-Key'];
    expect(firstKey).toMatch(/^web-[a-f0-9]{16}$/);
    expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key']).toBe(firstKey);

    await api.post('/shops/abc123/reviews', { rating: 5, comment: 'Great chai' });
    expect(fetchMock.mock.calls[2][1].headers['Idempotency-Key']).toMatch(/^web-[a-f0-9]{16}$/);

    await api.post('/shops', { basicInfo: { name: 'A different shop' } });
    expect(fetchMock.mock.calls[3][1].headers['Idempotency-Key']).not.toBe(firstKey);

    await api.post('/auth/login', { identifier: 'someone@example.com', password: 'secret' });
    expect(fetchMock.mock.calls[4][1].headers['Idempotency-Key']).toBeUndefined();
  });

  it.each(['/auth/login', '/auth/reset-password'])('does not refresh or sign out on incorrect credentials at %s', async (path) => {
    const fetchMock = vi.fn().mockImplementation(async () => unauthorized());
    vi.stubGlobal('fetch', fetchMock);
    const { api, setUnauthorizedHandler, setAccessToken, getAccessToken } = await import('../src/lib/api');
    const signedOut = vi.fn();
    setUnauthorizedHandler(signedOut);
    setAccessToken('current-session');
    await expect(api.post(path, { password: 'wrong' })).rejects.toMatchObject({ status: 401, message: 'Invalid credentials' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signedOut).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('current-session');
  });

  it('refreshes before change-password and stays signed in when the current password is wrong', async () => {
    // A stale access token (15 idle minutes) must not surface as "Unauthorized"
    // on the password form; the retried 401 means the password itself is wrong.
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/auth/refresh')) return ok({ tokens: { accessToken: 'fresh-token' } });
      return unauthorized();
    });
    vi.stubGlobal('fetch', fetchMock);
    const { api, setUnauthorizedHandler, setAccessToken, getAccessToken } = await import('../src/lib/api');
    const signedOut = vi.fn();
    setUnauthorizedHandler(signedOut);
    setAccessToken('stale-token');
    await expect(api.post('/auth/change-password', { currentPassword: 'wrong', newPassword: 'newpass123' })).rejects.toMatchObject({ status: 401 });
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/auth/refresh'))).toHaveLength(1);
    expect(signedOut).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('fresh-token');
  });

  it('coalesces concurrent expired requests into one refresh and retries both with the new token', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, options: RequestInit) => {
      if (url.endsWith('/auth/refresh')) return ok({ tokens: { accessToken: 'fresh-token' } });
      return (options.headers as Record<string, string>).Authorization === 'Bearer fresh-token' ? ok({ ready: true }) : unauthorized();
    });
    vi.stubGlobal('fetch', fetchMock);
    const { api, setAccessToken } = await import('../src/lib/api');
    setAccessToken('expired-token');
    const results = await Promise.all([api.get('/me/saved-shops'), api.get('/auth/me')]);
    expect(results.every((result) => (result.data as { ready: boolean }).ready)).toBe(true);
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('surfaces PAYLOAD_TOO_LARGE clearly when an edge proxy returns non-JSON 413', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('Request Entity Too Large', { status: 413 }));
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');
    await expect(api.upload('/shops/abc123/images', new FormData())).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
  });
});
