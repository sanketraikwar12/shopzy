import { Schema, model } from 'mongoose';

const priceReportSchema = new Schema({
  shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
  itemId: { type: Schema.Types.ObjectId, required: true },
  reporterId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  itemName: { type: String, required: true },
  listedPrice: { type: Number, required: true },
  observedPrice: Number,
  reason: { type: String, required: true, maxlength: 500 },
  status: { type: String, enum: ['open', 'resolved'], default: 'open', required: true },
  resolvedAt: Date,
}, { timestamps: true });
priceReportSchema.index({ shopId: 1, itemId: 1, reporterId: 1 }, { unique: true, partialFilterExpression: { status: 'open' } });
export const PriceReport = model('PriceReport', priceReportSchema);
