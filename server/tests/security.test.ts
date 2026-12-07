import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import request from 'supertest';
import sharp from 'sharp';
import type { Request, Response } from 'express';
import { AuthState } from '../src/models/AuthState';
import { Review, Shop, User } from '../src/models';
import { env } from '../src/config/env';
import { cache } from '../src/utils/cache';
import { issueOtp, otpStateId, verifyOtp } from '../src/utils/otp';
import { login, refresh, logout, resetPassword, changePassword } from '../src/services/auth.service';
import { toggleHelpful } from '../src/services/review.service';
import { authIpLimiter, authLimiter, rateLimit } from '../src/middleware/rateLimit';
import { UPLOAD_ROOT, removeStoredFile } from '../src/middleware/upload';
import { API, auth, clearCache, createUser, createUserAndSignIn, getApp, seedShop, STRONG_PASSWORD } from './helpers';

beforeEach(clearCache);
afterEach(() => vi.restoreAllMocks());

async function resetChallenge(userId: unknown, epoch = 0) {
  const token = crypto.randomBytes(32).toString('hex');
  await AuthState.create({ _id: `pwreset:${crypto.createHash('sha256').update(token).digest('hex')}`, kind: 'reset', userId, epoch, expiresAt: new Date(Date.now() + 60_000) });
  return token;
}

describe('durable, single-use authentication', () => {
  it('allows exactly one concurrent refresh and revokes access on logout even after clearing the cache', async () => {
    const { email } = await createUser();
    const { tokens } = await login({ identifier: email, password: STRONG_PASSWORD });
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => refresh(tokens.refreshToken)));
    const successful = results.filter((result) => result.status === 'fulfilled');
    expect(successful).toHaveLength(1);
    const rotated = (successful[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof refresh>>>).value;
    await logout(rotated.refreshToken);
    await clearCache();
    for (const access of [tokens.accessToken, rotated.accessToken]) {
      expect((await request(getApp()).get(`${API}/auth/me`).set(auth(access))).status).toBe(401);
    }
    await expect(refresh(rotated.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('consumes a reset link once under concurrent requests and revokes older sessions', async () => {
    const { user, email } = await createUser();
    const { tokens } = await login({ identifier: email, password: STRONG_PASSWORD });
    const token = await resetChallenge(user._id);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => resetPassword(token, 'Changed@1234')));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    await expect(login({ identifier: email, password: 'Changed@1234' })).resolves.toHaveProperty('tokens');
    await expect(refresh(tokens.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('rejects old reset links after a password change and links belonging to inactive accounts', async () => {
    const { user } = await createUser();
    const old = await resetChallenge(user._id);
    await changePassword(String(user._id), STRONG_PASSWORD, 'Changed@1234');
    await expect(resetPassword(old, 'Attacker@1234')).rejects.toMatchObject({ statusCode: 400 });
    const fresh = await User.findById(user._id);
    const disabled = await resetChallenge(user._id, fresh!.passwordChangedAt!.getTime());
    await User.updateOne({ _id: user._id }, { $set: { isActive: false } });
    await expect(resetPassword(disabled, 'Attacker@1234')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('caps parallel OTP guesses and prevents consuming a valid OTP twice', async () => {
    const { phone } = await createUser();
    const issued = await issueOtp('verify_phone', phone);
    const wrong = issued.devCode === '000000' ? '111111' : '000000';
    await Promise.allSettled(Array.from({ length: 12 }, () => verifyOtp('verify_phone', phone, wrong)));
    expect((await AuthState.findById(otpStateId('verify_phone', phone)))!.attempts).toBe(env.OTP_MAX_ATTEMPTS);
    await expect(verifyOtp('verify_phone', phone, issued.devCode!)).rejects.toMatchObject({ statusCode: 400 });
    const other = await createUser();
    const valid = await issueOtp('verify_phone', other.phone);
    const attempts = await Promise.allSettled(Array.from({ length: 5 }, () => verifyOtp('verify_phone', other.phone, valid.devCode!)));
    expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  it('normalizes phone numbers before enforcing the OTP cooldown', async () => {
    const { phone } = await createUser();
    expect((await request(getApp()).post(`${API}/auth/otp/request`).send({ phone })).status).toBe(200);
    expect((await request(getApp()).post(`${API}/auth/otp/request`).send({ phone: `+91 ${phone}` })).status).toBe(429);
  });

  it('requires CSRF proof for cookie-authenticated refresh in the test and production code paths', async () => {
    const { email } = await createUser();
    const signed = await request(getApp()).post(`${API}/auth/login`).send({ identifier: email, password: STRONG_PASSWORD });
    const cookies = (signed.headers['set-cookie'] as unknown as string[]).map((cookie) => cookie.split(';')[0]);
    const csrf = cookies.find((cookie) => cookie.startsWith('_csrf='))!.slice(6);
    const denied = await request(getApp()).post(`${API}/auth/refresh`).set('Cookie', cookies).send({});
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('CSRF_INVALID');
    const allowed = await request(getApp()).post(`${API}/auth/refresh`).set('Cookie', cookies).set('X-CSRF-Token', csrf).send({});
    expect(allowed.status).toBe(200);
    expect(allowed.headers['cache-control']).toBe('no-store');
  });

  it('rejects passwords that bcrypt would silently truncate, including multibyte input', async () => {
    for (const password of ['Aa1!' + 'x'.repeat(69), 'Aa1!' + 'é'.repeat(35)]) {
      const result = await request(getApp()).post(`${API}/auth/register`).send({ email: 'long@example.com', phone: '9876543210', firstName: 'Test', password });
      expect(result.status).toBe(422);
    }
    const { user } = await createUser({ password: 'Aa1!' + 'x'.repeat(68) });
    expect(await user.comparePassword('Aa1!' + 'x'.repeat(68) + 'suffix')).toBe(false);
  });
});

describe('rate limits and safe errors', () => {
  it('keys credential limits on the account (CGNAT-safe) and keeps a per-connection backstop', async () => {
    const counter = vi.spyOn(cache, 'incr').mockResolvedValue(1);
    const res = { setHeader: vi.fn() } as unknown as Response;
    const next = vi.fn();

    // Many subscribers share one carrier CGNAT address; a per-IP login bucket
    // of 5/min would log out the whole neighbourhood, so the credential bucket
    // follows the account being attacked. Phone formats collapse to one key.
    await authLimiter({ ip: '127.0.0.1', body: { identifier: 'first@example.com' } } as Request, res, next);
    await authLimiter({ ip: '127.0.0.1', body: { identifier: '91 98765-43210' } } as Request, res, next);
    await authLimiter({ ip: '127.0.0.1', body: { identifier: '9876543210' } } as Request, res, next);
    // No identity in the body (e.g. reset-password) still has to be limited.
    await authLimiter({ ip: '127.0.0.1', body: {} } as Request, res, next);
    expect(counter.mock.calls.map(([key]) => key)).toEqual([
      'rate_limit:auth:email:first@example.com',
      'rate_limit:auth:phone:9876543210',
      'rate_limit:auth:phone:9876543210',
      'rate_limit:auth:ip:127.0.0.1',
    ]);

    // Rotating identifiers from one connection must still hit a ceiling.
    await authIpLimiter({ ip: '127.0.0.1', body: {} } as Request, res, next);
    expect(counter.mock.calls.at(-1)?.[0]).toBe('rate_limit:auth-ip:127.0.0.1');
  });

  it('fails closed for sensitive limits when the shared cache fails', async () => {
    vi.spyOn(cache, 'incr').mockRejectedValue(new Error('cache offline'));
    const next = vi.fn();
    await rateLimit({ bucket: 'sensitive', max: 1, windowSeconds: 60, failClosed: true })({ ip: '127.0.0.1' } as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 503, code: 'RATE_LIMIT_UNAVAILABLE' }));
  });

  it('increments concurrently without losing attempts or evicting limits when the data cache fills', async () => {
    const increments = await Promise.all(Array.from({ length: 20 }, () => cache.incr('rate_limit:security', 60)));
    expect([...increments].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    await Promise.all(Array.from({ length: 5100 }, (_, i) => cache.set(`data:${i}`, i, 60)));
    expect(await cache.incr('rate_limit:security', 60)).toBe(21);
  });

  it('returns safe 400/413 errors for malformed and oversized JSON and does not reflect query tokens', async () => {
    const malformed = await request(getApp()).post(`${API}/auth/login`).set('Content-Type', 'application/json').send('{');
    expect(malformed.status).toBe(400);
    const oversized = await request(getApp()).post(`${API}/auth/login`).send({ identifier: 'x'.repeat(1_100_000) });
    expect(oversized.status).toBe(413);
    const missing = await request(getApp()).get(`${API}/missing?token=private-reset-token`);
    expect(missing.status).toBe(404);
    expect(JSON.stringify(missing.body)).not.toContain('private-reset-token');
  });
});

describe('uploads, visibility and mutation integrity', () => {
  it('rejects HTML and SVG disguised as PNG without storing any files', async () => {
    const { user, token } = await createUserAndSignIn('owner');
    const shop = await seedShop(String(user._id));
    const before = await fs.readdir(UPLOAD_ROOT);
    for (const payload of ['<html><script>alert(1)</script></html>', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>']) {
      const result = await request(getApp()).post(`${API}/shops/${shop._id}/images`).set(auth(token)).attach('images', Buffer.from(payload), { filename: 'photo.png', contentType: 'image/png' });
      expect(result.status).toBe(400);
    }
    expect(await fs.readdir(UPLOAD_ROOT)).toEqual(before);
    expect((await Shop.findById(shop._id))!.media.photos).toHaveLength(0);
  });

  it('re-encodes valid images to WebP and removes metadata', async () => {
    const { user, token } = await createUserAndSignIn('owner');
    const shop = await seedShop(String(user._id));
    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ff0000' } }).withMetadata({ orientation: 3 }).png().toBuffer();
    const result = await request(getApp()).post(`${API}/shops/${shop._id}/images`).set(auth(token)).attach('images', png, 'valid.png');
    expect(result.status).toBe(201);
    const url = result.body.data.photos[0].url;
    try {
      const metadata = await sharp(path.join(UPLOAD_ROOT, path.basename(url))).metadata();
      expect(metadata.format).toBe('webp');
      expect(metadata.exif).toBeUndefined();
      expect(metadata.orientation).toBeUndefined();
    } finally { await removeStoredFile(url); }
  });

  it('hides unpublished shops from saved lists and public reviews', async () => {
    const owner = await createUserAndSignIn('owner');
    const customer = await createUserAndSignIn();
    const shop = await seedShop(String(owner.user._id), { verification: 'pending' });
    await User.updateOne({ _id: customer.user._id }, { $set: { savedShops: [shop._id] } });
    expect((await request(getApp()).get(`${API}/me/saved-shops`).set(auth(customer.token))).body.data).toEqual([]);
    expect((await request(getApp()).post(`${API}/me/saved-shops/${shop._id}`).set(auth(customer.token))).status).toBe(404);
    expect((await request(getApp()).get(`${API}/shops/${shop._id}/reviews`)).status).toBe(404);
    expect((await request(getApp()).post(`${API}/shops/${shop._id}/reviews`).set(auth(customer.token)).send({ rating: 5 })).status).toBe(404);
    expect((await request(getApp()).get(`${API}/shops/${shop._id}/reviews`).set(auth(owner.token))).status).toBe(200);
  });

  it('requires the current password for deletion and recalculates ratings afterward', async () => {
    const { user: owner } = await createUser({ role: 'owner' });
    const customer = await createUserAndSignIn();
    const shop = await seedShop(String(owner._id));
    await request(getApp()).post(`${API}/shops/${shop._id}/reviews`).set(auth(customer.token)).send({ rating: 5 });
    expect((await request(getApp()).delete(`${API}/me/account`).set(auth(customer.token))).status).toBe(422);
    expect((await request(getApp()).delete(`${API}/me/account`).set(auth(customer.token)).send({ password: 'wrong' })).status).toBe(401);
    expect((await request(getApp()).delete(`${API}/me/account`).set(auth(customer.token)).send({ password: STRONG_PASSWORD })).status).toBe(200);
    expect((await Shop.findById(shop._id))!.ratings.total).toBe(0);
    expect(await AuthState.countDocuments({ userId: customer.user._id })).toBe(0);
  });

  it('preserves omitted fields and verification on a no-op edit, and regenerates a renamed shop slug', async () => {
    const { user, token } = await createUserAndSignIn('owner');
    const shop = await seedShop(String(user._id));
    const unchanged = await request(getApp()).put(`${API}/shops/${shop._id}`).set(auth(token)).send({ name: shop.basicInfo.name, description: 'Changed description' });
    expect(unchanged.status).toBe(200);
    const fresh = (await Shop.findById(shop._id))!;
    expect(fresh.pricing.items[0].price).toBe(250);
    expect(fresh.basicInfo.tags).toEqual(shop.basicInfo.tags);
    expect(fresh.verification.status).toBe('verified');
    expect((await request(getApp()).put(`${API}/shops/${shop._id}`).set(auth(token)).send({ name: 'Renamed Salon' })).status).toBe(200);
    const renamed = (await Shop.findById(shop._id))!;
    expect(renamed.slug).toContain('renamed-salon');
    expect(renamed.verification.status).toBe('under_review');
  });

  it('prevents a customer from recreating a review removed by a moderator', async () => {
    const { user: owner } = await createUser({ role: 'owner' });
    const customer = await createUserAndSignIn();
    const admin = await createUserAndSignIn('admin');
    const shop = await seedShop(String(owner._id));
    const review = await Review.create({ shopId: shop._id, userId: customer.user._id, rating: 1 });
    expect((await request(getApp()).put(`${API}/admin/reviews/${review._id}/moderate`).set(auth(admin.token)).send({ isActive: false })).status).toBe(200);
    expect((await request(getApp()).post(`${API}/shops/${shop._id}/reviews`).set(auth(customer.token)).send({ rating: 1 })).status).toBe(403);
  });

  it('keeps helpful and saved counts consistent under simultaneous toggles', async () => {
    const { user: owner } = await createUser({ role: 'owner' });
    const customer = await createUserAndSignIn();
    const shop = await seedShop(String(owner._id));
    const review = await Review.create({ shopId: shop._id, userId: customer.user._id, rating: 4 });
    await Promise.all(Array.from({ length: 10 }, () => toggleHelpful(String(review._id), String(owner._id))));
    const fresh = (await Review.findById(review._id).select('+helpful.users'))!;
    expect(fresh.helpful.count).toBe(0);
    expect(fresh.helpful.users).toHaveLength(0);
    const results = await Promise.all(Array.from({ length: 10 }, () => request(getApp()).post(`${API}/me/saved-shops/${shop._id}`).set(auth(customer.token))));
    expect(results.every((result) => result.status === 200)).toBe(true);
    expect((await User.findById(customer.user._id))!.savedShops).toHaveLength(0);
    expect((await Shop.findById(shop._id))!.analytics.saveCount).toBe(0);
  });
});
