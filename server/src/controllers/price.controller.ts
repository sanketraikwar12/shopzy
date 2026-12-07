import { Shop } from '../models/Shop';
import { PriceReport } from '../models/PriceReport';
import { assertCanManage, invalidateShop } from '../services/shop.service';
import { serializeShopForOwner } from '../services/shop.serializer';
import { ApiError } from '../utils/ApiError';
import { asyncHandler } from '../utils/asyncHandler';
import { created, ok } from '../utils/response';

export const confirm = asyncHandler(async (req, res) => {
  const shop = await assertCanManage(req.params.id, req.user!);
  const now = new Date();
  await Shop.updateOne({ _id: shop._id }, { $set: { 'pricing.items.$[].priceConfirmedAt': now } });
  await invalidateShop(shop.slug);
  const updated = await Shop.findById(shop._id).lean();
  return ok(res, serializeShopForOwner(updated!));
});

export const report = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({ _id: req.params.id, isActive: true, 'verification.status': 'verified' }).lean();
  if (!shop) throw ApiError.notFound('Shop not found');
  const item = shop.pricing.items.find((entry) => String(entry._id) === req.body.itemId);
  if (!item) throw ApiError.notFound('Price item not found');
  if (String(shop.ownerId) === req.user!.id) throw ApiError.badRequest('You can edit your own prices directly');
  const record = await PriceReport.findOneAndUpdate(
    { shopId: shop._id, itemId: item._id, reporterId: req.user!.id, status: 'open' },
    { $setOnInsert: { reason: req.body.reason, observedPrice: req.body.observedPrice, itemName: item.name, listedPrice: item.price } },
    { upsert: true, new: true, runValidators: true },
  );
  return created(res, { id: String(record._id), message: 'Report sent to the shop owner for review.' });
});

export const list = asyncHandler(async (req, res) => {
  await assertCanManage(req.params.id, req.user!);
  const reports = await PriceReport.find({ shopId: req.params.id, status: 'open' }).sort({ createdAt: -1 }).limit(100).lean();
  return ok(res, reports.map((record) => ({ id: String(record._id), itemId: String(record.itemId), itemName: record.itemName, listedPrice: record.listedPrice, observedPrice: record.observedPrice, reason: record.reason, createdAt: record.createdAt })));
});

export const resolve = asyncHandler(async (req, res) => {
  await assertCanManage(req.params.id, req.user!);
  const record = await PriceReport.findOneAndUpdate({ _id: req.params.reportId, shopId: req.params.id, status: 'open' }, { $set: { status: 'resolved', resolvedAt: new Date() } });
  if (!record) throw ApiError.notFound('Open report not found');
  return ok(res, { message: 'Report resolved' });
});
