import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { AuthState } from '../models/AuthState';
import { sendResetEmail, sendSms } from './delivery.service';
import { env, isDev, isTest } from '../config/env';
import { enqueueBackgroundJob } from '../utils/jobs';
import { logger } from '../config/logger';
import { User, type IUser } from '../models/User';
import { ApiError } from '../utils/ApiError';
import { cache } from '../utils/cache';
import { issueOtp, verifyOtp } from '../utils/otp';
import {
  refreshTtlSeconds,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  isStaleAfterPasswordChange,
  passwordEpoch,
} from '../utils/token';
import type { LoginInput, RegisterInput } from '../validators/auth.validator';
import { phone as phoneSchema } from '../validators/common';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export interface AuthResult {
  user: Record<string, unknown>;
  tokens: AuthTokens;
}

const resetKey = (token: string) => `pwreset:${crypto.createHash('sha256').update(token).digest('hex')}`;

async function issueTokens(user: IUser, rotation?: { sid: string; previousJti: string }): Promise<AuthTokens> {
  const sid = rotation?.sid ?? crypto.randomUUID();
  const { token: refreshToken, jti } = signRefreshToken(String(user._id), passwordEpoch(user), sid);
  const state = { kind: 'session', userId: user._id, epoch: passwordEpoch(user), tokenId: jti, expiresAt: new Date(Date.now() + refreshTtlSeconds() * 1000) };
  if (rotation) {
    const rotated = await AuthState.findOneAndUpdate({ _id: `session:${sid}`, kind: 'session', userId: user._id, tokenId: rotation.previousJti, epoch: passwordEpoch(user), expiresAt: { $gt: new Date() } }, { $set: state });
    if (!rotated) throw ApiError.unauthorized('Session has expired or this refresh token was already used');
  } else {
    await AuthState.create({ _id: `session:${sid}`, ...state });
  }
  const accessToken = signAccessToken({
    id: String(user._id),
    role: user.role,
    email: user.email,
    passwordChangedAt: user.passwordChangedAt,
    sessionId: sid,
  });
  return { accessToken, refreshToken, expiresIn: env.JWT_ACCESS_TTL };
}

export async function register(input: RegisterInput): Promise<AuthResult & { otp?: { devCode?: string; deliveryFailed?: boolean } }> {
  const existing = await User.findOne({ $or: [{ email: input.email }, { phone: input.phone }] })
    .select('_id email phone')
    .lean();

  if (existing) {
    throw ApiError.conflict(
      existing.email === input.email ? 'An account with this email already exists' : 'This phone number is already registered',
    );
  }

  const user = await User.create({
    email: input.email,
    phone: input.phone,
    passwordHash: input.password, // hashed by the pre-save hook
    role: input.role,
    profile: { firstName: input.firstName, lastName: input.lastName },
  });

  let otp: { devCode?: string; deliveryFailed?: boolean };
  try {
    otp = await issueOtp('verify_phone', input.phone);
  } catch {
    // The account exists now; a failed SMS must not fail the signup. The
    // customer can sign in and request a new code from the profile screen.
    otp = { deliveryFailed: true };
    logger.error('Signup OTP delivery failed; verification can be retried');
  }

  logger.info('User registered', { userId: String(user._id), role: user.role });

  return { user: user.toJSON(), tokens: await issueTokens(user), otp: { ...(isDev ? { devCode: otp.devCode } : {}), deliveryFailed: otp.deliveryFailed ?? false } };
}

export async function login(input: LoginInput): Promise<AuthResult> {
  const identifier = input.identifier.trim().toLowerCase();
  const normalizedPhone = phoneSchema.safeParse(identifier);
  const query = normalizedPhone.success ? { phone: normalizedPhone.data } : { email: identifier };

  const user = await User.findOne(query).select('+passwordHash');

  // Same generic message either way — no user enumeration (OWASP A07).
  if (!user) throw ApiError.unauthorized('Invalid credentials');
  if (!user.isActive) throw ApiError.forbidden('This account has been deactivated. Contact support.');

  const matches = await user.comparePassword(input.password);
  if (!matches) throw ApiError.unauthorized('Invalid credentials');

  user.lastLoginAt = new Date();
  await user.save({ validateBeforeSave: false });

  return { user: user.toJSON(), tokens: await issueTokens(user) };
}

export async function refresh(token: string): Promise<AuthTokens> {
  const payload = verifyRefreshToken(token);

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive) throw ApiError.unauthorized('Account is unavailable');

  // A password change signs every older session out, including this one.
  if (isStaleAfterPasswordChange(payload.pwc, user.passwordChangedAt)) {
    throw ApiError.unauthorized('Password was changed, please sign in again');
  }

  return issueTokens(user, { sid: payload.sid, previousJti: payload.jti });
}

export async function logout(token?: string): Promise<void> {
  if (!token) return;
  let payload;
  try { payload = verifyRefreshToken(token); } catch { return; }
  // Database failures must not masquerade as a completed logout.
  await AuthState.deleteOne({ _id: `session:${payload.sid}`, userId: payload.sub });
}

export async function sendPhoneOtp(phone: string, purpose: 'verify_phone' | 'reset_password') {
  const exists = await User.exists({ phone, isActive: true });
  if (!exists) {
    // Do not reveal whether the number is registered.
    return { expiresIn: env.OTP_TTL_SECONDS };
  }
  return issueOtp(purpose, phone);
}

export async function confirmPhoneOtp(phone: string, code: string, purpose: 'verify_phone' | 'reset_password') {
  const verified = await verifyOtp(purpose, phone, code);
  const user = await User.findOne({ phone, isActive: true });
  if (!user || String(user._id) !== String(verified.userId) || passwordEpoch(user) !== verified.epoch) throw ApiError.badRequest('This code is no longer valid. Request a new code.');

  if (purpose === 'verify_phone') {
    await User.updateOne({ phone }, { $set: { isPhoneVerified: true, isVerified: true } });
    return { verified: true as const };
  }

  // Password reset: hand back a short-lived single-use token.
  const resetToken = await createResetToken(user);
  return { verified: true as const, resetToken };
}

export async function forgotPassword(identifier: string): Promise<{ resetToken?: string }> {
  const value = identifier.trim().toLowerCase();
  const normalizedPhone = phoneSchema.safeParse(value);
  const query = normalizedPhone.success ? { phone: normalizedPhone.data } : { email: value };
  const user = await User.findOne({ ...query, isActive: true });

  // Always respond identically to avoid account enumeration.
  if (!user) return {};

  // Per-account cooldown. IP and identity limiters cannot stop a distributed
  // pattern from flooding one inbox with reset links, and every SMS reset
  // costs real money. Respond exactly like success — and like an unknown
  // address — so the throttle itself is not an enumeration oracle.
  try {
    if (!(await cache.setIfAbsent(`pwreset:cooldown:${user._id}`, 1, 10 * 60))) return {};
  } catch (err) {
    // Cache outage: the route's daily caps still bound cost, and locking a
    // legitimate user out of recovery is the worse failure.
    logger.warn('Password-reset cooldown unavailable', { err: (err as Error).message });
  }

  const resetToken = await createResetToken(user);

  logger.info('Password reset requested', { userId: String(user._id) });
  const byPhone = normalizedPhone.success;
  const developmentDelivery = (byPhone ? env.SMS_PROVIDER : env.EMAIL_PROVIDER) === 'development';
  if (isDev && developmentDelivery) return { resetToken };
  const link = new URL('/reset-password', env.APP_URL);
  link.searchParams.set('token', resetToken);

  const deliver = async () => {
    try {
      if (byPhone) await sendSms(user.phone!, `Reset your SHOPZY password: ${link.toString()} (expires in 15 minutes). Ignore this if you did not request it.`);
      else await sendResetEmail(user.email!, link.toString());
    } catch {
      await AuthState.deleteOne({ _id: resetKey(resetToken) });
      // Preserve the same public response for existing and unknown accounts.
      logger.error('Password reset delivery failed', { channel: byPhone ? 'sms' : 'email' });
    }
  };

  // Reset delivery is best-effort and must not add SMS/email latency to the
  // request. Tests keep the inline path so they can assert on fetch calls.
  if (isTest) await deliver();
  else enqueueBackgroundJob('password-reset-delivery', deliver);
  return {};
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const state = await AuthState.findOneAndDelete({ _id: resetKey(token), kind: 'reset', expiresAt: { $gt: new Date() } });
  if (!state?.userId) throw ApiError.badRequest('This reset link is invalid or has expired');
  await replacePassword(String(state.userId), state.epoch, newPassword);
  logger.info('Password reset completed', { userId: String(state.userId) });
}

async function createResetToken(user: IUser): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  await AuthState.create({ _id: resetKey(token), kind: 'reset', userId: user._id, epoch: passwordEpoch(user), expiresAt: new Date(Date.now() + 900_000) });
  return token;
}

async function replacePassword(userId: string, epoch: number, password: string): Promise<IUser> {
  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
  const user = await User.findOneAndUpdate(
    { _id: userId, isActive: true, passwordChangedAt: epoch ? new Date(epoch) : null },
    { $set: { passwordHash, passwordChangedAt: new Date(Math.max(Date.now(), epoch + 1)) } },
    { new: true },
  );
  if (!user) throw ApiError.badRequest('Account credentials have changed. Please sign in or request a new reset link.');
  await AuthState.deleteMany({ userId, epoch, kind: { $in: ['session', 'reset', 'otp'] } });
  return user;
}

/**
 * Changes the password and returns a fresh token pair.
 *
 * The password change invalidates every previously issued token, so the caller
 * needs new ones or it would log itself out along with the other sessions.
 */
export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<AuthTokens> {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) throw ApiError.notFound('User not found');

  const matches = await user.comparePassword(currentPassword);
  if (!matches) throw ApiError.unauthorized('Current password is incorrect');

  const updated = await replacePassword(userId, passwordEpoch(user), newPassword);

  logger.info('Password changed', { userId });

  return issueTokens(updated);
}
