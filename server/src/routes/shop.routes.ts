import { Router } from 'express';
import { z } from 'zod';
import * as priceCtrl from '../controllers/price.controller';
import { assertCanManage } from '../services/shop.service';
import { asyncHandler } from '../utils/asyncHandler';
import * as ctrl from '../controllers/shop.controller';
import * as reviewCtrl from '../controllers/review.controller';
import { idempotency } from '../middleware/idempotency';
import { optionalAuth, requireAuth, requireOwner } from '../middleware/auth';
import { searchLimiter, trackLimiter, writeLimiter } from '../middleware/rateLimit';
import { imageUpload } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { objectIdParam, slugParam } from '../validators/common';
import {
  autocompleteQuery,
  createShopSchema,
  deleteImageQuery,
  nearbyQuery,
  priceComparisonQuery,
  priceReportSchema,
  searchShopsQuery,
  shopDetailQuery,
  trackEventSchema,
  updateShopSchema,
} from '../validators/shop.validator';
import { createReviewSchema, listReviewsQuery } from '../validators/review.validator';

const router = Router();

// --- Discovery (public) ------------------------------------------------------
router.get('/', searchLimiter, optionalAuth, validate({ query: searchShopsQuery }), ctrl.search);
router.get('/suggest', searchLimiter, validate({ query: autocompleteQuery }), ctrl.suggest);
router.get('/trending', ctrl.trending);
router.get('/compare', searchLimiter, validate({ query: priceComparisonQuery }), ctrl.comparePrices);
router.get('/nearby', searchLimiter, validate({ query: nearbyQuery }), ctrl.nearby);

// --- Owner-scoped listing (must precede /:slug) ------------------------------
router.get('/mine', requireAuth, requireOwner, ctrl.listMine);

// --- Shop detail (public) ----------------------------------------------------
router.get('/:slug', optionalAuth, validate({ params: slugParam, query: shopDetailQuery }), ctrl.getBySlug);
router.get('/:slug/similar', validate({ params: slugParam }), ctrl.getSimilar);

// --- Reviews nested under a shop --------------------------------------------
// optionalAuth so the response can flag the caller's own review (`isMine`).
router.get(
  '/:id/reviews',
  optionalAuth,
  validate({ params: objectIdParam, query: listReviewsQuery }),
  reviewCtrl.listForShop,
);
router.post(
  '/:id/reviews',
  requireAuth,
  writeLimiter,
  idempotency,
  validate({ params: objectIdParam, body: createReviewSchema }),
  reviewCtrl.create,
);

// --- Mutations ---------------------------------------------------------------
router.post('/', requireAuth, requireOwner, writeLimiter, idempotency, validate({ body: createShopSchema }), ctrl.create);
router.put('/:id', requireAuth, writeLimiter, validate({ params: objectIdParam, body: updateShopSchema }), ctrl.update);
router.delete('/:id', requireAuth, validate({ params: objectIdParam }), ctrl.remove);
router.post('/:id/prices/confirm', requireAuth, writeLimiter, validate({ params: objectIdParam }), priceCtrl.confirm);
router.post('/:id/price-reports', requireAuth, writeLimiter, idempotency, validate({ params: objectIdParam, body: priceReportSchema }), priceCtrl.report);
router.get('/:id/price-reports', requireAuth, validate({ params: objectIdParam }), priceCtrl.list);
router.put('/:id/price-reports/:reportId/resolve', requireAuth, writeLimiter, validate({ params: objectIdParam.extend({ reportId: z.string().regex(/^[a-f\d]{24}$/i) }) }), priceCtrl.resolve);

router.get('/:id/analytics', requireAuth, validate({ params: objectIdParam }), ctrl.analytics);
router.post('/:id/track', trackLimiter, optionalAuth, validate({ params: objectIdParam, body: trackEventSchema }), ctrl.track);
router.post('/:id/claim', requireAuth, writeLimiter, idempotency, validate({ params: objectIdParam }), ctrl.claim);

router.post(
  '/:id/images',
  requireAuth,
  writeLimiter,
  validate({ params: objectIdParam }),
  asyncHandler(async (req, _res, next) => { await assertCanManage(req.params.id, req.user!); next(); }),
  imageUpload.array('images', 10),
  ctrl.uploadImages,
);
// The photo URL travels as a query parameter, not a path segment: it contains
// slashes, and `%2F` inside a path is rejected or silently rewritten by many
// reverse proxies and CDNs.
router.delete(
  '/:id/images',
  requireAuth,
  validate({ params: objectIdParam, query: deleteImageQuery }),
  ctrl.deleteImage,
);

export default router;
