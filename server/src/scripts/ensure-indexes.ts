import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { env } from '../config/env';
import { logger } from '../config/logger';
// Importing every model file registers its schema and declared indexes with
// mongoose; importing from ./models/index would miss models not re-exported there.
import '../models/AnalyticsEvent';
import '../models/AuditLog';
import '../models/AuthState';
import '../models/Category';
import '../models/PriceReport';
import '../models/Review';
import '../models/Shop';
import '../models/User';

/**
 * Deploy-time index reconciler.
 *
 * Production never calls syncIndexes() during boot (config/db.ts), so schema
 * index changes would otherwise never reach the database. Run this as a
 * one-shot deploy/migrate job *before* rolling out new API pods:
 *
 *   npm run db:indexes        # tsx, for local / staging
 *   npm run db:indexes:prod   # compiled dist, for production images
 *
 * syncIndexes() creates missing indexes, rebuilds ones whose options changed,
 * and drops indexes that are no longer declared. That makes it the canonical
 * "migration" for index-only schema changes.
 */
async function ensureIndexes() {
  if (!env.MONGODB_URI) {
    logger.error('MONGODB_URI is required to reconcile indexes');
    process.exitCode = 1;
    return;
  }

  await connectDatabase();
  logger.info('Reconciling model indexes', { database: mongoose.connection.name });

  const models = Object.values(mongoose.models);
  let failed = false;

  // Sequential on purpose: index builds are IO-heavy and a text-index rebuild
  // on a large collection should not compete with other model rebuilds.
  for (const model of models.sort((a, b) => a.modelName.localeCompare(b.modelName))) {
    try {
      const dropped = await model.syncIndexes();
      const indexes = await model.listIndexes();
      logger.info('Indexes reconciled', {
        model: model.modelName,
        indexes: indexes.map((i) => i.name),
        dropped,
      });
    } catch (err) {
      failed = true;
      logger.error('Index reconciliation failed', {
        model: model.modelName,
        err: (err as Error).message,
      });
    }
  }

  if (failed) process.exitCode = 1;
}

ensureIndexes()
  .catch((err) => {
    logger.error('Index reconciliation crashed', { err: (err as Error).message, stack: (err as Error).stack });
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDatabase().catch(() => undefined);
  });
