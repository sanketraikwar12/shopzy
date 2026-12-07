import { randomBytes, randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger';

// W3C Trace Context: version-traceid-spanid-flags.
const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

/**
 * Accepts an upstream trace id when a gateway/load balancer supplies a valid
 * `traceparent`, otherwise starts a new trace. The chosen id is echoed back so
 * logs in every hop can be joined.
 */
function resolveTrace(req: Request): { traceId: string; spanId: string } {
  const header = req.headers.traceparent;
  if (typeof header === 'string') {
    const match = TRACEPARENT.exec(header);
    // 32 zeroes is explicitly invalid per the spec.
    if (match && !/^0+$/.test(match[1])) {
      return { traceId: match[1], spanId: randomBytes(8).toString('hex') };
    }
  }
  return { traceId: randomUUID().replace(/-/g, ''), spanId: randomBytes(8).toString('hex') };
}

/** Attaches a correlation id to every request and logs completion (A09 logging). */
export function requestContext(req: Request, res: Response, next: NextFunction) {
  const incoming = req.headers['x-request-id'];
  req.id = typeof incoming === 'string' && /^[a-zA-Z0-9._-]{1,64}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', req.id);

  const { traceId, spanId } = resolveTrace(req);
  req.traceId = traceId;
  res.setHeader('traceparent', `00-${traceId}-${spanId}-01`);

  const startedAt = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const payload = {
      requestId: req.id,
      traceId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
      ip: req.ip,
      userId: req.user?.id,
    };
    if (res.statusCode >= 500) logger.error('request', payload);
    else if (res.statusCode >= 400) logger.warn('request', payload);
    else logger.info('request', payload);
  });

  next();
}
