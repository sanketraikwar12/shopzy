import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';
import { cache } from '../utils/cache';
import { logger } from '../config/logger';
import { ApiError } from '../utils/ApiError';

interface LimiterOptions {
  windowSeconds: number;
  max: number;
  bucket: string;
  /** Derive the identity being limited; defaults to IP. */
  keyFn?: (req: Request) => string;
  failClosed?: boolean;
}

/**
 * Cache-backed fixed-window rate limiter. Works against Redis in production
 * (shared across pods) and the in-process cache locally.
 *
 * A cache outage must not take the API down with it: the counter is best-effort
 * and a failure to read it lets the request through. Failing closed here would
 * turn a Redis blip into a total outage, since the general limiter sits in
 * front of every route.
 */
export function rateLimit({ windowSeconds, max, bucket, keyFn, failClosed = false }: LimiterOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    let hits: number;
    try {
      const identity = keyFn ? keyFn(req) : req.ip ?? 'unknown';
      hits = await cache.incr(`rate_limit:${bucket}:${identity}`, windowSeconds);
    } catch (err) {
      logger.error('Rate limiter unavailable', {
        bucket,
        err: (err as Error).message,
      });
      return next(failClosed ? new ApiError(503, 'Please try again shortly.', 'RATE_LIMIT_UNAVAILABLE') : undefined);
    }

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - hits)));

    if (hits > max) {
      res.setHeader('Retry-After', String(windowSeconds));
      return next(ApiError.tooMany());
    }

    return next();
  };
}

export const generalLimiter = rateLimit({ windowSeconds: 60, max: env.RATE_LIMIT_GENERAL, bucket: 'general' });

/**
 * Normalizes whichever identity the credential endpoint carries (`identifier`
 * on login, `email` on register, `phone` on OTP) into one bucket key. Values
 * are attacker-controlled at this layer, so they are truncated and phone-like
 * strings are reduced to their last 10 digits (`+91 98765 43210` and
 * `9876543210` must share a bucket).
 */
function credentialIdentity(req: Request): string {
  for (const raw of [req.body?.email, req.body?.phone, req.body?.identifier, req.user?.email]) {
    if (typeof raw !== 'string') continue;
    const value = raw.trim().toLowerCase();
    if (!value) continue;
    if (/^[+\d\s()-]+$/.test(value)) {
      const digits = value.replace(/\D/g, '');
      if (digits.length >= 10) return `phone:${digits.slice(-10)}`;
    }
    return `email:${value.slice(0, 254)}`;
  }
  return '';
}

export const authLimiter = rateLimit({
  windowSeconds: 60,
  max: env.RATE_LIMIT_AUTH,
  bucket: 'auth',
  // Key on the account under attack, not just the connection. Indian mobile
  // carriers sit thousands of subscribers behind one CGNAT address, so a
  // per-IP credential limit of 5/min logs out whole neighbourhoods. A
  // request with no identity at all (e.g. reset-password) falls back to IP.
  keyFn: (req) => credentialIdentity(req) || `ip:${req.ip ?? 'unknown'}`,
  failClosed: true,
});

/**
 * Per-connection backstop for credential stuffing across many accounts. The
 * cap is well above the per-account limit so a shared CGNAT address does not
 * trip it during normal use, while one host still cannot spray thousands of
 * attempts per minute.
 */
export const authIpLimiter = rateLimit({
  windowSeconds: 60,
  max: env.RATE_LIMIT_AUTH * 6,
  bucket: 'auth-ip',
  failClosed: true,
});

export const searchLimiter = rateLimit({ windowSeconds: 60, max: env.RATE_LIMIT_SEARCH * 6, bucket: 'search' });

export const writeLimiter = rateLimit({ windowSeconds: 60, max: 30, bucket: 'write', failClosed: true });

/**
 * Public analytics beacon. It is fire-and-forget and app-only, so the cap is
 * generous and failure is open: losing a view is better than failing a page.
 */
export const trackLimiter = rateLimit({ windowSeconds: 60, max: 120, bucket: 'track' });

export const otpLimiter = rateLimit({
  windowSeconds: 60,
  max: 1,
  bucket: 'otp',
  keyFn: (req) => String(req.body?.phone ?? req.ip),
  failClosed: true,
});

// --- Daily SMS budget -------------------------------------------------------
// One code per minute is still 1,440 paid SMS per day against a single number.
// These daily caps bound the real bill (and the harassment vector) per number
// and per connection. Both fail closed: an SMS is a real rupee, so an unknown
// counter state must refuse rather than send.
export const otpDayPhoneLimiter = rateLimit({
  windowSeconds: 24 * 60 * 60,
  max: 10,
  bucket: 'otp-day-phone',
  keyFn: (req) => credentialIdentity(req) || `ip:${req.ip ?? 'unknown'}`,
  failClosed: true,
});

export const otpDayIpLimiter = rateLimit({
  windowSeconds: 24 * 60 * 60,
  // Coarse cost backstop only: carrier NATs can legitimately carry more than a
  // few dozen sign-ups a day, so this must stay far above the per-number cap.
  max: 100,
  bucket: 'otp-day-ip',
  failClosed: true,
});
