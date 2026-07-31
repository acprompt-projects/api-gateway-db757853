'use strict';

const crypto = require('crypto');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const currentLevel = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] || LEVELS.info;

function newCorrelationId() {
  return crypto.randomUUID();
}

function log(level, message, meta = {}) {
  if (LEVELS[level] < currentLevel) return;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    service: 'api-gateway',
    ...meta,
  };
  const fn = level === 'error' ? console.error : console.stdout ? console.stdout : console.log;
  (level === 'error' ? console.error : console.log)(JSON.stringify(entry));
}

const logger = {
  debug: (msg, meta) => log('debug', msg, meta),
  info: (msg, meta) => log('info', msg, meta),
  warn: (msg, meta) => log('warn', msg, meta),
  error: (msg, meta) => log('error', msg, meta),
  child: (defaults) => ({
    debug: (msg, meta) => log('debug', msg, { ...defaults, ...meta }),
    info: (msg, meta) => log('info', msg, { ...defaults, ...meta }),
    warn: (msg, meta) => log('warn', msg, { ...defaults, ...meta }),
    error: (msg, meta) => log('error', msg, { ...defaults, ...meta }),
  }),
};

/**
 * Express middleware: attaches a correlation ID and a child logger to each
 * request, then emits a structured JSON log line on request completion.
 */
function requestLogger(req, res, next) {
  const correlationId = req.headers['x-correlation-id'] || newCorrelationId();
  req.correlationId = correlationId;
  req.logger = logger.child({ correlationId });

  const start = process.hrtime.bigint();
  res.setHeader('x-correlation-id', correlationId);

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    req.logger.info('request completed', {
      method: req.method,
      path: req.originalUrl || req.url,
      statusCode: res.statusCode,
      durationMs: Number(durationMs.toFixed(3)),
      userAgent: req.headers['user-agent'],
      ip: req.ip,
    });
  });

  next();
}

module.exports = { logger, requestLogger, newCorrelationId };