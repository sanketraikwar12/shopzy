import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import crypto from 'crypto';
import sharp from 'sharp';
import { env } from '../src/config/env';
import { sendResetEmail, sendSms } from '../src/services/delivery.service';
import { forgotPassword, register, login } from '../src/services/auth.service';
import { storeUploadedFile, removeCloudinaryFile, removeVercelBlobFile } from '../src/services/media-storage.service';
import { issueOtp, otpStateId } from '../src/utils/otp';
import { AuthState } from '../src/models/AuthState';
import { clearCache, createUser } from './helpers';

const original = { ...env };
beforeEach(async () => {
  await clearCache();
  file.buffer = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#336699' } }).png().toBuffer();
  Object.assign(env, { SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'AC-test', TWILIO_AUTH_TOKEN: 'test-secret', TWILIO_FROM: '+15005550006', EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'test-key', EMAIL_FROM: 'SHOPZY <test@example.com>', APP_URL: 'https://shopzy.example', STORAGE_DRIVER: 'cloudinary', CLOUDINARY_CLOUD_NAME: 'test-cloud', CLOUDINARY_API_KEY: 'test-api-key', CLOUDINARY_API_SECRET: 'test-api-secret' });
});
afterEach(() => { Object.assign(env, original); vi.restoreAllMocks(); });

it('sends the OTP to Twilio in E.164 format without returning the code', async () => {
  const fetchMock = vi.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ sid: 'SM-test', status: 'queued' }), { status: 201 }));
  const result = await issueOtp('verify_phone', '9876543210');
  expect(result.devCode).toBeUndefined();
  const [url, request] = fetchMock.mock.calls[0];
  expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC-test/Messages.json');
  const body = new URLSearchParams(request!.body as string);
  expect(body.get('To')).toBe('+919876543210');
  expect(body.get('Body')).toMatch(/\d{6}/);
  expect(await AuthState.findById(otpStateId('verify_phone', '9876543210'))).toBeTruthy();
});

it('removes undelivered OTPs and hides provider error bodies', async () => {
  vi.spyOn(global, 'fetch').mockResolvedValue(new Response('private provider details', { status: 500 }));
  await expect(issueOtp('verify_phone', '9876543210')).rejects.toMatchObject({ statusCode: 503, code: 'DELIVERY_UNAVAILABLE' });
  expect(await AuthState.findById(otpStateId('verify_phone', '9876543210'))).toBeNull();
});

it('does not report success when a provider returns an invalid acceptance response', async () => {
  vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
  await expect(sendSms('9876543210', 'test')).rejects.toMatchObject({ statusCode: 503 });
  await expect(sendResetEmail('test@example.com', 'https://shopzy.example/reset-password')).rejects.toMatchObject({ statusCode: 503 });
});

it('keeps signup usable when SMS delivery fails and allows verification to be retried', async () => {
  vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 503 }));
  const result = await register({ email: 'signup@example.com', phone: '9876500011', password: 'Password@Test123', firstName: 'Test', role: 'customer' });
  expect(result.otp).toMatchObject({ deliveryFailed: true });
  expect(result.tokens.accessToken).toBeTruthy();
  expect((await login({ identifier: 'signup@example.com', password: 'Password@Test123' })).tokens.accessToken).toBeTruthy();
});

it('delivers an expiring reset link to email and does not expose its token in the API response', async () => {
  const { email } = await createUser();
  const fetchMock = vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{"id":"email-test"}', { status: 200 }));
  expect(await forgotPassword(email)).toEqual({});
  const body = JSON.parse(fetchMock.mock.calls[0][1]!.body as string);
  expect(body.to).toEqual([email]);
  expect(body.text).toMatch(/https:\/\/shopzy\.example\/reset-password\?token=[a-f\d]{64}/);
  expect(body.text).toContain('15 minutes');
});

it('uses SMS for phone resets and removes failed email reset tokens without disclosing account existence', async () => {
  const { phone } = await createUser();
  const { email } = await createUser();
  const fetchMock = vi.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('{"sid":"SM-test"}', { status: 201 })).mockResolvedValueOnce(new Response('{}', { status: 500 }));
  expect(await forgotPassword(`+91 ${phone}`)).toEqual({});
  expect(new URLSearchParams(fetchMock.mock.calls[0][1]!.body as string).get('To')).toBe(`+91${phone}`);
  expect(await forgotPassword(email)).toEqual({});
  const failedBody = JSON.parse(fetchMock.mock.calls[1][1]!.body as string);
  const token = failedBody.text.match(/token=([a-f\d]{64})/)[1];
  expect(await AuthState.findById(`pwreset:${crypto.createHash('sha256').update(token).digest('hex')}`)).toBeNull();
  expect(await forgotPassword('missing@example.com')).toEqual({});
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

const file = { originalname: 'shop.png', mimetype: 'image/png', buffer: Buffer.from('test-image') } as Express.Multer.File;

it('uploads signed images into the app namespace and deletes them through Cloudinary', async () => {
  const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async (_url, request) => {
    const form = request!.body as FormData;
    const id = form.get('public_id');
    expect(id).toMatch(/^shopzy\/[a-f\d-]{36}$/);
    expect(form.get('signature')).toMatch(/^[a-f\d]{40}$/);
    return new Response(JSON.stringify({ public_id: id, secure_url: `https://res.cloudinary.com/test-cloud/image/upload/v123/${id}.png` }));
  });
  const url = await storeUploadedFile(file);
  expect(url).toMatch(/^https:\/\/res.cloudinary.com\/test-cloud\/image\/upload/);
  fetchMock.mockResolvedValueOnce(new Response('{"result":"ok"}'));
  await removeCloudinaryFile(url);
  expect(fetchMock.mock.calls[1][0]).toContain('/image/destroy');
});

it('never deletes arbitrary remote URLs or another account’s Cloudinary image', async () => {
  const fetchMock = vi.spyOn(global, 'fetch');
  await removeCloudinaryFile('https://example.com/private.png');
  await removeCloudinaryFile('https://res.cloudinary.com/another-account/image/upload/v1/shopzy/00000000-0000-0000-0000-000000000000.png');
  await removeCloudinaryFile('https://res.cloudinary.com/test-cloud/image/upload/v1/unrelated.png');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('returns a safe storage failure and attempts cleanup after rejected uploads', async () => {
  const fetchMock = vi.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('private details', { status: 500 })).mockResolvedValueOnce(new Response('{"result":"not found"}'));
  await expect(storeUploadedFile(file)).rejects.toMatchObject({ statusCode: 503, code: 'STORAGE_UNAVAILABLE' });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('uploads optimized images into Vercel Blob and deletes only app-owned blob URLs', async () => {
  Object.assign(env, {
    STORAGE_DRIVER: 'vercel_blob',
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_storeTest123_secretTokenValue',
  });

  const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async (url, request) => {
    const headers = request?.headers as Record<string, string>;
    expect(String(url)).toMatch(/^https:\/\/vercel\.com\/api\/blob\/\?pathname=shopzy%2F[a-f\d-]{36}\.webp$/);
    expect(request?.method).toBe('PUT');
    expect(headers.authorization).toBe('Bearer vercel_blob_rw_storeTest123_secretTokenValue');
    expect(headers['x-vercel-blob-store-id']).toBe('storeTest123');
    expect(headers['x-vercel-blob-access']).toBe('public');
    expect(headers['x-content-type']).toBe('image/webp');
    const pathname = new URL(String(url)).searchParams.get('pathname')!;
    return new Response(JSON.stringify({
      url: `https://storeTest123.public.blob.vercel-storage.com/${pathname}`,
      pathname,
    }));
  });

  const url = await storeUploadedFile(file);
  expect(url).toMatch(/^https:\/\/storeTest123\.public\.blob\.vercel-storage\.com\/shopzy\/[a-f\d-]{36}\.webp$/);

  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ deleted: true }), { status: 200 }));
  await removeVercelBlobFile(url);
  expect(String(fetchMock.mock.calls[1][0])).toBe('https://vercel.com/api/blob/delete');

  await removeVercelBlobFile('https://otherStore.public.blob.vercel-storage.com/shopzy/00000000-0000-0000-0000-000000000000.webp');
  await removeVercelBlobFile('https://storeTest123.public.blob.vercel-storage.com/unrelated/photo.webp');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('returns a safe storage error when Vercel Blob upload fails', async () => {
  Object.assign(env, {
    STORAGE_DRIVER: 'vercel_blob',
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_storeTest123_secretTokenValue',
  });
  vi.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('upstream error', { status: 500 }));
  await expect(storeUploadedFile(file)).rejects.toMatchObject({ statusCode: 503, code: 'STORAGE_UNAVAILABLE' });
});
