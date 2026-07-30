===
const { ServiceRegistry } = require('./registry');

const registry = new ServiceRegistry({
  checkInterval: 15000,
  timeout: 5000,
  healthPath: '/health',
});

registry.register('auth', [
  { id: 'auth-1', url: 'http://localhost:3001', weight: 1 },
  { id: 'auth-2', url: 'http://localhost:3002', weight: 1 },
]);

registry.register('notifications', [
  { id: 'notif-1', url: 'http://localhost:4001', weight: 1 },
]);

registry.register('dashboard', [
  { id: 'dash-1', url: 'http://localhost:5001', weight: 2 },
  { id: 'dash-2', url: 'http://localhost:5002', weight: 1 },
]);

registry.onStatusChange((event, data) => {
  const status = data.healthy ? 'HEALTHY' : 'UNHEALTHY';
  console.log(`[${new Date().toISOString()}] ${event}: ${data.serviceName}/${data.instanceId} -> ${status}`);
  console.log('Routing table updated:', JSON.stringify(registry.getRoutingTable(), null, 2));
});

function middleware(req, res, next) {
  req.registry = registry;
  req.getHealthyInstances = (name) => registry.getHealthyInstances(name);
  req.getNextInstance = (name) => registry.getNextInstance(name);
  next();
}

module.exports = { ServiceRegistry, registry, middleware };