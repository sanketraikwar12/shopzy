import { logger } from '../config/logger';
import { setGauge } from './metrics';

/**
 * Small in-process background job runner.
 *
 * Used for work that must not block the request (outbound email/SMS retries)
 * but still needs a bounded concurrency limit and shutdown draining. If the
 * process dies before a job runs the work is lost — acceptable for
 * best-effort notifications; switch to BullMQ/Redis when durability is needed.
 */

interface Job {
  name: string;
  run: () => Promise<void>;
  attempt: number;
}

const MAX_CONCURRENT = 20;
const MAX_ATTEMPTS = 3;

const queue: Job[] = [];
let active = 0;
// Jobs sleeping between retry attempts are neither queued nor running, but they
// are still pending: shutdown must wait for them or their retry is dropped.
let retriesScheduled = 0;
let idleWaiters: Array<() => void> = [];

function isIdle() {
  return queue.length === 0 && active === 0 && retriesScheduled === 0;
}

function publishQueueGauge() {
  setGauge('shopzy_background_jobs_queued', 'Background jobs waiting, running or awaiting retry', queue.length + active + retriesScheduled);
  if (isIdle()) {
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters) resolve();
  }
}

function pump() {
  while (active < MAX_CONCURRENT && queue.length > 0) {
    const job = queue.shift()!;
    active += 1;
    publishQueueGauge();
    void execute(job);
  }
}

async function execute(job: Job): Promise<void> {
  try {
    await job.run();
  } catch (err) {
    const nextAttempt = job.attempt + 1;
    if (nextAttempt < MAX_ATTEMPTS) {
      const delayMs = 500 * 2 ** job.attempt;
      retriesScheduled += 1;
      const timer = setTimeout(() => {
        retriesScheduled -= 1;
        queue.push({ ...job, attempt: nextAttempt });
        publishQueueGauge();
        pump();
      }, delayMs);
      timer.unref?.();
    } else {
      logger.error('Background job failed permanently', {
        job: job.name,
        attempts: nextAttempt,
        err: (err as Error)?.message,
      });
    }
  } finally {
    active -= 1;
    publishQueueGauge();
    pump();
  }
}

export function enqueueBackgroundJob(name: string, run: () => Promise<void>): void {
  queue.push({ name, run, attempt: 0 });
  publishQueueGauge();
  pump();
}

/**
 * Waits until the queue is empty (or the timeout expires). Called during
 * graceful shutdown so in-flight notifications are not silently dropped.
 */
export function drainBackgroundJobs(timeoutMs = 10_000): Promise<void> {
  if (isIdle()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      logger.warn('Background job drain timed out', { queued: queue.length, active, awaitingRetry: retriesScheduled });
      finish();
    }, timeoutMs);
    timer.unref?.();
    idleWaiters.push(finish);
  });
}

export function backgroundJobsPending(): number {
  return queue.length + active + retriesScheduled;
}
