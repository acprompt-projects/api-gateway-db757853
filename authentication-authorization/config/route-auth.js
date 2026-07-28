const routeAuthMap = {
  'POST /api/auth/login':      { strategy: 'none' },
  'POST /api/auth/register':   { strategy: 'none' },
  'POST /api/auth/refresh':    { strategy: 'optional' },
  'GET /api/auth/me':          { strategy: 'jwt' },
  'GET /api/auth/keys':        { strategy: 'apikey', roles: ['admin'] },

  'POST /api/notifications':   { strategy: 'jwt', roles: ['admin', 'sender'] },
  'GET /api/notifications':    { strategy: 'jwt', roles: ['admin', 'reader'] },
  'DELETE /api/notifications/:id': { strategy: 'jwt', roles: ['admin'] },

  'GET /api/dashboard':        { strategy: 'jwt', roles: ['admin', 'reader'] },
  'GET /api/dashboard/stats':  { strategy: 'apikey', roles: ['admin', 'reader'] },
  'POST /api/dashboard/config': { strategy: 'jwt', roles: ['admin'] },

  'GET /api/health':           { strategy: 'none' },
};

function matchRoute(method, path) {
  const key = `${method.toUpperCase()} ${path}`;
  if (routeAuthMap[key]) return routeAuthMap[key];

  for (const [pattern, config] of Object.entries(routeAuthMap)) {
    const [pMethod, pPath] = pattern.split(' ');
    if (pMethod !== method.toUpperCase()) continue;

    const pSegments = pPath.split('/');
    const rSegments = path.split('/');
    if (pSegments.length !== rSegments.length) continue;

    let match = true;
    for (let i = 0; i < pSegments.length; i++) {
      if (pSegments[i].startsWith(':')) continue;
      if (pSegments[i] !== rSegments[i]) { match = false; break; }
    }
    if (match) return config;
  }

  return { strategy: 'jwt' };
}

function buildRouteAuthTable() {
  return Object.entries(routeAuthMap).map(([route, config]) => ({
    route,
    strategy: config.strategy,
    roles: config.roles || null,
  }));
}

module.exports = { routeAuthMap, matchRoute, buildRouteAuthTable };