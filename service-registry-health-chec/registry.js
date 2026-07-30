===
const http = require('http');
const https = require('https');

class ServiceRegistry {
  constructor(config = {}) {
    this.services = new Map();
    this.checkInterval = config.checkInterval || 15000;
    this.timeout = config.timeout || 5000;
    this.healthPath = config.healthPath || '/health';
    this.timers = new Map();
    this.listeners = [];
  }

  register(serviceName, instances) {
    if (!Array.isArray(instances)) instances = [instances];
    const existing = this.services.get(serviceName) || [];
    const merged = [...existing];

    for (const inst of instances) {
      const normalized = this._normalizeInstance(inst);
      if (!merged.find(i => i.id === normalized.id)) {
        merged.push(normalized);
      }
    }

    this.services.set(serviceName, merged);
    this._startHealthCheck(serviceName);
    this._emit('registered', { serviceName, instances: merged });
    return this;
  }

  deregister(serviceName, instanceId) {
    const instances = this.services.get(serviceName);
    if (!instances) return false;

    const filtered = instances.filter(i => i.id !== instanceId);
    this.services.set(serviceName, filtered);
    this._emit('deregistered', { serviceName, instanceId });
    return true;
  }

  getHealthyInstances(serviceName) {
    const instances = this.services.get(serviceName);
    if (!instances) return [];
    return instances.filter(i => i.healthy);
  }

  getAllInstances(serviceName) {
    return this.services.get(serviceName) || [];
  }

  getRoutingTable() {
    const table = {};
    for (const [name, instances] of this.services) {
      table[name] = instances
        .filter(i => i.healthy)
        .map(i => ({ id: i.id, url: i.url, weight: i.weight }));
    }
    return table;
  }

  getNextInstance(serviceName) {
    const healthy = this.getHealthyInstances(serviceName);
    if (healthy.length === 0) return null;

    const totalWeight = healthy.reduce((sum, i) => sum + i.weight, 0);
    if (totalWeight <= 0) return healthy[Math.floor(Math.random() * healthy.length)];

    let rand = Math.random() * totalWeight;
    for (const instance of healthy) {
      rand -= instance.weight;
      if (rand <= 0) return instance;
    }
    return healthy[healthy.length - 1];
  }

  onStatusChange(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  shutdown() {
    for (const [, timer] of this.timers) clearInterval(timer);
    this.timers.clear();
    this.services.clear();
    this.listeners = [];
  }

  _normalizeInstance(inst) {
    if (typeof inst === 'string') {
      const url = new URL(inst);
      return {
        id: `${url.hostname}:${url.port || (url.protocol === 'https:' ? 443 : 80)}`,
        url: inst,
        healthy: false,
        weight: 1,
        lastCheck: null,
        consecutiveFailures: 0,
      };
    }
    return {
      id: inst.id || `${new URL(inst.url).hostname}:${new URL(inst.url).port || 80}`,
      url: inst.url,
      healthy: false,
      weight: inst.weight || 1,
      lastCheck: null,
      consecutiveFailures: 0,
    };
  }

  _startHealthCheck(serviceName) {
    if (this.timers.has(serviceName)) clearInterval(this.timers.get(serviceName));
    this._checkService(serviceName);
    const timer = setInterval(() => this._checkService(serviceName), this.checkInterval);
    this.timers.set(serviceName, timer);
  }

  async _checkService(serviceName) {
    const instances = this.services.get(serviceName);
    if (!instances) return;

    const checks = instances.map(inst => this._checkInstance(serviceName, inst));
    await Promise.allSettled(checks);
  }

  _checkInstance(serviceName, instance) {
    return new Promise(resolve => {
      const url = new URL(instance.url);
      const healthUrl = `${instance.url}${this.healthPath}`;
      const hUrl = new URL(healthUrl);
      const transport = hUrl.protocol === 'https:' ? https : http;

      const req = transport.request(
        { hostname: hUrl.hostname, port: hUrl.port, path: hUrl.pathname, method: 'GET', timeout: this.timeout },
        res => {
          instance.lastCheck = new Date().toISOString();
          const wasHealthy = instance.healthy;

          if (res.statusCode >= 200 && res.statusCode < 400) {
            instance.consecutiveFailures = 0;
            instance.healthy = true;
          } else {
            instance.consecutiveFailures++;
            instance.healthy = false;
          }

          if (wasHealthy !== instance.healthy) {
            this._emit('statusChange', {
              serviceName,
              instanceId: instance.id,
              healthy: instance.healthy,
              url: instance.url,
            });
          }
          res.resume();
          resolve();
        }
      );

      req.on('error', () => {
        instance.lastCheck = new Date().toISOString();
        const wasHealthy = instance.healthy;
        instance.consecutiveFailures++;
        instance.healthy = false;
        if (wasHealthy) {
          this._emit('statusChange', {
            serviceName,
            instanceId: instance.id,
            healthy: false,
            url: instance.url,
          });
        }
        resolve();
      });

      req.on('timeout', () => {
        req.destroy();
        instance.lastCheck = new Date().toISOString();
        const wasHealthy = instance.healthy;
        instance.consecutiveFailures++;
        instance.healthy = false;
        if (wasHealthy) {
          this._emit('statusChange', {
            serviceName,
            instanceId: instance.id,
            healthy: false,
            url: instance.url,
          });
        }
        resolve();
      });

      req.end();
    });
  }

  _emit(event, data) {
    for (const listener of this.listeners) {
      try { listener(event, data); } catch (_) { /* ignore listener errors */ }
    }
  }
}

module.exports = { ServiceRegistry };