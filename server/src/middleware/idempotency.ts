import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger';
import { ApiError } from '../utils/ApiError';
import { cache } from '../utils/cache';

/**
 * Idempotency for unsafe create endpoints.
 *
 * A client sends `Idempotency-Key` with a POST. The first request runs
 * normally; its 2xx response is cached for 24h and replayed verbatim when the
 * same key arrives again. A short processing lock (SET NX) prevents two
 * concurrent requests with the same key from both creating a record.
 *
 * Reusing a key with a different body is rejected with 422 rather than
 * returning the wrong response.
 */

const COMPLETED_TTL_SECONDS = 24 * 60 * 60;
const LOCK_TTL_SECONDS = 30;
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,200}$/;

interface StoredResponse {
  state: 'processing' | 'completed';
  status?: number;
  body?: unknown;
  bodyHash?: string;
}

function bodyHashOf(req: Request): string {
  return crypto.createHash('sha256').update(JSON.stringify(req.body ?? {})).digest('hex');
}

export function idempotency(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== 'POST') return next();

  const rawKey = req.get('Idempotency-Key');
  if (!rawKey) return next();

  if (!KEY_PATTERN.test(rawKey)) {
    return next(
      new ApiError(400, 'Idempotency-Key must be 8–200 characters of [A-Za-z0-9._:-]', 'INVALID_IDEMPOTENCY_KEY'),
    );
  }

  const identity = req.user?.id ?? req.ip ?? 'anonymous';
  const scope = `${identity}:${req.method}:${req.originalUrl.split('?')[0]}:${rawKey}`;
  const key = `idem:${crypto.createHash('sha256').update(scope).digest('hex')}`;
  const bodyHash = bodyHashOf(req);

  const reclaim = (stored: StoredResponse | null): boolean => {
    if (!stored) return false;
    if (stored.bodyHash !== bodyHash) {
      next(new ApiError(422, 'This Idempotency-Key was already used with a different request body', 'IDEMPOTENCY_KEY_REUSED'));
      return true;
    }
    if (stored.state === 'completed') {
      res.setHeader('Idempotent-Replay', 'true');
      res.status(stored.status ?? 200).json(stored.body);
      return true;
    }
    res.setHeader('Retry-After', '1');
    next(new ApiError(409, 'A request with this Idempotency-Key is already in progress', 'IDEMPOTENCY_IN_PROGRESS'));
    return true;
  };

  void (async () => {
    try {
      if (reclaim(await cache.get<StoredResponse>(key))) return;

      const claimed = await cache.setIfAbsent<StoredResponse>(key, { state: 'processing', bodyHash }, LOCK_TTL_SECONDS);
      if (!claimed) {
        // Another worker won the race; re-read what it stored.
        if (reclaim(await cache.get<StoredResponse>(key))) return;
        res.setHeader('Retry-After', '1');
        return next(
          new ApiError(409, 'A request with this Idempotency-Key is already in progress', 'IDEMPOTENCY_IN_PROGRESS'),
        );
      }

      const originalJson = res.json.bind(res);
      res.json = ((body?: unknown) => {
        const status = res.statusCode;
        if (status >= 200 && status < 300) {
          void cache.set<StoredResponse>(key, { state: 'completed', status, body, bodyHash }, COMPLETED_TTL_SECONDS);
        } else {
          // 4xx/5xx are not cached so the client can correct and retry.
          void cache.del(key);
        }
        return originalJson(body);
      }) as Response['json'];

      return next();
    } catch (err) {
      // Idempotency is a correctness aid, not a security boundary. If the cache
      // is unavailable, fail open rather than rejecting a legitimate create.
      logger.warn('Idempotency store unavailable; continuing without replay protection', {
        err: (err as Error)?.message,
      });
      return next();
    }
  })();
}
