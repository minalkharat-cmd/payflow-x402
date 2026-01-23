/**
 * PayFlow x402 - Autonomy Module
 * Main entry point for advanced autonomous agent capabilities
 * 
 * Exports:
 * - ServicePipeline: Multi-service execution
 * - ServiceDiscovery: On-chain service discovery
 * - SelfHealingEngine: Error recovery
 * - AutonomousAgent: Full autonomous wrapper
 * 
 * Built for Cronos x402 Paytech Hackathon
 */

const { ServicePipeline, executePipeline, EXECUTION_MODES, AGGREGATION_STRATEGIES } = require('./pipeline');
const { ServiceDiscovery, SERVICE_CATEGORIES } = require('./discovery');
const { SelfHealingEngine, RetryHandler, CircuitBreaker, FallbackHandler, ERROR_TYPES, CIRCUIT_STATES } = require('./self-healing');
const { ethers } = require('ethers');

/**
 * Autonomous Agent Wrapper
 * Provides full autonomy capabilities by combining all modules
 */
class AutonomousAgent {
    constructor(baseAgent, options = {}) {
        this.agent = baseAgent;
        this.provider = baseAgent.provider;
        this.contract = baseAgent.contract;

        // Initialize modules
        this.discovery = new ServiceDiscovery(
            this.provider,
            baseAgent.contract.target,
            options.discovery
        );

        this.selfHealing = new SelfHealingEngine(options.selfHealing);

        this.pipeline = null; // Created per execution

        // Autonomy state
        this.isAutonomous = false;
        this.goals = [];
        this.executionLog = [];

        // Configuration
        this.config = {
            maxBudget: options.maxBudget || ethers.parseEther('0.1'),
            autoDiscover: options.autoDiscover !== false,
            goalTimeout: options.goalTimeout || 300000, // 5 minutes
            logActions: options.logActions !== false
        };

        console.log('🤖 Autonomous Agent initialized');
    }

    /**
     * Enable autonomous mode
     */
    async enableAutonomy() {
        console.log('\n🚀 Enabling Autonomous Mode...');

        // Scan for available services
        if (this.config.autoDiscover) {
            await this.discovery.scanServices();
        }

        // Register default fallbacks
        this.setupDefaultFallbacks();

        this.isAutonomous = true;
        console.log('✅ Autonomous mode enabled');

        return this.getStatus();
    }

    /**
     * Setup default fallback chains
     */
    setupDefaultFallbacks() {
        // Market analysis fallbacks
        this.selfHealing.registerFallbacks('ai-market-analysis', [
            'technical-analysis',
            'price-prediction'
        ]);

        // Sentiment fallbacks
        this.selfHealing.registerFallbacks('sentiment-data', [
            'social-sentiment',
            'news-sentiment'
        ]);
    }

    /**
     * Execute a high-level goal
     * @param {Object} goal - { objective, budget, constraints, timeout }
     */
    async executeGoal(goal) {
        console.log('\n' + '═'.repeat(60));
        console.log(`🎯 GOAL: ${goal.objective}`);
        console.log('═'.repeat(60));

        const startTime = Date.now();
        const budget = goal.budget || this.config.maxBudget;

        try {
            // 1. Build optimal pipeline based on goal
            const services = await this.discovery.buildPipeline(goal.objective, {
                maxTotal: budget
            });

            if (services.length === 0) {
                console.log('❌ No suitable services found for goal');
                return { success: false, reason: 'No services available' };
            }

            // 2. Create pipeline
            this.pipeline = new ServicePipeline(this.agent, {
                mode: EXECUTION_MODES.PARALLEL,
                aggregation: AGGREGATION_STRATEGIES.WEIGHTED_AVERAGE
            });

            // 3. Wrap execution with self-healing
            const wrappedServices = services.map(s => ({
                ...s,
                executor: async (serviceId) => {
                    return this.selfHealing.execute(
                        serviceId,
                        (sid) => this.agent.requestPremiumData(sid)
                    );
                }
            }));

            // 4. Execute pipeline
            const result = await this.pipeline.execute(services);

            const duration = Date.now() - startTime;

            // 5. Log execution
            this.logExecution({
                goal: goal.objective,
                services: services.map(s => s.serviceId),
                result: result.aggregated,
                duration,
                success: result.success
            });

            console.log('\n' + '═'.repeat(60));
            console.log('📊 GOAL RESULT:');
            console.log(`   Recommendation: ${result.aggregated?.recommendation || 'N/A'}`);
            console.log(`   Confidence: ${((result.aggregated?.confidence || 0) * 100).toFixed(1)}%`);
            console.log(`   Duration: ${duration}ms`);
            console.log('═'.repeat(60));

            return {
                success: result.success,
                recommendation: result.aggregated?.recommendation,
                confidence: result.aggregated?.confidence,
                details: result.aggregated,
                servicesUsed: result.servicesUsed,
                duration
            };

        } catch (error) {
            console.error('❌ Goal execution failed:', error.message);
            return { success: false, error: error.message };
        }
    }

    /**
     * Execute a simple task with self-healing
     */
    async executeTask(serviceId) {
        if (!this.isAutonomous) {
            return this.agent.requestPremiumData(serviceId);
        }

        return this.selfHealing.execute(
            serviceId,
            (sid) => this.agent.requestPremiumData(sid)
        );
    }

    /**
     * Execute multiple services in parallel
     */
    async executeMultiple(serviceIds, options = {}) {
        const services = serviceIds.map((id, i) => ({
            serviceId: id,
            weight: options.weights?.[i] || 1,
            required: options.required?.includes(id) || false
        }));

        const pipeline = new ServicePipeline(this.agent, {
            mode: options.mode || EXECUTION_MODES.PARALLEL,
            aggregation: options.aggregation || AGGREGATION_STRATEGIES.WEIGHTED_AVERAGE
        });

        return pipeline.execute(services);
    }

    /**
     * Discover and list available services
     */
    async discoverServices(filters = {}) {
        return this.discovery.getServices(filters);
    }

    /**
     * Get the best service for a category
     */
    async getBestService(category, preferences = {}) {
        return this.discovery.getBestService(category, preferences);
    }

    /**
     * Log an execution for analytics
     */
    logExecution(record) {
        if (this.config.logActions) {
            this.executionLog.push({
                ...record,
                timestamp: new Date().toISOString()
            });

            // Keep last 100 entries
            if (this.executionLog.length > 100) {
                this.executionLog.shift();
            }
        }
    }

    /**
     * Get autonomy status
     */
    getStatus() {
        return {
            isAutonomous: this.isAutonomous,
            discoveryStats: this.discovery.getStats(),
            healingStats: this.selfHealing.getStats(),
            recentExecutions: this.executionLog.slice(-5),
            config: {
                maxBudget: ethers.formatEther(this.config.maxBudget) + ' TCRO',
                autoDiscover: this.config.autoDiscover,
                goalTimeout: this.config.goalTimeout
            }
        };
    }

    /**
     * Get execution analytics
     */
    getAnalytics() {
        const executions = this.executionLog;

        if (executions.length === 0) {
            return { message: 'No executions yet' };
        }

        const successful = executions.filter(e => e.success);
        const avgDuration = executions.reduce((s, e) => s + e.duration, 0) / executions.length;
        const servicesUsed = [...new Set(executions.flatMap(e => e.services))];

        return {
            totalExecutions: executions.length,
            successRate: ((successful.length / executions.length) * 100).toFixed(1) + '%',
            avgDuration: Math.round(avgDuration) + 'ms',
            uniqueServices: servicesUsed.length,
            recentGoals: executions.slice(-5).map(e => e.goal)
        };
    }

    /**
     * Print status dashboard
     */
    printDashboard() {
        const status = this.getStatus();
        const analytics = this.getAnalytics();
        const healing = status.healingStats;

        console.log(`
╔════════════════════════════════════════════════════════════╗
║              🤖 PayFlow Autonomous Agent                    ║
╠════════════════════════════════════════════════════════════╣
║  Mode: ${this.isAutonomous ? 'AUTONOMOUS' : 'MANUAL'}                                    ║
║  Budget: ${status.config.maxBudget}                                    ║
╠════════════════════════════════════════════════════════════╣
║  📡 Discovery                                               ║
║     Services Found: ${String(status.discoveryStats.totalServices).padEnd(10)}Active: ${status.discoveryStats.activeServices}              ║
║     Avg Reputation: ${String(status.discoveryStats.avgReputation).padEnd(10)}                          ║
╠════════════════════════════════════════════════════════════╣
║  🛡️ Self-Healing                                            ║
║     Success Rate: ${String(healing.successRate).padEnd(12)}Fallbacks: ${healing.fallbacksUsed}           ║
║     Circuit Breaks: ${String(healing.circuitBreaks).padEnd(10)}                          ║
╠════════════════════════════════════════════════════════════╣
║  📊 Analytics                                               ║
║     Total Executions: ${String(analytics.totalExecutions || 0).padEnd(8)}                          ║
║     Success Rate: ${String(analytics.successRate || 'N/A').padEnd(12)}                          ║
╚════════════════════════════════════════════════════════════╝
        `);
    }
}

module.exports = {
    // Main wrapper
    AutonomousAgent,

    // Pipeline
    ServicePipeline,
    executePipeline,
    EXECUTION_MODES,
    AGGREGATION_STRATEGIES,

    // Discovery
    ServiceDiscovery,
    SERVICE_CATEGORIES,

    // Self-Healing
    SelfHealingEngine,
    RetryHandler,
    CircuitBreaker,
    FallbackHandler,
    ERROR_TYPES,
    CIRCUIT_STATES
};
