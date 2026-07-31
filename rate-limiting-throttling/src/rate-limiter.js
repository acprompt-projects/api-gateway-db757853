const { createClient } = require('redis');

class SlidingWindowRateLimiter {
  constructor(redisUrl = 'redis://localhost:6379') {
    this.redis = null;
    this.redisUrl = redisUrl;
    this._ready = this._connect();
  }

  async _connect() {
    this.redis = createClient({ url: this.redisUrl });
    this.redis.on('error', (err) => console.error('[rate-limiter] Redis error:', err.message));
    await this.redis.connect();
  }

  async _ensureReady() {
    if (!this.redis || !this.redis.isReady) await this._ready;
  }

  async check(key, limit, windowMs) {
    await this._ensureReady();
    const now = Date.now();
    const windowStart = now - windowMs;
    const redisKey = `rl:${key}`;

    const results = await this.redis
      .multi()
      .zRemRangeByScore(redisKey, '-inf', windowStart)
      .zRangeWithScores(redisKey, 0, -1)
      .zAdd(redisKey, [{ score: now, value: `${now}:${Math.random().toString(36).slice(2)}` }])
      .pExpire(redisKey, windowMs)
      .exec();

    const currentCount = results[1] ? results[1].length : 0;
    const remaining = Math.max(0, limit - currentCount - 1);
    const resetAt = currentCount > 0
      ? results[1][0].score + windowMs
      : now + windowMs;

    return {
      allowed: currentCount < limit,
      limit,
      remaining,
      resetAt,
      retryAfter: currentCount >= limit ? Math.ceil((resetAt - now) / 1000) : 0,
    };
  }

  async disconnect() {
    if (this.redis) await this.redis.quit();
  }
}

function buildRateLimitKey(clientId, route) {
  return route ? `${clientId}:${route}` : clientId;
}

function extractClientId(req) {
  return req.headers['x-api-key'] || req.headers['x-client-id'] || req.ip || 'unknown';
}

function rateLimitMiddleware(config = {}) {
  const {
    redisUrl = 'redis://localhost:6379',
    defaultLimit = 100,
    defaultWindowMs = 60000,
    routeLimits = {},
    clientOverrides = {},
    keyPrefix = 'gw',
  } = config;

  const limiter = new SlidingWindowRateLimiter(redisUrl);

  return async (req, res, next) => {
    try {
      const clientId = extractClientId(req);
      const matchedRoute = Object.keys(routeLimits).find((route) => req.path.startsWith(route)) || null;
      const clientConfig = clientOverrides[clientId] || {};
      const routeConfig = matchedRoute ? routeLimits[matchedRoute] : {};

      const limit = clientConfig.limit ?? routeConfig.limit ?? defaultLimit;
      const windowMs = clientConfig.windowMs ?? routeConfig.windowMs ?? defaultWindowMs;

      const key = buildRateLimitKey(`${keyPrefix}:${clientId}`, matchedRoute);
      const result = await limiter.check(key, limit, windowMs);

      res.set({
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': String(result.remaining),
        'X-RateLimit-Reset': String(result.resetAt),
      });

      if (!result.allowed) {
        res.set('Retry-After', String(result.retryAfter));
        return res.status(429).json({
          error: 'Too Many Requests',
          message: `Rate limit exceeded. Retry after ${result.retryAfter}s.`,
          retryAfter: result.retryAfter,
        });
      }

      next();
    } catch (err) {
      console.error('[rate-limiter] Error, allowing request:', err.message);
      next();
    }
  };
}

module.exports = { SlidingWindowRateLimiter, rateLimitMiddleware, extractClientId, buildRateLimitKey };