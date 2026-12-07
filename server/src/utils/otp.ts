import crypto from 'crypto';
import { env, isProd } from '../config/env';
import { logger } from '../config/logger';
import { AuthState } from '../models/AuthState';
import { User } from '../models/User';
import { passwordEpoch } from './token';
import { ApiError } from './ApiError';
import { sendSms } from '../services/delivery.service';

export const otpStateId = (purpose: string, identity: string) => `otp:${crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(`${purpose}:${identity}`).digest('hex')}`;

function hashCode(code: string, identity: string): string {
  return crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(`${identity}:${code}`).digest('hex');
}

function generateCode(): string {
  // 6 digits, cryptographically random.
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

/**
 * Issues an OTP with a 5 minute TTL and at most 3 verification attempts.
 * Only the HMAC of the code is stored. In non-production the code is returned
 * so the flow is demonstrable without an SMS provider.
 */
export async function issueOtp(purpose: string, identity: string): Promise<{ devCode?: string; expiresIn: number }> {
  const code = generateCode();
  const id = otpStateId(purpose, identity);
  const version = crypto.randomUUID();
  const user = await User.findOne({ phone: identity, isActive: true }).select('_id passwordChangedAt').lean();
  const now = new Date();
  try {
    await AuthState.findOneAndUpdate(
      { _id: id, createdAt: { $lte: new Date(now.getTime() - 60_000) } },
      { $set: { kind: 'otp', codeHash: hashCode(code, identity), attempts: 0, version, userId: user?._id, epoch: passwordEpoch(user ?? {}), createdAt: now, expiresAt: new Date(now.getTime() + env.OTP_TTL_SECONDS * 1000) } },
      { upsert: true, new: true },
    );
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw ApiError.tooMany('Please wait a minute before requesting another code.');
    throw error;
  }

  try {
    await sendSms(identity, `Your SHOPZY verification code is ${code}. It expires in ${Math.ceil(env.OTP_TTL_SECONDS / 60)} minutes. Do not share this code.`);
  } catch (error) {
    await AuthState.deleteOne({ _id: id, version });
    throw error;
  }
  logger.info('OTP issued', { purpose, identity: identity.replace(/\d(?=\d{4})/g, '*') });

  return { expiresIn: env.OTP_TTL_SECONDS, ...(!isProd && env.SMS_PROVIDER === 'development' ? { devCode: code } : {}) };
}

export async function verifyOtp(purpose: string, identity: string, code: string) {
  const id = otpStateId(purpose, identity);
  // Reserve an attempt atomically before comparing. Parallel guesses cannot all
  // read the same counter and overwrite one another's increments.
  const record = await AuthState.findOneAndUpdate(
    { _id: id, kind: 'otp', expiresAt: { $gt: new Date() }, attempts: { $lt: env.OTP_MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } }, { new: true },
  );
  if (!record) throw ApiError.badRequest('Code expired, already used, or attempt limit reached. Please request a new code.');

  const expected = Buffer.from(record.codeHash!);
  const actual = Buffer.from(hashCode(code, identity));
  const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

  if (!matches) {
    throw ApiError.badRequest('Incorrect OTP');
  }

  const consumed = await AuthState.findOneAndDelete({ _id: id, version: record.version, expiresAt: { $gt: new Date() } });
  if (!consumed) throw ApiError.badRequest('Code already used. Please request a new code.');
  return { userId: consumed.userId, epoch: consumed.epoch };
}
