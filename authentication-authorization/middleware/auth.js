const jwt = require('jsonwebtoken');

const DEFAULT_JWT_SECRET = process.env.JWT_SECRET || 'gateway-secret-change-me';
const API_KEYS = new Map(
  (process.env.API_KEYS || 'key-admin:admin,key-read:reader,key-notify:sender').split(',').map(pair => {
    const [key, role] = pair.split(':');
    return [key, role];
  })
);

function verifyJWT(token, secret = DEFAULT_JWT_SECRET) {
  try {
    return { payload: jwt.verify(token, secret), error: null };
  } catch (err) {
    return { payload: null, error: err.message };
  }
}

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  return req.query.token || null;
}

function jwtMiddleware(req, res, next) {
  const token = extractToken(req);
  if (!token) return res.status(401).json({ error: 'Missing authentication token' });

  const { payload, error } = verifyJWT(token);
  if (error) return res.status(401).json({ error: 'Invalid token', details: error });

  req.user = { id: payload.sub, roles: payload.roles || [], strategy: 'jwt' };
  next();
}

function apiKeyMiddleware(req, res, next) {
  const key = req.headers['x-api-key'] || req.query.apiKey;
  if (!key) return res.status(401).json({ error: 'Missing API key' });

  const role = API_KEYS.get(key);
  if (!role) return res.status(401).json({ error: 'Invalid API key' });

  req.user = { id: `apikey:${key.slice(0, 8)}`, roles: [role], strategy: 'apikey' };
  next();
}

function optionalAuthMiddleware(req, res, next) {
  const token = extractToken(req);
  const apiKey = req.headers['x-api-key'] || req.query.apiKey;

  if (token) {
    const { payload, error } = verifyJWT(token);
    if (!error) {
      req.user = { id: payload.sub, roles: payload.roles || [], strategy: 'jwt' };
      return next();
    }
  }
  if (apiKey) {
    const role = API_KEYS.get(apiKey);
    if (role) {
      req.user = { id: `apikey:${apiKey.slice(0, 8)}`, roles: [role], strategy: 'apikey' };
      return next();
    }
  }
  req.user = null;
  next();
}

function requireRoles(...allowedRoles) {
  const roles = allowedRoles.flat();
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const userRoles = req.user.roles || [];
    const hasRole = roles.some(r => userRoles.includes(r));
    if (!hasRole) return res.status(403).json({ error: 'Insufficient permissions', required: roles });
    next();
  };
}

function requireAnyAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  next();
}

function routeAuth(routeConfig) {
  return (req, res, next) => {
    const strategy = routeConfig.strategy || 'jwt';
    const strategies = {
      jwt: jwtMiddleware,
      apikey: apiKeyMiddleware,
      optional: optionalAuthMiddleware,
      none: (req, res, next) => { req.user = null; next(); },
    };

    const handler = strategies[strategy];
    if (!handler) return res.status(500).json({ error: `Unknown auth strategy: ${strategy}` });

    const afterAuth = (err) => {
      if (err) return next(err);
      if (routeConfig.roles && routeConfig.strategy !== 'none' && routeConfig.strategy !== 'optional') {
        return requireRoles(routeConfig.roles)(req, res, next);
      }
      next();
    };

    handler(req, res, afterAuth);
  };
}

module.exports = {
  jwtMiddleware,
  apiKeyMiddleware,
  optionalAuthMiddleware,
  requireRoles,
  requireAnyAuth,
  routeAuth,
  verifyJWT,
};