import { Router } from 'express';
import * as ctrl from '../controllers/auth.controller';
import { requireAuth } from '../middleware/auth';
import { authIpLimiter, authLimiter, otpDayIpLimiter, otpDayPhoneLimiter, otpLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  requestOtpSchema,
  resetPasswordSchema,
  updateLocationSchema,
  updateProfileSchema,
  verifyOtpSchema,
} from '../validators/auth.validator';

const router = Router();
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

router.post('/register', authIpLimiter, authLimiter, otpDayIpLimiter, validate({ body: registerSchema }), otpDayPhoneLimiter, ctrl.register);
router.post('/login', authIpLimiter, authLimiter, validate({ body: loginSchema }), ctrl.login);
// Refresh and logout fire automatically (session restore, tab close, retry
// paths). They must not consume the credential budget or a shared CGNAT
// address would exhaust it for every user behind it — only the coarse
// per-connection backstop applies.
router.post('/refresh', authIpLimiter, validate({ body: refreshSchema }), ctrl.refresh);
router.post('/logout', authIpLimiter, validate({ body: refreshSchema }), ctrl.logout);

router.post(
  '/otp/request',
  authIpLimiter,
  otpDayIpLimiter,
  authLimiter,
  validate({ body: requestOtpSchema }),
  otpLimiter,
  otpDayPhoneLimiter,
  ctrl.requestOtp,
);
router.post('/verify-phone', authIpLimiter, authLimiter, validate({ body: verifyOtpSchema }), ctrl.verifyPhone);

router.post(
  '/forgot-password',
  authIpLimiter,
  otpDayIpLimiter,
  authLimiter,
  validate({ body: forgotPasswordSchema }),
  otpDayPhoneLimiter,
  ctrl.forgotPassword,
);
router.post('/reset-password', authIpLimiter, validate({ body: resetPasswordSchema }), ctrl.resetPassword);
router.post('/change-password', requireAuth, authLimiter, validate({ body: changePasswordSchema }), ctrl.changePassword);

router.get('/me', requireAuth, ctrl.me);
router.put('/me', requireAuth, validate({ body: updateProfileSchema }), ctrl.updateMe);
router.put('/me/location', requireAuth, validate({ body: updateLocationSchema }), ctrl.updateLocation);

export default router;
