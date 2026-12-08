import { isTest } from '../config/env';
import { logger } from '../config/logger';
import { AnalyticsEvent } from '../models/AnalyticsEvent';
import { setGauge } from '../utils/metrics';

/**
 * Buffered analytics writer.
 *
 * Raw interaction events are inserted in batches instead of one document per
 * request. The buffered path keeps the request/response cycle free of an extra
 * Mongo round trip while still landing events within a second. Aggregate
 * counters on the Shop document are updated separately and immediately.
 */

type AnalyticsDoc = Record<string, unknown>;

const MAX_BATCH = 100;
const FLUSH_DELAY_MS = isTest ? 0 : 500;

let buffer: AnalyticsDoc[] = [];
let timer: NodeJS.Timeout | undefined;
let flushing: Promise<void> = Promise.resolve();

function updateGauge() {
  setGauge('shopzy_analytics_events_buffered', 'Analytics events waiting to be written', buffer.length);
}

export function enqueueAnalyticsEvent(doc: AnalyticsDoc): void {
  // Tests assert on documents right away, and serverless instances freeze after
  // sending a response; skip the deferred timer in both cases.
  if (isTest || Boolean(process.env.VERCEL)) {
    void AnalyticsEvent.create(doc).catch((err: Error) => {
      logger.warn('Failed to record analytics event', { err: err?.message });
    });
    return;
  }

  buffer.push(doc);
  updateGauge();

  if (buffer.length >= MAX_BATCH) {
    void flushAnalytics();
    return;
  }
  if (!timer) {
    timer = setTimeout(() => {
      timer = undefined;
      void flushAnalytics();
    }, FLUSH_DELAY_MS);
    timer.unref?.();
  }
}

/** Writes everything buffered so far. Safe to call concurrently. */
export function flushAnalytics(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (buffer.length === 0) return flushing;

  const batch = buffer;
  buffer = [];
  updateGauge();

  flushing = flushing.then(async () => {
    try {
      await AnalyticsEvent.insertMany(batch, { ordered: false });
    } catch (err) {
      // Analytics is best-effort: a failed batch must never surface to a user.
      logger.warn('Failed to flush analytics events', { count: batch.length, err: (err as Error)?.message });
    }
  });
  return flushing;
}
