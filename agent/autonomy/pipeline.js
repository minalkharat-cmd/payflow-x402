/**
 * PayFlow x402 - Multi-Service Pipeline
 * Enables agents to chain multiple paid services automatically
 * 
 * Features:
 * - Parallel service execution
 * - Weighted result aggregation
 * - Automatic fallback on failure
 * 
 * Built for Cronos x402 Paytech Hackathon
 */

const { EventEmitter } = require('events');

/**
 * Pipeline execution modes
 */
const EXECUTION_MODES = {
    PARALLEL: 'parallel',      // Execute all services simultaneously
    SEQUENTIAL: 'sequential',  // Execute one after another
    CONDITIONAL: 'conditional' // Execute based on previous results
};

/**
 * Pipeline result aggregation strategies
 */
const AGGREGATION_STRATEGIES = {
    WEIGHTED_AVERAGE: 'weighted_average',
    MAJORITY_VOTE: 'majority_vote',
    FIRST_SUCCESS: 'first_success',
    ALL_MUST_PASS: 'all_must_pass'
};

/**
 * Multi-Service Pipeline
 * Orchestrates execution of multiple paid services
 */
class ServicePipeline extends EventEmitter {
    constructor(agent, options = {}) {
        super();
        this.agent = agent;
        this.mode = options.mode || EXECUTION_MODES.PARALLEL;
        this.aggregationStrategy = options.aggregation || AGGREGATION_STRATEGIES.WEIGHTED_AVERAGE;
        this.maxConcurrent = options.maxConcurrent || 5;
        this.timeout = options.timeout || 30000; // 30 seconds
        this.results = new Map();
    }

    /**
     * Execute a pipeline of services
     * @param {Array} services - Array of { serviceId, weight, required }
     * @returns {Object} Aggregated result
     */
    async execute(services) {
        console.log('\n🔗 Pipeline Execution Starting...');
        console.log(`   Mode: ${this.mode}`);
        console.log(`   Services: ${services.length}`);
        console.log('─'.repeat(50));

        const startTime = Date.now();
        this.results.clear();

        try {
            let results;

            switch (this.mode) {
                case EXECUTION_MODES.PARALLEL:
                    results = await this.executeParallel(services);
                    break;
                case EXECUTION_MODES.SEQUENTIAL:
                    results = await this.executeSequential(services);
                    break;
                case EXECUTION_MODES.CONDITIONAL:
                    results = await this.executeConditional(services);
                    break;
                default:
                    results = await this.executeParallel(services);
            }

            const aggregated = this.aggregate(results, services);
            const duration = Date.now() - startTime;

            console.log('─'.repeat(50));
            console.log(`✅ Pipeline completed in ${duration}ms`);
            console.log(`   Successful: ${results.filter(r => r.success).length}/${services.length}`);

            this.emit('complete', { results, aggregated, duration });

            return {
                success: true,
                results,
                aggregated,
                duration,
                servicesUsed: services.length
            };

        } catch (error) {
            console.error('❌ Pipeline failed:', error.message);
            this.emit('error', error);

            return {
                success: false,
                error: error.message,
                results: Array.from(this.results.values())
            };
        }
    }

    /**
     * Execute services in parallel
     */
    async executeParallel(services) {
        console.log('   ⚡ Executing in parallel...');

        const promises = services.map(async (service, index) => {
            const result = await this.executeService(service, index);
            this.results.set(service.serviceId, result);
            return result;
        });

        // Execute with timeout
        const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Pipeline timeout')), this.timeout)
        );

        return Promise.race([
            Promise.all(promises),
            timeoutPromise
        ]);
    }

    /**
     * Execute services sequentially
     */
    async executeSequential(services) {
        console.log('   📋 Executing sequentially...');

        const results = [];

        for (let i = 0; i < services.length; i++) {
            const service = services[i];
            const result = await this.executeService(service, i);
            this.results.set(service.serviceId, result);
            results.push(result);

            // Stop if required service fails
            if (service.required && !result.success) {
                console.log(`   ⚠️ Required service ${service.serviceId} failed, stopping pipeline`);
                break;
            }
        }

        return results;
    }

    /**
     * Execute conditionally based on previous results
     */
    async executeConditional(services) {
        console.log('   🔀 Executing conditionally...');

        const results = [];
        let context = {};

        for (let i = 0; i < services.length; i++) {
            const service = services[i];

            // Check condition if specified
            if (service.condition && !this.evaluateCondition(service.condition, context)) {
                console.log(`   ⏭️ Skipping ${service.serviceId} (condition not met)`);
                continue;
            }

            const result = await this.executeService(service, i);
            this.results.set(service.serviceId, result);
            results.push(result);

            // Update context for next service
            if (result.success) {
                context[service.serviceId] = result.data;
            }
        }

        return results;
    }

    /**
     * Execute a single service
     */
    async executeService(service, index) {
        const startTime = Date.now();

        try {
            console.log(`   [${index + 1}] Requesting ${service.serviceId}...`);

            // Use agent's request method
            const data = await this.agent.requestPremiumData(service.serviceId);

            const duration = Date.now() - startTime;

            if (data) {
                console.log(`   [${index + 1}] ✅ ${service.serviceId} (${duration}ms)`);
                return {
                    serviceId: service.serviceId,
                    success: true,
                    data,
                    duration,
                    weight: service.weight || 1
                };
            } else {
                console.log(`   [${index + 1}] ❌ ${service.serviceId} - No data returned`);
                return {
                    serviceId: service.serviceId,
                    success: false,
                    error: 'No data returned',
                    duration,
                    weight: service.weight || 1
                };
            }

        } catch (error) {
            const duration = Date.now() - startTime;
            console.log(`   [${index + 1}] ❌ ${service.serviceId} - ${error.message}`);

            return {
                serviceId: service.serviceId,
                success: false,
                error: error.message,
                duration,
                weight: service.weight || 1
            };
        }
    }

    /**
     * Aggregate results based on strategy
     */
    aggregate(results, services) {
        const successfulResults = results.filter(r => r.success);

        if (successfulResults.length === 0) {
            return { aggregated: null, confidence: 0, strategy: this.aggregationStrategy };
        }

        switch (this.aggregationStrategy) {
            case AGGREGATION_STRATEGIES.WEIGHTED_AVERAGE:
                return this.weightedAverage(successfulResults);
            case AGGREGATION_STRATEGIES.MAJORITY_VOTE:
                return this.majorityVote(successfulResults);
            case AGGREGATION_STRATEGIES.FIRST_SUCCESS:
                return this.firstSuccess(successfulResults);
            case AGGREGATION_STRATEGIES.ALL_MUST_PASS:
                return this.allMustPass(results, services);
            default:
                return this.weightedAverage(successfulResults);
        }
    }

    /**
     * Weighted average aggregation
     */
    weightedAverage(results) {
        const totalWeight = results.reduce((sum, r) => sum + r.weight, 0);

        // Aggregate numeric signals
        const signals = {};

        for (const result of results) {
            const data = result.data;
            const weight = result.weight / totalWeight;

            // Aggregate confidence scores
            if (data?.confidence !== undefined) {
                signals.confidence = (signals.confidence || 0) + (data.confidence * weight);
            }

            // Aggregate sentiment scores
            if (data?.score !== undefined) {
                signals.score = (signals.score || 0) + (data.score * weight);
            }

            // Collect all signals
            if (data?.signals) {
                signals.allSignals = [...(signals.allSignals || []), ...data.signals];
            }

            // Collect recommendations
            if (data?.recommendation || data?.analysis) {
                signals.recommendations = signals.recommendations || [];
                signals.recommendations.push({
                    service: result.serviceId,
                    value: data.recommendation || data.analysis,
                    weight: result.weight
                });
            }
        }

        // Determine final recommendation based on weighted votes
        let finalRecommendation = 'HOLD';
        if (signals.recommendations) {
            const votes = { BUY: 0, SELL: 0, HOLD: 0, BULLISH: 0, BEARISH: 0, POSITIVE: 0, NEGATIVE: 0 };
            for (const rec of signals.recommendations) {
                if (votes[rec.value] !== undefined) {
                    votes[rec.value] += rec.weight;
                }
            }
            // Map signals to actions
            const buySignal = votes.BUY + votes.BULLISH + votes.POSITIVE;
            const sellSignal = votes.SELL + votes.BEARISH + votes.NEGATIVE;

            if (buySignal > sellSignal) finalRecommendation = 'BUY';
            else if (sellSignal > buySignal) finalRecommendation = 'SELL';
        }

        return {
            strategy: 'weighted_average',
            recommendation: finalRecommendation,
            confidence: signals.confidence || 0,
            score: signals.score || 0,
            signals: signals.allSignals || [],
            sourceCount: results.length,
            details: signals.recommendations
        };
    }

    /**
     * Majority vote aggregation
     */
    majorityVote(results) {
        const votes = {};

        for (const result of results) {
            const signal = result.data?.recommendation || result.data?.analysis || 'NEUTRAL';
            votes[signal] = (votes[signal] || 0) + 1;
        }

        const winner = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];

        return {
            strategy: 'majority_vote',
            recommendation: winner[0],
            votes: winner[1],
            totalVotes: results.length,
            confidence: winner[1] / results.length,
            breakdown: votes
        };
    }

    /**
     * First success wins
     */
    firstSuccess(results) {
        const first = results[0];
        return {
            strategy: 'first_success',
            recommendation: first.data?.recommendation || first.data?.analysis,
            data: first.data,
            source: first.serviceId
        };
    }

    /**
     * All must pass
     */
    allMustPass(results, services) {
        const required = services.filter(s => s.required);
        const requiredResults = results.filter(r =>
            required.some(s => s.serviceId === r.serviceId)
        );

        const allPassed = requiredResults.every(r => r.success);

        return {
            strategy: 'all_must_pass',
            passed: allPassed,
            requiredCount: required.length,
            passedCount: requiredResults.filter(r => r.success).length
        };
    }

    /**
     * Evaluate a condition against context
     */
    evaluateCondition(condition, context) {
        try {
            // Simple condition evaluation
            // condition = { field: 'sentiment-data.score', operator: '>', value: 0.5 }
            const [service, field] = condition.field.split('.');
            const value = context[service]?.[field];

            switch (condition.operator) {
                case '>': return value > condition.value;
                case '<': return value < condition.value;
                case '>=': return value >= condition.value;
                case '<=': return value <= condition.value;
                case '==': return value === condition.value;
                case '!=': return value !== condition.value;
                default: return true;
            }
        } catch {
            return true; // Default to running if condition fails
        }
    }
}

/**
 * Quick pipeline execution helper
 */
async function executePipeline(agent, services, options = {}) {
    const pipeline = new ServicePipeline(agent, options);
    return pipeline.execute(services);
}

module.exports = {
    ServicePipeline,
    executePipeline,
    EXECUTION_MODES,
    AGGREGATION_STRATEGIES
};
