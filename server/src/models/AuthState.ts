import { Schema, model } from 'mongoose';

/** Security state must survive cache eviction/restarts and be shared by every API replica. */
const schema = new Schema({
  _id: { type: String, required: true },
  kind: { type: String, enum: ['session', 'reset', 'otp'], required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User' },
  epoch: { type: Number, default: 0 },
  tokenId: String,
  codeHash: String,
  version: String,
  attempts: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ userId: 1, kind: 1 });
export const AuthState = model('AuthState', schema);
