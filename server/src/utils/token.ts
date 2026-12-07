import jwt, { type SignOptions } from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import { env } from '../config/env';
import type { UserRole } from '../models/User';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  email: string;
  type: 'access';
  sid: string;
  /**
   * Password epoch: `passwordChangedAt` in ms, or 0 if never changed.
   *
   * Compared exactly against the stored value on every request, so a password
   * change invalidates every token minted before it. An `iat`-based comparison
   * cannot do this reliably — `iat` has second precision, so a token issued in
   * the same second as the change is indistinguishable from one issued before.
   */
  pwc: number;
  iat?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
  type: 'refresh';
  sid: string;
  /** Password epoch; see AccessTokenPayload.pwc. */
  pwc: number;
  iat?: number;
}

/** The password epoch carried in tokens issued for this user. */
export function passwordEpoch(user: { passwordChangedAt?: Date | null }): number {
  return user.passwordChangedAt ? new Date(user.passwordChangedAt).getTime() : 0;
}

export function signAccessToken(user: {
  id: string;
  role: UserRole;
  email: string;
  passwordChangedAt?: Date | null;
  sessionId: string;
}): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    type: 'access',
    sid: user.sessionId,
    pwc: passwordEpoch(user),
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL,
    issuer: 'shopzy',
    audience: 'shopzy-client',
  } as SignOptions);
}

export function signRefreshToken(userId: string, pwc: number, sid: string): { token: string; jti: string } {
  const jti = randomUUID();
  const payload: RefreshTokenPayload = { sub: userId, jti, type: 'refresh', pwc, sid };
  const token = jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_TTL,
    issuer: 'shopzy',
    audience: 'shopzy-client',
  } as SignOptions);
  return { token, jti };
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: 'shopzy',
    audience: 'shopzy-client',
    algorithms: ['HS256'],
  }) as AccessTokenPayload;
  if (decoded.type !== 'access' || !validClaims(decoded)) throw new jwt.JsonWebTokenError('Invalid access token claims');
  return decoded;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET, {
    issuer: 'shopzy',
    audience: 'shopzy-client',
    algorithms: ['HS256'],
  }) as RefreshTokenPayload;
  if (decoded.type !== 'refresh' || !validClaims(decoded) || typeof decoded.jti !== 'string' || !/^[a-f\d-]{36}$/i.test(decoded.jti)) throw new jwt.JsonWebTokenError('Invalid refresh token claims');
  return decoded;
}

function validClaims(value: AccessTokenPayload | RefreshTokenPayload): boolean {
  return /^[a-f\d]{24}$/i.test(value.sub ?? '') && typeof value.sid === 'string' && /^[a-f\d-]{36}$/i.test(value.sid) && Number.isSafeInteger(value.pwc) && value.pwc >= 0;
}

/** Seconds until a refresh token expires. */
export function refreshTtlSeconds(): number {
  const ttl = env.JWT_REFRESH_TTL;
  const match = /^(\d+)([smhd])$/.exec(ttl);
  if (!match) return 7 * 24 * 3600;
  const value = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return value * (multipliers[unit] ?? 86400);
}

/**
 * True when a token predates the account's current password.
 *
 * Password resets must terminate sessions an attacker already holds, and a
 * stateless JWT cannot be revoked individually — so this is checked on use.
 * Tokens minted before this field existed carry no `pwc` claim; those are
 * treated as stale for any account that has since changed its password.
 */
export function isStaleAfterPasswordChange(
  tokenEpoch: number | undefined,
  passwordChangedAt: Date | undefined | null,
): boolean {
  const current = passwordChangedAt ? new Date(passwordChangedAt).getTime() : 0;
  return (tokenEpoch ?? 0) !== current;
}
