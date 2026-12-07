import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';

/**
 * Minimal, dependency-free Prometheus registry.
 *
 * The API exposes `/metrics` in the Prometheus text exposition format
 * (version 0.0.4), which is scraped by Prometheus/Agent, Grafana Alloy or any
 * compatible collector. Keeping this in-process avoids pulling a large SDK
 * into the production image just for counters and histograms.
 */

type Labels = Record<string, string>;

interface HistogramSeries {
  labels: Labels;
  bucketCounts: number[];
  sum: number;
  count: number;
}

interface Series<T> {
  labels: Labels;
  value: T;
}

const counters = new Map<string, { help: string; series: Map<string, Series<number>> }>();
const histograms = new Map<
  string,
  { help: string; buckets: number[]; series: Map<string, Series<HistogramSeries>> }
>();
const gauges = new Map<string, { help: string; series: Map<string, Series<number>> }>();

export const DEFAULT_DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

function seriesKey(labels: Labels): string {
  return Object.keys(labels)
    .sort()
    .map((key) => `${key}=${labels[key]}`)
    .join(',');
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function renderLabels(labels: Labels): string {
  const entries = Object.entries(labels);
  if (!entries.length) return '';
  return `{${entries.map(([key, value]) => `${key}="${escapeLabel(value)}"`).join(',')}}`;
}

export function incCounter(name: string, help: string, labels: Labels = {}, value = 1): void {
  const metric = counters.get(name) ?? { help, series: new Map<string, Series<number>>() };
  counters.set(name, metric);
  const key = seriesKey(labels);
  const existing = metric.series.get(key);
  metric.series.set(key, { labels, value: (existing?.value ?? 0) + value });
}

export function setGauge(name: string, help: string, value: number, labels: Labels = {}): void {
  const metric = gauges.get(name) ?? { help, series: new Map<string, Series<number>>() };
  gauges.set(name, metric);
  metric.series.set(seriesKey(labels), { labels, value });
}

export function observeHistogram(
  name: string,
  help: string,
  value: number,
  labels: Labels = {},
  buckets: number[] = DEFAULT_DURATION_BUCKETS,
): void {
  const metric = histograms.get(name) ?? {
    help,
    buckets,
    series: new Map<string, Series<HistogramSeries>>(),
  };
  histograms.set(name, metric);

  const key = seriesKey(labels);
  const existing = metric.series.get(key)?.value;
  const series: HistogramSeries =
    existing ??
    {
      labels,
      bucketCounts: buckets.map(() => 0),
      sum: 0,
      count: 0,
    };

  // Buckets are cumulative, matching Prometheus histogram semantics.
  for (let i = 0; i < buckets.length; i += 1) {
    if (value <= buckets[i]) series.bucketCounts[i] += 1;
  }
  series.sum += value;
  series.count += 1;
  metric.series.set(key, { labels, value: series });
}

export function renderMetrics(): string {
  const lines: string[] = [];

  for (const [name, metric] of counters) {
    lines.push(`# HELP ${name} ${metric.help}`, `# TYPE ${name} counter`);
    for (const series of metric.series.values()) {
      lines.push(`${name}${renderLabels(series.labels)} ${series.value}`);
    }
  }

  for (const [name, metric] of histograms) {
    lines.push(`# HELP ${name} ${metric.help}`, `# TYPE ${name} histogram`);
    for (const series of metric.series.values()) {
      metric.buckets.forEach((bucket, index) => {
        lines.push(
          `${name}_bucket${renderLabels({ ...series.labels, le: String(bucket) })} ${series.value.bucketCounts[index]}`,
        );
      });
      lines.push(`${name}_bucket${renderLabels({ ...series.labels, le: '+Inf' })} ${series.value.count}`);
      lines.push(`${name}_sum${renderLabels(series.labels)} ${series.value.sum}`);
      lines.push(`${name}_count${renderLabels(series.labels)} ${series.value.count}`);
    }
  }

  for (const [name, metric] of gauges) {
    lines.push(`# HELP ${name} ${metric.help}`, `# TYPE ${name} gauge`);
    for (const series of metric.series.values()) {
      lines.push(`${name}${renderLabels(series.labels)} ${series.value}`);
    }
  }

  const memory = process.memoryUsage();
  lines.push(
    '# HELP shopzy_process_resident_memory_bytes Resident memory size in bytes',
    '# TYPE shopzy_process_resident_memory_bytes gauge',
    `shopzy_process_resident_memory_bytes ${memory.rss}`,
    '# HELP shopzy_process_heap_used_bytes V8 heap used in bytes',
    '# TYPE shopzy_process_heap_used_bytes gauge',
    `shopzy_process_heap_used_bytes ${memory.heapUsed}`,
    '# HELP shopzy_process_uptime_seconds Process uptime in seconds',
    '# TYPE shopzy_process_uptime_seconds gauge',
    `shopzy_process_uptime_seconds ${process.uptime()}`,
  );

  return `${lines.join('\n')}\n`;
}

function routeLabel(req: Request): string {
  // Always label by the matched route pattern, never the raw URL: path values
  // like /shops/some-slug would otherwise create unbounded label cardinality.
  if (req.route?.path) return `${req.baseUrl}${req.route.path}`;
  return req.baseUrl || 'other';
}

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1_000_000_000;
    const route = routeLabel(req);
    incCounter('shopzy_http_requests_total', 'Total HTTP requests processed', {
      method: req.method,
      route,
      status: String(res.statusCode),
    });
    observeHistogram('shopzy_http_request_duration_seconds', 'HTTP request duration in seconds', durationSeconds, {
      method: req.method,
      route,
    });
  });
  next();
}

/** Scrape endpoint. Set METRICS_TOKEN to require `Authorization: Bearer <token>`. */
export function metricsHandler(req: Request, res: Response): void {
  if (env.METRICS_TOKEN) {
    const expected = `Bearer ${env.METRICS_TOKEN}`;
    if (req.headers.authorization !== expected) {
      // 404 rather than 401 so the endpoint stays invisible to scanners.
      res.status(404).end();
      return;
    }
  }
  res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(renderMetrics());
}
