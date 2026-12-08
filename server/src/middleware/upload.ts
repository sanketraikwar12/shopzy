import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { env, resolveUploadRoot } from '../config/env';
import { ApiError } from '../utils/ApiError';
import { isVercelBlobUrl, removeCloudinaryFile, removeVercelBlobFile } from '../services/media-storage.service';
import { logger } from '../config/logger';

const uploadRoot = resolveUploadRoot();
if (env.STORAGE_DRIVER === 'local' && !fs.existsSync(uploadRoot)) fs.mkdirSync(uploadRoot, { recursive: true });

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);

export const imageUpload = multer({
  // Nothing enters the public upload directory until decoded and re-encoded.
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
    files: 10,
    fields: 0,
    parts: 10,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_MIME.has(file.mimetype) || !ALLOWED_EXT.has(ext)) {
      cb(ApiError.badRequest(`Only JPEG, PNG, WebP or AVIF images up to ${env.MAX_UPLOAD_MB}MB are allowed`));
      return;
    }
    cb(null, true);
  },
});

/** Public URL for a stored file (swap for a Cloudinary/S3 URL when configured). */
export function publicUrl(filename: string): string {
  return `/static/uploads/${filename}`;
}

const PUBLIC_PREFIX = '/static/uploads/';

/**
 * Deletes a locally stored upload given its public URL, so removing a photo
 * does not leave the file orphaned on disk. Ignores anything that is not one of
 * our own local uploads (e.g. a seeded or CDN URL) and never throws.
 */
export async function removeStoredFile(url: string): Promise<void> {
  if (url.startsWith('https://res.cloudinary.com/')) {
    try { await removeCloudinaryFile(url); } catch { logger.warn('Stored image cleanup failed; retry cleanup from the media provider console'); }
    return;
  }
  if (isVercelBlobUrl(url)) {
    try { await removeVercelBlobFile(url); } catch { logger.warn('Stored blob cleanup failed; retry cleanup from Vercel Blob storage'); }
    return;
  }
  if (!url.startsWith(PUBLIC_PREFIX)) return;

  const filename = path.basename(url.slice(PUBLIC_PREFIX.length));
  if (!filename || filename === '.' || filename === '..') return;

  try {
    await fs.promises.unlink(path.join(uploadRoot, filename));
  } catch {
    // Already gone, or stored elsewhere — nothing to reclaim.
  }
}

export const UPLOAD_ROOT = uploadRoot;
