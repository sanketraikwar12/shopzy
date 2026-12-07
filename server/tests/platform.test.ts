import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { AnalyticsEvent, Shop } from '../src/models';
import { env } from '../src/config/env';
import { enqueueAnalyticsEvent, flushAnalytics } from '../src/services/analytics';
import { backgroundJobsPending, drainBackgroundJobs, enqueueBackgroundJob } from '../src/utils/jobs';
import { renderMetrics } from '../src/utils/metrics';
import { API, auth, createUserAndSignIn, getApp, seedCategory, seedShop } from './helpers';

const ownerShopPayload = (name: string, phone = '9826123456') => ({
  name,
  category: 'salons',
  phone,
  lat: 23.2599,
  lng: 77.4126,
  address: '12 Test Street',
  city: 'Bhopal',
  state: 'Madhya Pradesh',
  pincode: '462011',
});

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('condition not met before timeout');
}

afterEach(() => {
  env.METRICS_TOKEN = '';
});

describe('observability', () => {
  it('renders Prometheus text with HTTP counters after a request', async () => {
    await request(getApp()).get('/livez');
    await waitFor(async () => renderMetrics().includes('route="/livez"'));

    const body = renderMetrics();
    expect(body).toContain('# TYPE shopzy_http_requests_total counter');
    expect(body).toMatch(/shopzy_http_requests_total\{method="GET",route="\/livez",status="200"\} \d+/);
    expect(body).toContain('shopzy_process_uptime_seconds');
  });

  it('hides /metrics behind METRICS_TOKEN when configured', async () => {
    env.METRICS_TOKEN = 'scrape-secret';

    const hidden = await request(getApp()).get('/metrics');
    expect(hidden.status).toBe(404);

    const authorized = await request(getApp()).get('/metrics').set('Authorization', 'Bearer scrape-secret');
    expect(authorized.status).toBe(200);
    expect(authorized.headers['content-type']).toContain('text/plain');
    expect(authorized.text).toContain('shopzy_http_requests_total');
  });

  it('echoes a valid upstream traceparent and generates one otherwise', async () => {
    const incoming = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    const withUpstream = await request(getApp()).get('/livez').set('traceparent', incoming);
    expect(withUpstream.headers.traceparent).toMatch(/^00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01$/);

    const generated = await request(getApp()).get('/livez');
    expect(generated.headers.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    expect(generated.headers.traceparent).not.toContain('4bf92f3577b34da6a3ce929d0e0e4736');
  });
});

describe('API contract', () => {
  it('serves the OpenAPI description and the human reference page', async () => {
    const spec = await request(getApp()).get(`${API}/openapi.json`);
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toBe('3.1.0');
    expect(spec.body.paths['/shops'].get).toBeDefined();

    const docs = await request(getApp()).get(`${API}/docs`);
    expect(docs.status).toBe(200);
    expect(docs.headers['content-type']).toContain('text/html');
    expect(docs.text).toContain('SHOPZY API reference');
  });
});

describe('idempotent writes', () => {
  it('replays the first response for a repeated Idempotency-Key', async () => {
    const { token } = await createUserAndSignIn('owner');
    await seedCategory();
    const payload = ownerShopPayload('Idempotent Salon', '9826123999');

    const first = await request(getApp())
      .post(`${API}/shops`)
      .set(auth(token))
      .set('Idempotency-Key', 'create-shop-key-0001')
      .send(payload);
    expect(first.status).toBe(201);

    const replay = await request(getApp())
      .post(`${API}/shops`)
      .set(auth(token))
      .set('Idempotency-Key', 'create-shop-key-0001')
      .send(payload);

    expect(replay.status).toBe(201);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data.slug).toBe(first.body.data.slug);
    expect(await Shop.countDocuments({ 'basicInfo.name': 'Idempotent Salon' })).toBe(1);
  });

  it('rejects the same key with a different body', async () => {
    const { token } = await createUserAndSignIn('owner');
    await seedCategory();

    await request(getApp())
      .post(`${API}/shops`)
      .set(auth(token))
      .set('Idempotency-Key', 'create-shop-key-0002')
      .send(ownerShopPayload('First Name', '9826123888'));

    const mismatched = await request(getApp())
      .post(`${API}/shops`)
      .set(auth(token))
      .set('Idempotency-Key', 'create-shop-key-0002')
      .send(ownerShopPayload('Different Name', '9826123888'));

    expect(mismatched.status).toBe(422);
    expect(mismatched.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('rejects malformed keys before reaching the handler', async () => {
    const { token } = await createUserAndSignIn('owner');

    const res = await request(getApp())
      .post(`${API}/shops`)
      .set(auth(token))
      .set('Idempotency-Key', 'short')
      .send(ownerShopPayload('Bad Key Salon', '9826123777'));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_IDEMPOTENCY_KEY');
  });
});

describe('background processing', () => {
  it('drains queued jobs', async () => {
    let ran = false;
    enqueueBackgroundJob('test-drain', async () => {
      ran = true;
    });
    expect(backgroundJobsPending()).toBeGreaterThan(0);
    await drainBackgroundJobs(2_000);
    expect(ran).toBe(true);
  });

  it('flushes buffered analytics into MongoDB', async () => {
    enqueueAnalyticsEvent({ eventType: 'search', query: 'coffee-batch', resultCount: 3 });
    // Tests write directly instead of buffering, so flush is only a barrier.
    await flushAnalytics();
    await waitFor(async () => (await AnalyticsEvent.countDocuments({ query: 'coffee-batch' })) === 1);
  });
});

describe('search', () => {
  it('matches a single term through the text path and reports exact totals', async () => {
    const { user } = await createUserAndSignIn('owner');
    await seedCategory();
    await seedShop(String(user._id), { name: 'Blue Bottle Coffee', slug: 'blue-bottle-coffee' });

    const res = await request(getApp()).get(`${API}/shops`).query({ q: 'coffee' });
    expect(res.status).toBe(200);
    expect(res.body.data.map((s: { slug: string }) => s.slug)).toContain('blue-bottle-coffee');
    expect(res.body.meta.totalIsExact).toBe(true);
  });
});
