import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Category, Shop } from '../src/models';
import { AuthState } from '../src/models/AuthState';
import { API, auth, clearCache, createUserAndSignIn, getApp, seedCategory, seedShop, STRONG_PASSWORD } from './helpers';

beforeEach(clearCache);

describe('listing integrity', () => {
  it('preserves other days, times, breaks and timezone when changing one opening-hours field', async () => {
    const { user, token } = await createUserAndSignIn('owner');
    const shop = await seedShop(String(user._id));
    await Shop.updateOne({ _id: shop._id }, { $set: {
      'businessHours.timezone': 'Asia/Dubai',
      'businessHours.schedule.monday': { isOpen: false, open: '11:00', close: '19:00', breaks: [{ start: '13:00', end: '14:00' }] },
      'businessHours.schedule.tuesday': { isOpen: true, open: '08:00', close: '12:00' },
    } });
    const response = await request(getApp()).put(`${API}/shops/${shop._id}`).set(auth(token)).send({ businessHours: { schedule: { monday: { close: '18:00' } } } });
    expect(response.status).toBe(200);
    const fresh = (await Shop.findById(shop._id))!;
    expect(fresh.businessHours.timezone).toBe('Asia/Dubai');
    expect(fresh.businessHours.schedule.monday).toMatchObject({ isOpen: false, open: '11:00', close: '18:00', breaks: [{ start: '13:00', end: '14:00' }] });
    expect(fresh.businessHours.schedule.tuesday).toMatchObject({ isOpen: true, open: '08:00', close: '12:00' });
    const timezoneOnly = await request(getApp()).put(`${API}/shops/${shop._id}`).set(auth(token)).send({ businessHours: { timezone: 'Asia/Kolkata' } });
    expect(timezoneOnly.status).toBe(200);
    expect((await Shop.findById(shop._id))!.businessHours.schedule.monday.close).toBe('18:00');
    expect((await request(getApp()).put(`${API}/shops/${shop._id}`).set(auth(token)).send({ businessHours: { timezone: 'Not/AZone' } })).status).toBe(422);
  });

  it('decrements category totals once when a shop is deleted repeatedly or concurrently', async () => {
    const { user, token } = await createUserAndSignIn('owner');
    const category = await seedCategory();
    await Category.updateOne({ _id: category._id }, { $set: { 'stats.activeShopCount': 1 } });
    const shop = await seedShop(String(user._id));
    const results = await Promise.all(Array.from({ length: 4 }, () => request(getApp()).delete(`${API}/shops/${shop._id}`).set(auth(token))));
    expect(results.every((result) => result.status === 200)).toBe(true);
    expect((await Category.findById(category._id))!.stats.activeShopCount).toBe(0);
  });

  it('counts only published shops consistently in both category endpoints', async () => {
    const { user } = await createUserAndSignIn('owner');
    await seedCategory();
    await seedShop(String(user._id), { slug: 'published' });
    await seedShop(String(user._id), { slug: 'pending', verification: 'pending' });
    const list = await request(getApp()).get(`${API}/categories`);
    const detail = await request(getApp()).get(`${API}/categories/salons`);
    expect(list.body.data[0].shopCount).toBe(1);
    expect(detail.body.data.shopCount).toBe(1);
  });

  it('validates and normalizes detail coordinates before calculating distances', async () => {
    const { user } = await createUserAndSignIn('owner');
    const shop = await seedShop(String(user._id));
    for (const query of [{ lat: 'bad', lng: '77' }, { lat: '23' }, { lat: '91', lng: '77' }]) {
      expect((await request(getApp()).get(`${API}/shops/${shop.slug}`).query(query)).status).toBe(422);
    }
    const valid = await request(getApp()).get(`${API}/shops/${shop.slug}`).query({ lat: 23.2599, lng: 77.4126 });
    expect(valid.status).toBe(200);
    expect(valid.body.data.distanceKm).toBe(0);
  });
});

describe('account lifecycle', () => {
  it('accepts the same phone formats for signup and login', async () => {
    const { user } = await createUserAndSignIn();
    for (const identifier of [`+91 ${user.phone}`, `0${user.phone}`, `91${user.phone}`]) {
      const response = await request(getApp()).post(`${API}/auth/login`).send({ identifier, password: STRONG_PASSWORD });
      expect(response.status).toBe(200);
      expect(response.body.data.user.id).toBe(String(user._id));
    }
  });

  it('does not resurrect old sessions when an administrator reactivates an account', async () => {
    const admin = await createUserAndSignIn('admin');
    const customer = await createUserAndSignIn();
    for (const isActive of [false, true]) {
      expect((await request(getApp()).put(`${API}/admin/users/${customer.user._id}/status`).set(auth(admin.token)).send({ isActive })).status).toBe(200);
    }
    expect((await request(getApp()).get(`${API}/auth/me`).set(auth(customer.token))).status).toBe(401);
    expect((await request(getApp()).post(`${API}/auth/login`).send({ identifier: customer.email, password: STRONG_PASSWORD })).status).toBe(200);
  });

  it('does not reactivate an erased account or issue OTPs for missing accounts', async () => {
    const admin = await createUserAndSignIn('admin');
    const customer = await createUserAndSignIn();
    expect((await request(getApp()).delete(`${API}/me/account`).set(auth(customer.token)).send({ password: STRONG_PASSWORD })).status).toBe(200);
    expect((await request(getApp()).put(`${API}/admin/users/${customer.user._id}/status`).set(auth(admin.token)).send({ isActive: true })).status).toBe(400);
    expect((await request(getApp()).post(`${API}/auth/otp/request`).send({ phone: '9876509999' })).status).toBe(200);
    expect(await AuthState.countDocuments({ kind: 'otp' })).toBe(0);
  });
});
