const EventEmitter = require('events');

const STATES = { CLOSED: 'CLOSED', OPEN: 'OPEN', HALF_OPEN: 'HALF_OPEN' };

class CircuitBreaker extends EventEmitter {
  constructor(serviceName, options = {}) {
    super();
    this.serviceName = serviceName;
    this.failureThreshold = options.failureThreshold || 5;
    this.successThreshold = options.successThreshold || 2;
    this.timeout = options.timeout || 30000;
    this.monitorInterval = options.monitorInterval || 10000;
    this.halfOpenMax = options.halfOpenMax || 1;

    this.state = STATES.CLOSED;
    this.failures = 0;
    this.successes = 0;
    this.halfOpenCalls = 0;
    this.openedAt = null;
    this._timer = null;
  }

  async execute(fn) {
    if (this.state === STATES.OPEN) {
      if (Date.now() - this.openedAt >= this.timeout) {
        this.state = STATES.HALF_OPEN;
        this.halfOpenCalls = 0;
        this.successes = 0;
        this.emit('halfOpen', this.serviceName);
      } else {
        const err = new Error(`Circuit OPEN for ${this.serviceName}`);
        err.code = 'CIRCUIT_OPEN';
        throw err;
      }
    }

    if (this.state === STATES.HALF_OPEN && this.halfOpenCalls >= this.halfOpenMax) {
      const err = new Error(`Circuit HALF_OPEN for ${this.serviceName}, max concurrent calls reached`);
      err.code = 'CIRCUIT_HALF_OPEN';
      throw err;
    }

    if (this.state === STATES.HALF_OPEN) this.halfOpenCalls++;

    try {
      const result = await fn();
      this._onSuccess();
      return result;
    } catch (err) {
      this._onFailure();
      throw err;
    }
  }

  _onSuccess() {
    this.failures = 0;
    if (this.state === STATES.HALF_OPEN) {
      this.successes++;
      if (this.successes >= this.successThreshold) {
        this.state = STATES.CLOSED;
        this.successes = 0;
        this.halfOpenCalls = 0;
        this.emit('close', this.serviceName);
      }
    }
  }

  _onFailure() {
    this.failures++;
    if (this.state === STATES.HALF_OPEN) {
      this._trip();
    } else if (this.failures >= this.failureThreshold) {
      this._trip();
    }
  }

  _trip() {
    this.state = STATES.OPEN;
    this.openedAt = Date.now();
    this.successes = 0;
    this.halfOpenCalls = 0;
    this.emit('open', this.serviceName);
  }

  getState() {
    return { service: this.serviceName, state: this.state, failures: this.failures, successes: this.successes };
  }

  reset() {
    this.state = STATES.CLOSED;
    this.failures = 0;
    this.successes = 0;
    this.halfOpenCalls = 0;
    this.openedAt = null;
  }
}

class CircuitBreakerRegistry {
  constructor(defaultOptions = {}) {
    this.breakers = new Map();
    this.defaultOptions = defaultOptions;
  }

  forService(serviceName, options = {}) {
    if (!this.breakers.has(serviceName)) {
      const breaker = new CircuitBreaker(serviceName, { ...this.defaultOptions, ...options });
      this.breakers.set(serviceName, breaker);
    }
    return this.breakers.get(serviceName);
  }

  getAllStates() {
    return Array.from(this.breakers.values()).map((b) => b.getState());
  }

  resetAll() {
    this.breakers.forEach((b) => b.reset());
  }
}

function circuitBreakerMiddleware(registry) {
  return async (req, res, next) => {
    const serviceName = req.serviceName || req.params?.service;
    if (!serviceName) return next();

    const breaker = registry.forService(serviceName);
    try {
      await breaker.execute(async () => { next(); });
    } catch (err) {
      if (err.code === 'CIRCUIT_OPEN' || err.code === 'CIRCUIT_HALF_OPEN') {
        return res.status(503).json({
          error: 'Service Unavailable',
          message: err.message,
          service: serviceName,
        });
      }
      next(err);
    }
  };
}

module.exports = { CircuitBreaker, CircuitBreakerRegistry, circuitBreakerMiddleware, STATES };