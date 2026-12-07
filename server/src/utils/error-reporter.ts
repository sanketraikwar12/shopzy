import { env, isProd } from '../config/env';

/**
 * Forwards unhandled 5xx errors to an error-tracking webhook.
 *
 * Delivery is best-effort and must never change the API response. Point
 * ERROR_WEBHOOK_URL at a Sentry-compatible relay, an internal collector, or a
 * PagerDuty/Slack alert bridge. Structured logs remain the source of truth.
 */
export function reportError(err: unknown, context: Record<string, unknown>): void {
  if (!env.ERROR_WEBHOOK_URL) return;

  const error = err as { name?: string; message?: string; stack?: string };
  const payload = {
    service: 'shopzy-api',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    name: error?.name ?? 'Error',
    message: error?.message ?? String(err),
    stack: error?.stack,
    ...context,
  };

  void fetch(env.ERROR_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(isProd ? 5_000 : 2_000),
  }).catch(() => {
    // Reporting is best-effort; a broken webhook must not cascade.
  });
}
