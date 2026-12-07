import { env, isProd } from '../config/env';
import { ApiError } from '../utils/ApiError';

export async function sendSms(phone: string, message: string): Promise<void> {
  if (env.SMS_PROVIDER === 'development') {
    if (isProd) throw new ApiError(503, 'SMS delivery is not configured', 'DELIVERY_UNAVAILABLE');
    return;
  }
  try {
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: `+91${phone}`, From: env.TWILIO_FROM, Body: message }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('SMS provider rejected the request');
    const result = await response.json() as { sid?: string; status?: string };
    if (!result.sid || result.status === 'failed' || result.status === 'undelivered') throw new Error('SMS was not accepted');
  } catch {
    // Provider responses can contain credentials, phone numbers or message text.
    throw new ApiError(503, 'Could not send your message. Please try again later.', 'DELIVERY_UNAVAILABLE');
  }
}

export async function sendResetEmail(email: string, resetUrl: string): Promise<void> {
  if (env.EMAIL_PROVIDER === 'development') {
    if (isProd) throw new ApiError(503, 'Email delivery is not configured', 'DELIVERY_UNAVAILABLE');
    return;
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [email], subject: 'Reset your SHOPZY password', text: `Reset your SHOPZY password using this link:\n\n${resetUrl}\n\nThis link expires in 15 minutes and can be used once. If you did not request this, ignore this email.` }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('Email provider rejected the request');
    const result = await response.json() as { id?: string };
    if (!result.id) throw new Error('Email was not accepted');
  } catch {
    throw new ApiError(503, 'Could not send your message. Please try again later.', 'DELIVERY_UNAVAILABLE');
  }
}
