import type { ApiEnvelope } from '@/types';

const API_BASE = import.meta.env.VITE_API_URL ?? '/api/v1';

/** A silent mobile-network stall must not leave the UI spinning forever. */
const REQUEST_TIMEOUT_MS = 15_000;
/** 10 photos on a slow uplink take materially longer than a JSON call. */
const UPLOAD_TIMEOUT_MS = 60_000;
const REFRESH_TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Array<{ path: string; message: string }>,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field-level messages keyed by path, for inline form errors. */
  get fieldErrors(): Record<string, string> {
    return Object.fromEntries((this.details ?? []).map((d) => [d.path, d.message]));
  }
}

/**
 * Access token lives in memory only — never in localStorage (OWASP A07).
 * On page refresh the session is restored via the httpOnly refresh cookie.
 */
let accessToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

/** Stable per-tab id so anonymous analytics events can be grouped into sessions. */
let memorySessionId: string | undefined;

/**
 * `crypto.randomUUID` only exists in secure contexts, so opening the app over
 * plain HTTP (a phone on the LAN for a demo) made every request throw before
 * fetch even ran. `crypto.getRandomValues` is available there, and a session id
 * only needs to be unique enough to group analytics events.
 */
function randomId(): string {
  const webCrypto = globalThis.crypto;
  if (typeof webCrypto?.randomUUID === 'function') return webCrypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof webCrypto?.getRandomValues === 'function') webCrypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sessionId(): string {
  try {
    const id = sessionStorage.getItem('shopzy.sessionId') ?? (memorySessionId ??= randomId());
    sessionStorage.setItem('shopzy.sessionId', id);
    return id;
  } catch {
    // Storage may be disabled by browser privacy settings. API access still works.
    return memorySessionId ??= randomId();
  }
}

/**
 * The server mounts idempotency middleware on exactly these writes
 * (server/src/routes/shop.routes.ts). Sending a deterministic key makes a
 * retried submission — double tap, network retry, refresh-and-retry after a
 * 401 — replay the first result instead of creating a duplicate.
 */
const IDEMPOTENT_WRITES = [/^\/shops$/, /^\/shops\/[^/]+\/(?:reviews|price-reports|claim)$/];

/** FNV-1a (two seeds) over method+path+body: stable across identical submissions. */
function idempotencyKey(method: string, path: string, body: unknown): string {
  const serialized = body instanceof FormData ? '' : JSON.stringify(body ?? null);
  const input = `${method} ${path} ${serialized}`;
  let first = 0x811c9dc5;
  let second = 0x7f4a7c15;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x01000193);
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return `web-${hex(first)}${hex(second)}`;
}

/** Reads the `_csrf` double-submit cookie set by the server. */
function getCsrfToken(): string | undefined {
  const match = document.cookie.match(/(?:^|;\s*)_csrf=([^;]*)/);
  return match?.[1];
}

export function hasSessionCookie(): boolean {
  return Boolean(getCsrfToken());
}

/**
 * `fetch` with a deadline. Without one, a connection that silently drops
 * (common on Indian mobile data) leaves the request pending until the OS TCP
 * timeout, minutes after the user has given up. Caller cancellation is kept
 * intact so React Query can still abandon in-flight queries.
 */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const external = init.signal;
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort((external as AbortSignal).reason);
  const timer = setTimeout(() => {
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, timeoutMs);

  if (external) {
    if (external.aborted) abortFromCaller();
    else external.addEventListener('abort', abortFromCaller, { once: true });
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (external?.aborted) throw err;
    if (controller.signal.aborted) {
      throw new ApiError(0, 'TIMEOUT', 'The server took too long to respond. Please try again.');
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Please check your connection.');
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', abortFromCaller);
  }
}

/** Silent bootstrap uses the same coalesced refresh as ordinary requests. */
export async function restoreAccessToken(): Promise<boolean> {
  return (await refreshAccessToken()) === 'ok';
}

/**
 * - `ok`: a fresh access token is installed.
 * - `expired`: the server definitively rejected the refresh cookie (revoked,
 *   reused, logged out elsewhere) — the only case that ends the session.
 * - `unavailable`: 429/5xx/network/timeout. The session may be perfectly
 *   valid, so signing the user out here would turn a Redis blip or a deploy
 *   into a forced logout. Callers surface a retryable error instead.
 */
type RefreshOutcome = 'ok' | 'expired' | 'unavailable';

let refreshPromise: Promise<RefreshOutcome> | null = null;

/** Refreshes the access token, coalescing concurrent 401s into one call. */
async function refreshAccessToken(): Promise<RefreshOutcome> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const csrf = getCsrfToken();
      const res = await fetchWithTimeout(
        `${API_BASE}/auth/refresh`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          },
          body: '{}',
        },
        REFRESH_TIMEOUT_MS,
      );

      if (res.status === 400 || res.status === 401 || res.status === 403) return 'expired';
      if (!res.ok) return 'unavailable';

      const body = (await res.json()) as ApiEnvelope<{ tokens: { accessToken: string } }>;
      setAccessToken(body.data.tokens.accessToken);
      return 'ok';
    } catch {
      return 'unavailable';
    } finally {
      // Release the lock on the next tick so callers can read the new token.
      setTimeout(() => {
        refreshPromise = null;
      }, 0);
    }
  })();

  return refreshPromise;
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Set false to skip the automatic refresh-and-retry on 401. */
  retryOnUnauthorized?: boolean;
  query?: Record<string, unknown>;
}

function buildUrl(path: string, query?: Record<string, unknown>): string {
  const url = `${API_BASE}${path}`;
  if (!query) return url;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }

  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<ApiEnvelope<T>> {
  // Endpoints that should not silently refresh-and-retry a 401: sign-in and
  // sign-up 401s mean bad credentials (refreshing is pointless), and the reset
  // link is unauthenticated. change-password IS retried: a stale access token
  // would otherwise surface as "Unauthorized" after 15 idle minutes. A wrong
  // current password 401s on the retry too, and the retry path never invokes
  // the logout handler, so the user stays signed in.
  const credentialRequest = ['/auth/login', '/auth/register', '/auth/reset-password'].includes(path);
  const { body, retryOnUnauthorized = !credentialRequest, query, headers, ...rest } = options;

  const isFormData = body instanceof FormData;
  const isIdempotentWrite =
    rest.method?.toUpperCase() === 'POST' && IDEMPOTENT_WRITES.some((pattern) => pattern.test(path));

  const res = await fetchWithTimeout(
    buildUrl(path, query),
    {
      ...rest,
      credentials: 'include',
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        'X-Session-Id': sessionId(),
        ...(getCsrfToken() ? { 'X-CSRF-Token': getCsrfToken()! } : {}),
        ...(isIdempotentWrite ? { 'Idempotency-Key': idempotencyKey('POST', path, body) } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
    },
    isFormData ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
  );

  if (res.status === 401 && retryOnUnauthorized) {
    const refreshed = await refreshAccessToken();
    if (refreshed === 'ok') return request<T>(path, { ...options, retryOnUnauthorized: false });
    if (refreshed === 'unavailable') {
      // The session was not rejected — the refresh itself could not reach a
      // healthy server. Keep the user signed in and let them retry.
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'We could not refresh your session right now. Please try again in a moment.');
    }

    setAccessToken(null);
    onUnauthorized?.();
  }

  if (res.status === 204) return { success: true, data: undefined as T };

  let payload: ApiEnvelope<T>;
  try {
    payload = (await res.json()) as ApiEnvelope<T>;
  } catch {
    if (res.status === 413) {
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Uploaded photos are too large. Keep total size under 4 MB per upload.');
    }
    throw new ApiError(res.status, 'NETWORK_ERROR', 'Could not reach the server. Please check your connection.');
  }

  if (!res.ok || payload.success === false) {
    throw new ApiError(
      res.status,
      payload.error?.code ?? 'ERROR',
      payload.error?.message ?? 'Something went wrong',
      payload.error?.details,
    );
  }

  return payload;
}

export const api = {
  get: <T>(path: string, query?: Record<string, unknown>) => request<T>(path, { method: 'GET', query }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  del: <T>(path: string, query?: Record<string, unknown>) => request<T>(path, { method: 'DELETE', query }),
  /** DELETE with a JSON body — for endpoints that require confirmation (e.g. password). */
  delWithBody: <T>(path: string, body?: unknown) => request<T>(path, { method: 'DELETE', body }),
  upload: <T>(path: string, form: FormData) => request<T>(path, { method: 'POST', body: form }),
};

/** Fire-and-forget analytics beacon; never blocks or throws into the UI. */
export function track(shopId: string, eventType: string, extra: Record<string, unknown> = {}) {
  void request(`/shops/${shopId}/track`, {
    method: 'POST',
    body: { eventType, sessionId: sessionId(), ...extra },
    retryOnUnauthorized: false,
  }).catch(() => undefined);
}
