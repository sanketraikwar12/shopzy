import mongoose from 'mongoose';
import { env, isProd } from './env';
import { logger } from './logger';

const isServerless = Boolean(process.env.VERCEL);

let memoryServer: { stop: () => Promise<unknown> } | null = null;
let connecting: Promise<typeof mongoose> | null = null;
let listenersBound = false;

/**
 * Resolves the Mongo connection string.
 * If MONGODB_URI is not provided outside production we spin up an ephemeral
 * in-memory MongoDB so the project runs with zero local infrastructure.
 */
async function resolveUri(): Promise<string> {
  if (env.MONGODB_URI) return env.MONGODB_URI;
  if (isProd) throw new Error('MONGODB_URI must be set in production');

  logger.warn('MONGODB_URI not set — starting in-memory MongoDB (data is not persisted)');
  // Indirect module name keeps production serverless bundlers from tracing dev-only binaries.
  const memoryServerPkg = 'mongodb-memory-server';
  const { MongoMemoryServer } = require(memoryServerPkg);
  const server = await MongoMemoryServer.create({ instance: { dbName: 'shopzy' } });
  memoryServer = server;
  return server.getUri('shopzy');
}

export async function connectDatabase(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) return mongoose;
  if (connecting) return connecting;

  connecting = (async () => {
    const uri = await resolveUri();

    mongoose.set('strictQuery', true);
    if (!isProd) mongoose.set('debug', false);

    if (!listenersBound) {
      listenersBound = true;
      mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
      mongoose.connection.on('error', (err) => logger.error('MongoDB error', { err: err.message }));
      mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
    }

    await mongoose.connect(uri, {
      maxPoolSize: isServerless ? 10 : 50,
      minPoolSize: isServerless ? 0 : 5,
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      retryWrites: true,
    });

    // Build indexes eagerly in dev/test; in production this is a migration step.
    // A failed sync leaves queries that depend on an index (e.g. $geoNear needs
    // the 2dsphere index) failing at request time, so surface it loudly instead.
    if (!isProd) {
      await mongoose.connection.syncIndexes?.().catch((err: Error) => {
        logger.error('Index sync failed — geo/text queries may error until fixed', { err: err.message });
      });
    }

    return mongoose;
  })().finally(() => {
    connecting = null;
  });

  return connecting;
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.connection.close();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

export function dbHealth() {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'] as const;
  const readyState = mongoose.connection.readyState as number;
  return { status: states[readyState] ?? 'unknown', name: mongoose.connection.name };
}
