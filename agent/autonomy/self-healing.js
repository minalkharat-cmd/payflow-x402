/**
 * PayFlow x402 - Self-Healing Error Recovery
 * Automatic recovery from failures with retry, fallback, and circuit breaker
 * 
 * Features:
 * - Exponential backoff retry
 * - Circuit breaker pattern
 * - Fallback to alternative services
 * - Error classification and handling
 * 
 * Built for Cronos x402 Paytech Hackathon
 */

const { EventEmitter } = require('events');

/**
 * Error types for classification
 */
const ERROR_TYPES = {
    NETWORK: 'network',
    TIMEOUT: 'timeout',
    PAYMENT: 'payment',
    SERVICE: 'service',
    RATE_LIMIT: 'rate_limit',
    UNKNOWN: 'unknown'
};

/**
 * Circuit breaker states
 */
const CIRCUIT_STATES = {
    CLOSED: 'closed',     // Normal operation
    OPEN: 'open',         // Failing, reject requests
    HALF_OPEN: 'half_open' // Testing if recovered
};

/**
 * Retry with exponential backoff
 */
class RetryHandler {
    constructor(options = {}) {
        this.maxRetries = options.maxRetries || 3;
        this.baseDelay = options.baseDelay || 1000;
        this.maxDelay = options.maxDelay || 30000;
        this.multiplier = options.multiplier || 2;
        this.jitter = options.jitter || true;
    }

    /**
     * Execute with retry
     * @param {Function} fn - Async function to execute
     * @param {Object} context - Context for logging
     * @returns {*} Result of successful execution
     */
    async execute(fn, context = {}) {
        let lastError;

        for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
            try {
                if (attempt > 0) {
                    const delay = this.calculateDelay(attempt);
                    console.log(`   ⏳ Retry ${attempt}/${this.maxRetries} in ${delay}ms...`);
                    await this.sleep(delay);
                }

                return await fn();

            } catch (error) {
                lastError = error;
                const errorType = this.classifyError(error);

                console.log(`   ⚠️ Attempt ${attempt + 1} failed: ${error.message} (${errorType})`);

                // Don't retry certain errors
                if (!this.isRetryable(errorType)) {
                    throw error;
                }
            }
        }

        throw lastError;
    }

    /**
     * Calculate delay with exponential backoff and jitter
     */
    calculateDelay(attempt) {
        let delay = this.baseDelay * Math.pow(this.multiplier, attempt - 1);
        delay = Math.min(delay, this.maxDelay);

        if (this.jitter) {
            // Add random jitter (0-25%)
            delay += Math.random() * delay * 0.25;
        }

        return Math.round(delay);
    }

    /**
     * Classify error type
     */
    classifyError(error) {
        const message = error.message?.toLowerCase() || '';

        if (message.includes('timeout') || message.includes('timed out')) {
            return ERROR_TYPES.TIMEOUT;
        }
        if (message.includes('network') || message.includes('econnrefused') || message.includes('fetch')) {
            return ERROR_TYPES.NETWORK;
        }
        if (message.includes('payment') || message.includes('insufficient') || message.includes('balance')) {
            return ERROR_TYPES.PAYMENT;
        }
        if (message.includes('rate') || message.includes('429') || message.includes('too many')) {
            return ERROR_TYPES.RATE_LIMIT;
        }
        if (message.includes('service') || message.includes('not found') || message.includes('404')) {
            return ERROR_TYPES.SERVICE;
        }

        return ERROR_TYPES.UNKNOWN;
    }

    /**
     * Check if error type is retryable
     */
    isRetryable(errorType) {
        const retryable = [
            ERROR_TYPES.NETWORK,
            ERROR_TYPES.TIMEOUT,
            ERROR_TYPES.RATE_LIMIT
        ];
        return retryable.includes(errorType);
    }

    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

/**
 * Circuit Breaker
 * Prevents cascading failures by stopping requests to failing services
 */
class CircuitBreaker extends EventEmitter {
    constructor(options = {}) {
        super();
        this.failureThreshold = options.failureThreshold || 5;
        this.recoveryTimeout = options.recoveryTimeout || 30000; // 30 seconds
        this.monitorInterval = options.monitorInterval || 5000;

        // Track state per service
        this.circuits = new Map();
    }

    /**
     * Get or create circuit for a service
     */
    getCircuit(serviceId) {
        if (!this.circuits.has(serviceId)) {
            this.circuits.set(serviceId, {
                state: CIRCUIT_STATES.CLOSED,
                failures: 0,
                lastFailure: null,
                lastSuccess: null,
                openedAt: null
            });
        }
        return this.circuits.get(serviceId);
    }

    /**
     * Check if request should be allowed
     */
    canRequest(serviceId) {
        const circuit = this.getCircuit(serviceId);

        switch (circuit.state) {
            case CIRCUIT_STATES.CLOSED:
                return true;

            case CIRCUIT_STATES.OPEN:
                // Check if recovery timeout has passed
                if (Date.now() - circuit.openedAt >= this.recoveryTimeout) {
                    circuit.state = CIRCUIT_STATES.HALF_OPEN;
                    console.log(`   🔄 Circuit half-open for ${serviceId}`);
                    return true;
                }
                return false;

            case CIRCUIT_STATES.HALF_OPEN:
                return true;

            default:
                return true;
        }
    }

    /**
     * Record a successful request
     */
    recordSuccess(serviceId) {
        const circuit = this.getCircuit(serviceId);
        circuit.failures = 0;
        circuit.lastSuccess = Date.now();

        if (circuit.state === CIRCUIT_STATES.HALF_OPEN) {
            circuit.state = CIRCUIT_STATES.CLOSED;
            console.log(`   ✅ Circuit closed for ${serviceId}`);
            this.emit('circuit-closed', serviceId);
        }
    }

    /**
     * Record a failed request
     */
    recordFailure(serviceId, error) {
        const circuit = this.getCircuit(serviceId);
        circuit.failures++;
        circuit.lastFailure = Date.now();

        if (circuit.failures >= this.failureThreshold && circuit.state === CIRCUIT_STATES.CLOSED) {
            circuit.state = CIRCUIT_STATES.OPEN;
            circuit.openedAt = Date.now();
            console.log(`   🔴 Circuit opened for ${serviceId} (${circuit.failures} failures)`);
            this.emit('circuit-opened', { serviceId, failures: circuit.failures });
        }

        if (circuit.state === CIRCUIT_STATES.HALF_OPEN) {
            circuit.state = CIRCUIT_STATES.OPEN;
            circuit.openedAt = Date.now();
            console.log(`   🔴 Circuit re-opened for ${serviceId}`);
        }
    }

    /**
     * Reset circuit for a service
     */
    reset(serviceId) {
        this.circuits.delete(serviceId);
    }

    /**
     * Get all circuit states
     */
    getStates() {
        const states = {};
        for (const [serviceId, circuit] of this.circuits) {
            states[serviceId] = {
                state: circuit.state,
                failures: circuit.failures,
                lastFailure: circuit.lastFailure,
                lastSuccess: circuit.lastSuccess
            };
        }
        return states;
    }
}

/**
 * Fallback Handler
 * Manages fallback services when primary fails
 */
class FallbackHandler {
    constructor(options = {}) {
        this.fallbacks = new Map();
        this.maxFallbacks = options.maxFallbacks || 3;
    }

    /**
     * Register fallback services
     */
    registerFallbacks(serviceId, fallbackIds) {
        this.fallbacks.set(serviceId, fallbackIds.slice(0, this.maxFallbacks));
    }

    /**
     * Get fallbacks for a service
     */
    getFallbacks(serviceId) {
        return this.fallbacks.get(serviceId) || [];
    }

    /**
     * Try primary then fallbacks
     */
    async executeWithFallback(primaryId, executor, fallbackExecutor = null) {
        try {
            console.log(`   🎯 Trying primary: ${primaryId}`);
            return await executor(primaryId);
        } catch (primaryError) {
            console.log(`   ⚠️ Primary failed: ${primaryError.message}`);

            const fallbacks = this.getFallbacks(primaryId);

            for (const fallbackId of fallbacks) {
                try {
                    console.log(`   🔄 Trying fallback: ${fallbackId}`);
                    const exec = fallbackExecutor || executor;
                    return await exec(fallbackId);
                } catch (fallbackError) {
                    console.log(`   ⚠️ Fallback failed: ${fallbackError.message}`);
                }
            }

            throw new Error(`All fallbacks exhausted for ${primaryId}`);
        }
    }
}

/**
 * Self-Healing Engine
 * Combines retry, circuit breaker, and fallback for resilient execution
 */
class SelfHealingEngine extends EventEmitter {
    constructor(options = {}) {
        super();
        this.retry = new RetryHandler(options.retry);
        this.circuitBreaker = new CircuitBreaker(options.circuitBreaker);
        this.fallback = new FallbackHandler(options.fallback);

        // Statistics
        this.stats = {
            totalRequests: 0,
            successfulRequests: 0,
            failedRequests: 0,
            retriedRequests: 0,
            circuitBreaks: 0,
            fallbacksUsed: 0
        };

        // Forward events
        this.circuitBreaker.on('circuit-opened', (data) => {
            this.stats.circuitBreaks++;
            this.emit('circuit-opened', data);
        });
    }

    /**
     * Execute a request with full self-healing
     */
    async execute(serviceId, requestFn, options = {}) {
        this.stats.totalRequests++;

        console.log(`\n🛡️ Self-Healing Execution: ${serviceId}`);

        // Check circuit breaker
        if (!this.circuitBreaker.canRequest(serviceId)) {
            console.log(`   🔴 Circuit open, checking fallbacks...`);

            const fallbacks = this.fallback.getFallbacks(serviceId);
            if (fallbacks.length > 0) {
                this.stats.fallbacksUsed++;
                return this.executeWithFallbacks(fallbacks, requestFn, options);
            }

            throw new Error(`Circuit open for ${serviceId} and no fallbacks available`);
        }

        try {
            // Execute with retry
            const result = await this.retry.execute(
                () => requestFn(serviceId),
                { serviceId }
            );

            this.circuitBreaker.recordSuccess(serviceId);
            this.stats.successfulRequests++;
            console.log(`   ✅ Success`);

            return result;

        } catch (error) {
            this.circuitBreaker.recordFailure(serviceId, error);
            this.stats.failedRequests++;

            // Try fallbacks
            const fallbacks = this.fallback.getFallbacks(serviceId);
            if (fallbacks.length > 0) {
                console.log(`   🔄 Primary failed, trying fallbacks...`);
                this.stats.fallbacksUsed++;
                return this.executeWithFallbacks(fallbacks, requestFn, options);
            }

            throw error;
        }
    }

    /**
     * Execute with fallback chain
     */
    async executeWithFallbacks(fallbackIds, requestFn, options = {}) {
        for (const fallbackId of fallbackIds) {
            if (!this.circuitBreaker.canRequest(fallbackId)) {
                console.log(`   ⏭️ Skipping ${fallbackId} (circuit open)`);
                continue;
            }

            try {
                const result = await this.retry.execute(
                    () => requestFn(fallbackId),
                    { serviceId: fallbackId }
                );

                this.circuitBreaker.recordSuccess(fallbackId);
                this.stats.successfulRequests++;
                console.log(`   ✅ Fallback success: ${fallbackId}`);

                return result;

            } catch (error) {
                this.circuitBreaker.recordFailure(fallbackId, error);
                console.log(`   ❌ Fallback failed: ${fallbackId}`);
            }
        }

        this.stats.failedRequests++;
        throw new Error('All services and fallbacks failed');
    }

    /**
     * Register fallback chain for a service
     */
    registerFallbacks(primaryId, fallbackIds) {
        this.fallback.registerFallbacks(primaryId, fallbackIds);
    }

    /**
     * Get healing stats
     */
    getStats() {
        return {
            ...this.stats,
            successRate: this.stats.totalRequests > 0
                ? ((this.stats.successfulRequests / this.stats.totalRequests) * 100).toFixed(1) + '%'
                : 'N/A',
            circuits: this.circuitBreaker.getStates()
        };
    }

    /**
     * Reset all stats and circuits
     */
    reset() {
        this.stats = {
            totalRequests: 0,
            successfulRequests: 0,
            failedRequests: 0,
            retriedRequests: 0,
            circuitBreaks: 0,
            fallbacksUsed: 0
        };
        this.circuitBreaker.circuits.clear();
    }
}

module.exports = {
    SelfHealingEngine,
    RetryHandler,
    CircuitBreaker,
    FallbackHandler,
    ERROR_TYPES,
    CIRCUIT_STATES
};
