'use strict';

/**
 * Lightweight, dependency-free Prometheus-compatible metrics collector.
 * Exposes a histogram for request latency and counters for throughput/errors.
 */

class Histogram {
  constructor(name, help, buckets) {
    this.name = name;
    this.help = help;
    this.buckets = buckets;
    this.counts = new Array(buckets.length + 1).fill(0);
    this.sum = 0;
    this.total = 0;
  }
  observe(value) {
    this.sum += value;
    this.total += 1;
    for (let i = 0; i < this.buckets.length; i++) {
      if (value <= this.buckets[i]) this.counts[i] += 1;
    }
    this.counts[this.buckets.length] += 1;
  }
  format() {
    let out = `# HELP ${this.name} ${this.help}\n# TYPE ${this.name} histogram\n`;
    for (let i = 0; i < this.buckets.length; i++) {
      out += `${this.name}_bucket{le="${this.buckets[i]}"} ${this.counts[i]}\n`;
    }
    out += `${this.name}_bucket{le="+Inf"} ${this.counts[this.buckets.length]}\n`;
    out += `${this.name}_sum ${this.sum}\n`;
    out += `${this.name}_count ${this.total}\n`;
    return out;
  }
}

class Counter {
  constructor(name, help, labelNames = []) {
    this.name = name;
    this.help = help;
    this.labelNames = labelNames;
    this.entries = [];
  }
  _find(labels) {
    return this.entries.find((e) =>
      this.labelNames.every((l) => e.labels[l] === (labels[l] || ''))
    );
  }
  inc(labels = {}, value = 1) {
    let entry = this._find(labels);
    if (!entry) {
      entry = { labels: {}, value: 0 };
      for (const l of this.labelNames) entry.labels[l] = labels[l] || '';
      this.entries.push(entry);
    }
    entry.value += value;
  }
  format() {
    let out = `# HELP ${this.name} ${this.help}\n# TYPE ${this.name} counter\n`;
    for (const e of this.entries) {
      const parts = this.labelNames.map((l) => `${l}="${e.labels[l]}"`).join(',');
      out += `${this.name}{${parts}} ${e.value}\n`;
    }
    return out;
  }
}

const httpDuration = new Histogram(
  'http_request_duration_seconds',
  'HTTP request latency in seconds',
  [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]
);

const httpRequestsTotal = new Counter(
  'http_requests_total',
  'Total HTTP requests processed',
  ['method', 'route', 'status']
);

const httpErrorsTotal = new Counter(
  'http_errors_total',
  'Total HTTP server errors (5xx)',
  ['method', 'route']
);

function resolveRoute(req) {
  if (req.route && req.route.path) return req.route.path;
  if (req matchedPath) return req.matchedPath;
  return req.path || 'unknown';
}

function metricsMiddleware(req, res, next) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationSec = Number(process.hrtime.bigint() - start) / 1e9;
    const route = resolveRoute(req);
    const status = String(res.statusCode);
    httpDuration.observe(durationSec);
    httpRequestsTotal.inc({ method: req.method, route, status });
    if (res.statusCode >= 500) httpErrorsTotal.inc({ method: req.method, route });
  });
  next();
}

function metricsEndpoint(_req, res) {
  res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
  res.end(
    httpDuration.format() + httpRequestsTotal.format() + httpErrorsTotal.format()
  );
}

module.exports = {
  metricsMiddleware,
  metricsEndpoint,
  httpDuration,
  httpRequestsTotal,
  httpErrorsTotal,
  Histogram,
  Counter,
};