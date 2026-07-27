/**
 * Path-based routing configuration for downstream microservices.
 * Each entry maps a path prefix to a target service URL with optional rate-limit and auth settings.
 */
module.exports = {
  services: [
    {
      name: 'auth',
      path: '/auth',
      target: process.env.AUTH_SERVICE_URL || 'http://localhost:3001',
      rateLimit: { windowMs: 60_000, max: 100 },
      authRequired: false,
    },
    {
      name: 'notifications',
      path: '/notifications',
      target: process.env.NOTIFICATIONS_SERVICE_URL || 'http://localhost:3002',
      rateLimit: { windowMs: 60_000, max: 50 },
      authRequired: true,
    },
    {
      name: 'dashboard',
      path: '/dashboard',
      target: process.env.DASHBOARD_SERVICE_URL || 'http://localhost:3003',
      rateLimit: { windowMs: 60_000, max: 200 },
      authRequired: true,
    },
  ],
  server: {
    port: parseInt(process.env.PORT, 10) || 8080,
    requestTimeout: 30_000,
  },
};