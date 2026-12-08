import dotenv from 'dotenv';
import os from 'os';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const isVercelRuntime = process.env.VERCEL === '1';

export function resolveVercelOrigins(envVars: NodeJS.ProcessEnv = process.env): string {
  const hosts = [envVars.VERCEL_PROJECT_PRODUCTION_URL, envVars.VERCEL_URL]
    .filter((host): host is string => Boolean(host?.trim()))
    .map((host) => (host.startsWith('http://') || host.startsWith('https://') ? host : `https://${host.trim()}`));
  return hosts.length ? [...new Set(hosts)].join(',') : 'http://localhost:5173';
}

export function resolveVercelAppUrl(envVars: NodeJS.ProcessEnv = process.env): string {
  const host = envVars.VERCEL_PROJECT_PRODUCTION_URL?.trim() || envVars.VERCEL_URL?.trim();
  if (!host) return 'http://localhost:5173';
  return host.startsWith('http://') || host.startsWith('https://') ? host : `https://${host}`;
}

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : v === 'true' || v === '1'));

const num = (def: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : Number(v)))
    .refine((v) => !Number.isNaN(v), 'must be a number');

const str = (def: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : v));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: num(4000),
  API_PREFIX: str('/api/v1'),
  CLIENT_ORIGIN: str(isVercelRuntime ? resolveVercelOrigins() : 'http://localhost:5173'),

  MONGODB_URI: str(''),
  REDIS_URL: str(''),

  JWT_ACCESS_SECRET: str('dev-access-secret-please-change-me-32-chars'),
  JWT_REFRESH_SECRET: str('dev-refresh-secret-please-change-me-32-chars'),
  JWT_ACCESS_TTL: str('15m'),
  JWT_REFRESH_TTL: str('7d'),
  BCRYPT_ROUNDS: num(12).refine((v) => v >= 4 && v <= 15, 'BCRYPT_ROUNDS must be between 4 and 15'),

  OTP_TTL_SECONDS: num(300),
  OTP_MAX_ATTEMPTS: num(3),
  SMS_PROVIDER: z.enum(['development', 'twilio']).default('development'),
  TWILIO_ACCOUNT_SID: str(''),
  TWILIO_AUTH_TOKEN: str(''),
  TWILIO_FROM: str(''),
  EMAIL_PROVIDER: z.enum(['development', 'resend']).default('development'),
  RESEND_API_KEY: str(''),
  EMAIL_FROM: str(''),
  APP_URL: z.string().url().default(isVercelRuntime ? resolveVercelAppUrl() : 'http://localhost:5173'),

  STORAGE_DRIVER: z.enum(['local', 'cloudinary', 'vercel_blob']).default(process.env.BLOB_READ_WRITE_TOKEN ? 'vercel_blob' : 'local'),
  BLOB_READ_WRITE_TOKEN: str(''),
  CLOUDINARY_CLOUD_NAME: z.string().regex(/^[a-zA-Z0-9_-]*$/).default(''),
  CLOUDINARY_API_KEY: str(''),
  CLOUDINARY_API_SECRET: str(''),
  UPLOAD_DIR: str('uploads'),
  MAX_UPLOAD_MB: num(5),

  RATE_LIMIT_GENERAL: num(100),
  RATE_LIMIT_AUTH: num(5),
  RATE_LIMIT_SEARCH: num(10),

  SEED_ADMIN_EMAIL: str('admin@shopzy.in'),
  SEED_ADMIN_PASSWORD: str('Admin@1234'),

  TRUST_PROXY: bool(isVercelRuntime),

  // Set to true *only* for a single-replica deployment that intentionally runs
  // without Redis. Rate limits and idempotency locks then live in process memory
  // and reset on restart; multi-replica setups must set REDIS_URL.
  SINGLE_INSTANCE: bool(false),
  METRICS_TOKEN: str(''),
  ERROR_WEBHOOK_URL: str(''),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
export const isDev = env.NODE_ENV === 'development';

/** Uses writable `/tmp` on read-only serverless deployments such as Vercel. */
export function resolveUploadRoot(uploadDir = env.UPLOAD_DIR, vercel = Boolean(process.env.VERCEL)): string {
  if (vercel && !path.isAbsolute(uploadDir)) {
    return path.resolve(os.tmpdir(), uploadDir);
  }
  return path.resolve(process.cwd(), uploadDir);
}

const missingProviderSettings: string[] = [];
if (env.SMS_PROVIDER === 'twilio') {
  for (const name of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM'] as const) if (!env[name]) missingProviderSettings.push(name);
}
if (env.EMAIL_PROVIDER === 'resend') {
  for (const name of ['RESEND_API_KEY', 'EMAIL_FROM'] as const) if (!env[name]) missingProviderSettings.push(name);
}
if (env.STORAGE_DRIVER === 'cloudinary') {
  for (const name of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const) if (!env[name]) missingProviderSettings.push(name);
}
if (env.STORAGE_DRIVER === 'vercel_blob' && !env.BLOB_READ_WRITE_TOKEN) {
  missingProviderSettings.push('BLOB_READ_WRITE_TOKEN');
}
if (missingProviderSettings.length) {
  console.error(`Missing provider configuration: ${missingProviderSettings.join(', ')}`);
  process.exit(1);
}

if (isProd) {
  const fatal: string[] = [];

  const DEFAULTS = [
    'dev-access-secret-please-change-me-32-chars',
    'dev-refresh-secret-please-change-me-32-chars',
    'change-me-access-secret-min-32-characters-long',
    'change-me-refresh-secret-min-32-characters-long',
    'local-dev-access-secret-change-me-32chars',
    'local-dev-refresh-secret-change-me-32chars',
  ];

  // Length matters as much as novelty: a short but custom secret is brute
  // forceable, and the previous check only rejected the two literal defaults.
  const MIN_SECRET_LENGTH = 32;
  const secrets: Array<[string, string]> = [
    ['JWT_ACCESS_SECRET', env.JWT_ACCESS_SECRET],
    ['JWT_REFRESH_SECRET', env.JWT_REFRESH_SECRET],
  ];

  for (const [name, value] of secrets) {
    if (DEFAULTS.includes(value)) fatal.push(`${name} is still set to a documented default.`);
    else if (value.length < MIN_SECRET_LENGTH) {
      fatal.push(`${name} must be at least ${MIN_SECRET_LENGTH} characters (got ${value.length}).`);
    }
  }

  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    fatal.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ, or a refresh token can be replayed as an access token.');
  }

  if (!env.MONGODB_URI) fatal.push('MONGODB_URI is required in production.');
  if ((env.SMS_PROVIDER === 'twilio' || env.EMAIL_PROVIDER === 'resend') && !env.APP_URL.startsWith('https://')) {
    fatal.push('APP_URL must use HTTPS for production reset links.');
  }

  // Low round counts are legitimate in tests (speed) but not in production.
  if (env.BCRYPT_ROUNDS < 10) {
    fatal.push(`BCRYPT_ROUNDS must be at least 10 in production (got ${env.BCRYPT_ROUNDS}).`);
  }

  if (env.CLIENT_ORIGIN.split(',').some((o) => o.trim() === '*')) {
    fatal.push('CLIENT_ORIGIN cannot be "*" when credentials are allowed.');
  }

  // Without Redis, rate limits and idempotency locks are per-process. That is
  // only safe when the operator has explicitly confirmed a single replica.
  if (!env.REDIS_URL && !env.SINGLE_INSTANCE) {
    fatal.push(
      'REDIS_URL is required in production so rate limits and idempotency locks are shared across replicas. ' +
        'Set SINGLE_INSTANCE=true to explicitly run one replica without Redis.',
    );
  }
  if (env.REDIS_URL && env.SINGLE_INSTANCE) {
    console.warn('WARNING: SINGLE_INSTANCE=true is set while REDIS_URL is configured; REDIS_URL wins.');
  }

  if (fatal.length) {
    console.error(`FATAL: refusing to start in production:\n  - ${fatal.join('\n  - ')}`);
    process.exit(1);
  }

  // A warning, not a fatal: the API never reads this value at runtime, so it
  // must not block boot. The seed script refuses to use it instead.
  if (env.SEED_ADMIN_PASSWORD === 'Admin@1234') {
    console.warn('WARNING: SEED_ADMIN_PASSWORD is the documented default. Seeding will be refused until it is changed.');
  }
}
