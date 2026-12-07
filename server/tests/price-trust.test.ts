import { beforeEach, it, expect } from 'vitest';
import request from 'supertest';
import { Shop } from '../src/models';
import { PriceReport } from '../src/models/PriceReport';
import { API, auth, clearCache, createUser, createUserAndSignIn, getApp, seedCategory, seedShop } from './helpers';

beforeEach(clearCache);
const item = (price: number, catalogId = 'aashirvaad-atta-5kg') => ({ name: 'Atta', price, catalogId });

it('requires a choice for ambiguous searches and separates brands and sizes', async () => {
  const { user } = await createUser({ role: 'owner' });
  await seedShop(String(user._id), { category: 'grocery', items: [item(300), item(60, 'aashirvaad-atta-1kg'), item(200, 'fortune-atta-5kg'), { name: 'Atta', price: 1 }] });
  const ambiguous = await request(getApp()).get(`${API}/shops/compare`).query({ item: 'atta' });
  expect(ambiguous.body.data).toEqual([]);
  expect(ambiguous.body.meta.catalogOptions).toHaveLength(3);
  const selected = await request(getApp()).get(`${API}/shops/compare`).query({ item: 'atta', catalogId: 'aashirvaad-atta-5kg' });
  expect(selected.body.data.map((row: any) => row.item.price)).toEqual([300]);
});

it('counts distinct shops and calculates statistics before the display limit', async () => {
  const { user } = await createUser({ role: 'owner' });
  await seedShop(String(user._id), { slug: 'one', category: 'grocery', items: [item(100), item(120)] });
  await seedShop(String(user._id), { slug: 'two', category: 'grocery', items: [item(300)] });
  await seedShop(String(user._id), { slug: 'three', category: 'grocery', items: [item(500)] });
  const result = await request(getApp()).get(`${API}/shops/compare`).query({ item: 'atta', catalogId: 'aashirvaad-atta-5kg', limit: 1 });
  expect(result.body.data).toHaveLength(1);
  expect(result.body.meta.stats).toMatchObject({ count: 3, displayedCount: 1, min: 100, max: 500, avg: 300, scope: 'all_matching_shops' });
});

it('excludes unverified shops and foreign currencies', async () => {
  const { user } = await createUser({ role: 'owner' });
  await seedShop(String(user._id), { slug: 'pending', verification: 'pending', items: [item(10)] });
  const foreign = await seedShop(String(user._id), { slug: 'foreign', items: [item(1)] });
  await Shop.updateOne({ _id: foreign._id }, { $set: { 'pricing.currency': 'USD' } });
  const result = await request(getApp()).get(`${API}/shops/compare`).query({ item: 'atta', catalogId: 'aashirvaad-atta-5kg' });
  expect(result.body.data).toEqual([]);
});

it('rejects unknown catalog identities, duplicate entries and entries in another category', async () => {
  const owner = await createUserAndSignIn('owner');
  const shop = await seedShop(String(owner.user._id));
  for (const items of [[item(1, 'unknown')], [item(1)], [item(1, 'mens-basic-haircut'), item(2, 'mens-basic-haircut')]]) {
    const result = await request(getApp()).put(`${API}/shops/${shop._id}`).set(auth(owner.token)).send({ items });
    expect(result.status).toBe(400);
  }
  expect((await request(getApp()).get(`${API}/shops/compare`).query({ item: 'atta', catalogId: 'unknown' })).status).toBe(400);
});

it('preserves item ids and old confirmation dates unless the price changes', async () => {
  const owner = await createUserAndSignIn('owner');
  const past = new Date('2024-01-01');
  const shop = await seedShop(String(owner.user._id), { items: [{ name: 'Custom service', price: 100, priceConfirmedAt: past }] });
  const id = String(shop.pricing.items[0]._id);
  const save = (price: number) => request(getApp()).put(`${API}/shops/${shop._id}`).set(auth(owner.token)).send({ items: [{ id, name: 'Custom service', price, priceConfirmedAt: '2099-01-01' }] });
  const unchanged = await save(100);
  expect(unchanged.body.data.pricing.items[0]).toMatchObject({ id, priceConfirmedAt: past.toISOString() });
  const changed = await save(110);
  expect(changed.body.data.pricing.items[0].id).toBe(id);
  expect(new Date(changed.body.data.pricing.items[0].priceConfirmedAt).getTime()).toBeGreaterThan(Date.now() - 10_000);
});

it('keeps legacy prices unconfirmed until explicitly confirmed and enforces ownership', async () => {
  const owner = await createUserAndSignIn('owner');
  const other = await createUserAndSignIn('owner');
  const shop = await seedShop(String(owner.user._id));
  expect(shop.pricing.items[0].priceConfirmedAt).toBeUndefined();
  const url = `${API}/shops/${shop._id}/prices/confirm`;
  expect((await request(getApp()).post(url)).status).toBe(401);
  expect((await request(getApp()).post(url).set(auth(other.token))).status).toBe(403);
  const result = await request(getApp()).post(url).set(auth(owner.token));
  expect(result.status).toBe(200);
  expect(new Date(result.body.data.pricing.items[0].priceConfirmedAt).getTime()).toBeGreaterThan(Date.now() - 10_000);
});

it('accepts customer reports once, keeps identities private, and allows only managers to resolve them', async () => {
  const owner = await createUserAndSignIn('owner');
  const customer = await createUserAndSignIn();
  const shop = await seedShop(String(owner.user._id));
  const url = `${API}/shops/${shop._id}/price-reports`;
  const payload = { itemId: String(shop.pricing.items[0]._id), observedPrice: 300, reason: 'Charged more than the listed price' };
  expect((await request(getApp()).post(url).send(payload)).status).toBe(401);
  for (let i = 0; i < 2; i++) expect((await request(getApp()).post(url).set(auth(customer.token)).send(payload)).status).toBe(201);
  expect(await PriceReport.countDocuments()).toBe(1);
  expect((await request(getApp()).get(url).set(auth(customer.token))).status).toBe(403);
  const reports = await request(getApp()).get(url).set(auth(owner.token));
  expect(reports.body.data[0].reporterId).toBeUndefined();
  const resolve = `${url}/${reports.body.data[0].id}/resolve`;
  expect((await request(getApp()).put(resolve).set(auth(customer.token))).status).toBe(403);
  expect((await request(getApp()).put(resolve).set(auth(owner.token))).status).toBe(200);
  expect((await request(getApp()).get(url).set(auth(owner.token))).body.data).toEqual([]);
});

it('reports public category counts from active verified shops', async () => {
  const { user } = await createUser({ role: 'owner' });
  await seedCategory();
  await seedShop(String(user._id), { slug: 'published' });
  await seedShop(String(user._id), { slug: 'pending', verification: 'pending' });
  const result = await request(getApp()).get(`${API}/categories`);
  expect(result.body.data[0].shopCount).toBe(1);
});
