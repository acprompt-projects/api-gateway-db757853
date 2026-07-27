const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const config = require('./config/routes');

const app = express();

app.use(morgan(':method :url :status :response-time ms - :remote-addr'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

/**
 * Dynamically register a proxy route for each configured service.
 */
config.services.forEach((service) => {
  const limiter = rateLimit({
    windowMs: service.rateLimit.windowMs,
    max: service.rateLimit.max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests', service: service.name },
  });

  const proxy = createProxyMiddleware({
    target: service.target,
    changeOrigin: true,
    pathRewrite: { [`^${service.path}`]: '' },
    proxyTimeout: config.server.requestTimeout,
    timeout: config.server.requestTimeout,
    onError: (err, _req, res) => {
      console.error(`[Gateway] Proxy error [${service.name}]:`, err.message);
      if (res && !res.headersSent) {
        res.status(502).json({
          error: 'Bad Gateway',
          message: `Upstream service '${service.name}' is unavailable`,
          service: service.name,
        });
      }
    },
  });

  app.use(service.path, limiter, proxy);
  console.log(`[Gateway] Route registered: ${service.path} -> ${service.target} (${service.name})`);
});

app.use((req, res) => {
  res.status(404).json({ error: 'Not Found', path: req.path });
});

app.use((err, _req, res, _next) => {
  console.error('[Gateway] Unhandled error:', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

const server = app.listen(config.server.port, () => {
  console.log(`[Gateway] API Gateway listening on port ${config.server.port}`);
});

const shutdown = (signal) => {
  console.log(`[Gateway] ${signal} received — shutting down...`);
  server.close(() => process.exit(0));
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = { app, server };