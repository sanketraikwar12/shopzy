import { connectDatabase } from './config/db';
import { createApp } from './app';

/**
 * Express handler exported for serverless platforms (such as Vercel).
 * Reuses the warm MongoDB connection on each invocation without opening a
 * listening socket.
 */
const app = createApp({ ensureDb: connectDatabase });

export default app;
