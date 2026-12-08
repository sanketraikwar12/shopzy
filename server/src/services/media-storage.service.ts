import { createHash, randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { env, resolveUploadRoot } from '../config/env';
import { ApiError } from '../utils/ApiError';

function sign(params: Record<string, string>) {
  const input = Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join('&');
  return createHash('sha1').update(input + env.CLOUDINARY_API_SECRET).digest('hex');
}

const VERCEL_BLOB_API_URL = 'https://vercel.com/api/blob';
const VERCEL_BLOB_API_VERSION = '13';

function parseBlobStoreId(token = env.BLOB_READ_WRITE_TOKEN): string {
  const [, , , storeId = ''] = token.trim().split('_');
  return storeId;
}

export function isVercelBlobUrl(url: string, expectedStoreId = parseBlobStoreId()): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.public.blob.vercel-storage.com')) return false;
    if (expectedStoreId && parsed.hostname !== `${expectedStoreId.toLowerCase()}.public.blob.vercel-storage.com`) return false;
    return /^\/shopzy\/[a-f\d-]{36}\.[a-z0-9]+$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function blobHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
  const storeId = parseBlobStoreId(token);
  return {
    authorization: `Bearer ${token}`,
    'x-api-version': VERCEL_BLOB_API_VERSION,
    ...(storeId ? { 'x-vercel-blob-store-id': storeId } : {}),
    ...extra,
  };
}

async function uploadToVercelBlob(buffer: Buffer, filename: string): Promise<string> {
  const token = env.BLOB_READ_WRITE_TOKEN.trim();
  const pathname = `shopzy/${filename}`;
  const params = new URLSearchParams({ pathname });
  try {
    const response = await fetch(`${VERCEL_BLOB_API_URL}/?${params.toString()}`, {
      method: 'PUT',
      headers: blobHeaders(token, {
        'x-vercel-blob-access': 'public',
        'x-content-type': 'image/webp',
        'x-add-random-suffix': '0',
      }),
      body: new Uint8Array(buffer),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Blob upload rejected (${response.status})`);
    const result = (await response.json()) as { url?: string; pathname?: string };
    if (!result.url || !isVercelBlobUrl(result.url)) throw new Error('Unexpected blob upload URL');
    return result.url;
  } catch {
    throw new ApiError(503, 'Image storage is unavailable. Please try again.', 'STORAGE_UNAVAILABLE');
  }
}

export async function removeVercelBlobFile(url: string): Promise<void> {
  const token = env.BLOB_READ_WRITE_TOKEN.trim();
  if (!token || !isVercelBlobUrl(url)) return;
  const response = await fetch(`${VERCEL_BLOB_API_URL}/delete`, {
    method: 'POST',
    headers: blobHeaders(token, { 'content-type': 'application/json' }),
    body: JSON.stringify({ urls: [url] }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Blob deletion rejected (${response.status})`);
}

export async function storeUploadedFile(file: Express.Multer.File): Promise<string> {
  let buffer: Buffer;
  try {
    const metadata = await sharp(file.buffer, { limitInputPixels: 16_000_000, failOn: 'warning' }).metadata();
    if (!['jpeg', 'png', 'webp', 'heif'].includes(metadata.format ?? '') || (metadata.pages ?? 1) > 1) throw new Error('Unsupported image');
    buffer = await sharp(file.buffer, { limitInputPixels: 16_000_000, failOn: 'warning' }).rotate()
      .resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
  } catch {
    throw ApiError.badRequest('Upload a valid, non-animated JPEG, PNG, WebP or AVIF image under 16 megapixels.');
  }
  if (env.STORAGE_DRIVER === 'local') {
    const filename = `${randomUUID()}.webp`;
    const dir = resolveUploadRoot();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, filename), buffer, { flag: 'wx' });
    return `/static/uploads/${filename}`;
  }
  if (env.STORAGE_DRIVER === 'vercel_blob') {
    return uploadToVercelBlob(buffer, `${randomUUID()}.webp`);
  }
  const params = { public_id: `shopzy/${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)) };
  const form = new FormData();
  for (const [key, value] of Object.entries(params)) form.append(key, value);
  form.append('api_key', env.CLOUDINARY_API_KEY);
  form.append('signature', sign(params));
  form.append('file', new Blob([new Uint8Array(buffer)], { type: 'image/webp' }), 'image.webp');
  try {
    const response = await fetch(`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error('Upload rejected');
    const result = await response.json() as { public_id?: string; secure_url?: string };
    if (result.public_id !== params.public_id || !result.secure_url || cloudinaryId(result.secure_url) !== params.public_id) throw new Error('Unexpected upload response');
    return result.secure_url;
  } catch {
    // Also attempt cleanup after a timeout: the provider may have accepted the upload.
    await destroyCloudinaryId(params.public_id).catch(() => undefined);
    throw new ApiError(503, 'Image storage is unavailable. Please try again.', 'STORAGE_UNAVAILABLE');
  }
}

/** Accept only this app's generated ids in the configured Cloudinary account. */
function cloudinaryId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') return null;
    const prefix = `/${env.CLOUDINARY_CLOUD_NAME}/image/upload/`;
    if (!env.CLOUDINARY_CLOUD_NAME || !parsed.pathname.startsWith(prefix)) return null;
    const match = parsed.pathname.slice(prefix.length).match(/^(?:v\d+\/)?(shopzy\/[a-f\d-]{36})\.[a-z0-9]+$/i);
    return match?.[1] ?? null;
  } catch { return null; }
}

async function destroyCloudinaryId(publicId: string): Promise<void> {
  const params = { public_id: publicId, timestamp: String(Math.floor(Date.now() / 1000)), invalidate: 'true' };
  const body = new URLSearchParams({ ...params, api_key: env.CLOUDINARY_API_KEY, signature: sign(params) });
  const response = await fetch(`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/destroy`, { method: 'POST', body, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error('Could not delete stored image');
  const result = await response.json() as { result?: string };
  if (result.result !== 'ok' && result.result !== 'not found') throw new Error('Image deletion not confirmed');
}

export async function removeCloudinaryFile(url: string): Promise<void> {
  const id = cloudinaryId(url);
  if (id && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) await destroyCloudinaryId(id);
}
