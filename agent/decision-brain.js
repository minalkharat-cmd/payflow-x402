/**
 * PayFlow x402 - Decision Brain
 * Intelligent Economic Decision Layer for AI Agents
 * 
 * Enables agents to evaluate data value before paying:
 * - Value Estimation
 * - ROI Calculation
 * - Reputation Checking
 * - Budget Management
 * - Strategy-based Decision Making
 * 
 * Built for Cronos x402 Paytech Hackathon
 */

const { ethers } = require('ethers');
const fs = require('fs');
const path = require('path');

// Strategy weights for different agent personalities
const STRATEGY_WEIGHTS = {
    aggressive: {
        value: 0.20,
        roi: 0.40,
        reputation: 0.15,
        budget: 0.25,
        threshold: 45  // Lower threshold = more willing to pay
    },
    balanced: {
        value: 0.30,
        roi: 0.30,
        reputation: 0.20,
        budget: 0.20,
        threshold: 55
    },
    conservative: {
        value: 0.25,
        roi: 0.20,
        reputation: 0.30,
        budget: 0.25,
        threshold: 70  // Higher threshold = more cautious
    }
};

// Service value multipliers (how valuable is each service type)
const SERVICE_VALUE_MULTIPLIERS = {
    'ai-market-analysis': 2.5,   // High value - actionable trading signals
    'sentiment-data': 1.8,       // Medium-high value - sentiment insights
    'price-feed': 1.2,           // Basic value - commodity data
    'default': 1.0
};

/**
 * Value Estimator - Estimates the potential value of premium data
 */
class ValueEstimator {
    constructor() {
        this.marketVolatility = 0.5; // 0-1, higher = more volatile
    }

    /**
     * Set current market volatility (would be fetched from real API in production)
     */
    setMarketVolatility(volatility) {
        this.marketVolatility = Math.max(0, Math.min(1, volatility));
    }

    /**
     * Estimate the value of a service
     * @returns {Object} { estimatedValue, score, factors }
     */
    async estimateValue(serviceId, priceWei) {
        const price = Number(ethers.formatEther(priceWei));
        
        // Get service type multiplier
        const multiplier = SERVICE_VALUE_MULTIPLIERS[serviceId] || SERVICE_VALUE_MULTIPLIERS.default;
        
        // Calculate base value (service type + volatility bonus)
        const volatilityBonus = this.marketVolatility * 0.3; // Up to 30% bonus in volatile markets
        const baseValue = price * multiplier * (1 + volatilityBonus);
        
        // Calculate value score (0-100)
        const valueRatio = baseValue / price;
        const score = Math.min(100, Math.round(valueRatio * 40)); // Cap at 100

        return {
            estimatedValue: baseValue,
            priceInTCRO: price,
            multiplier,
            volatilityBonus: volatilityBonus * 100,
            score,
            factors: [
                `Service type: ${serviceId} (${multiplier}x multiplier)`,
                `Market volatility: ${(this.marketVolatility * 100).toFixed(0)}%`,
                `Value ratio: ${valueRatio.toFixed(2)}x`
            ]
        };
    }
}

/**
 * ROI Calculator - Calculates expected return on investment
 */
class ROICalculator {
    constructor() {
        this.historicalSuccessRate = 0.75; // 75% success rate default
    }

    /**
     * Calculate expected ROI
     * @returns {Object} { expectedROI, riskAdjustedROI, score }
     */
    async calculateROI(priceWei, estimatedValue, successProbability = null) {
        const price = Number(ethers.formatEther(priceWei));
        const probability = successProbability || this.historicalSuccessRate;
        
        // Expected value = estimatedValue * probability
        const expectedValue = estimatedValue * probability;
        
        // Expected ROI = (expectedValue - price) / price
        const expectedROI = (expectedValue - price) / price;
        
        // Risk-adjusted ROI (penalize uncertainty)
        const uncertaintyPenalty = 1 - probability;
        const riskAdjustedROI = expectedROI * (1 - uncertaintyPenalty * 0.5);
        
        // Score (0-100) based on risk-adjusted ROI
        // 0% ROI = 50, positive ROI increases, negative decreases
        const score = Math.max(0, Math.min(100, 50 + riskAdjustedROI * 50));

        return {
            expectedROI: expectedROI * 100,          // As percentage
            riskAdjustedROI: riskAdjustedROI * 100,  // As percentage
            successProbability: probability,
            score: Math.round(score),
            factors: [
                `Expected ROI: ${(expectedROI * 100).toFixed(1)}%`,
                `Success probability: ${(probability * 100).toFixed(0)}%`,
                `Risk-adjusted ROI: ${(riskAdjustedROI * 100).toFixed(1)}%`
            ]
        };
    }
}

/**
 * Reputation Checker - Checks provider/service reputation on-chain
 */
class ReputationChecker {
    /**
     * Check reputation from on-chain data
     * @param {Contract} contract - The PayFlowOrchestrator contract
     * @param {string} serviceId - Service to check
     * @returns {Object} { reputationScore, reliability, score }
     */
    async checkReputation(contract, serviceId) {
        try {
            const serviceInfo = await contract.getServiceInfo(serviceId);
            
            const reputation = Number(serviceInfo.reputation);      // 0-100
            const totalCalls = Number(serviceInfo.totalCalls);
            const isActive = serviceInfo.isActive;
            
            // Calculate reliability based on usage
            let usageScore = Math.min(100, totalCalls * 5); // 20+ calls = max score
            
            // Combine reputation and usage
            const combinedScore = (reputation * 0.6) + (usageScore * 0.4);
            
            // Penalty if not active
            const finalScore = isActive ? combinedScore : combinedScore * 0.5;

            return {
                onChainReputation: reputation,
                totalCalls,
                isActive,
                score: Math.round(finalScore),
                factors: [
                    `On-chain reputation: ${reputation}/100`,
                    `Total calls: ${totalCalls}`,
                    `Active: ${isActive ? 'Yes' : 'No'}`
                ]
            };
        } catch (error) {
            // Service not found on-chain - use conservative defaults
            return {
                onChainReputation: 50,
                totalCalls: 0,
                isActive: false,
                score: 30,
                factors: [
                    'Service not yet on-chain',
                    'Using conservative defaults'
                ]
            };
        }
    }
}

/**
 * Budget Manager - Manages agent spending limits
 */
class BudgetManager {
    constructor(config = {}) {
        this.dailyLimit = config.dailyLimit || ethers.parseEther('0.1');     // 0.1 TCRO/day
        this.perServiceLimit = config.perServiceLimit || ethers.parseEther('0.05'); // 0.05 TCRO per service
        this.maxSingleTx = config.maxSingleTx || ethers.parseEther('0.02');  // 0.02 TCRO max single tx
        
        this.dailySpent = BigInt(0);
        this.serviceSpent = new Map();
        this.lastReset = Date.now();
    }

    /**
     * Reset daily budget if new day
     */
    checkDailyReset() {
        const now = Date.now();
        const dayMs = 24 * 60 * 60 * 1000;
        if (now - this.lastReset > dayMs) {
            this.dailySpent = BigInt(0);
            this.serviceSpent.clear();
            this.lastReset = now;
        }
    }

    /**
     * Check if agent can afford a payment
     * @returns {Object} { canAfford, score, constraints }
     */
    canAfford(priceWei, serviceId) {
        this.checkDailyReset();
        
        const price = BigInt(priceWei);
        const constraints = [];
        let score = 100;

        // Check max single transaction
        if (price > this.maxSingleTx) {
            constraints.push(`Exceeds max single tx (${ethers.formatEther(this.maxSingleTx)} TCRO)`);
            score -= 40;
        }

        // Check daily limit
        const remainingDaily = this.dailyLimit - this.dailySpent;
        if (price > remainingDaily) {
            constraints.push(`Exceeds daily budget (${ethers.formatEther(remainingDaily)} TCRO remaining)`);
            score -= 50;
        } else {
            // Score based on how much budget this uses
            const percentOfRemaining = Number(price * BigInt(100) / remainingDaily);
            if (percentOfRemaining > 50) score -= 10;
            if (percentOfRemaining > 80) score -= 20;
        }

        // Check per-service limit
        const serviceSpent = this.serviceSpent.get(serviceId) || BigInt(0);
        const remainingService = this.perServiceLimit - serviceSpent;
        if (price > remainingService) {
            constraints.push(`Exceeds per-service limit for ${serviceId}`);
            score -= 30;
        }

        return {
            canAfford: score >= 50,
            score: Math.max(0, score),
            remainingDaily: ethers.formatEther(remainingDaily),
            remainingService: ethers.formatEther(remainingService),
            constraints,
            factors: constraints.length > 0 ? constraints : ['Within all budget limits']
        };
    }

    /**
     * Record a spend
     */
    recordSpend(priceWei, serviceId) {
        const price = BigInt(priceWei);
        this.dailySpent += price;
        
        const serviceSpent = this.serviceSpent.get(serviceId) || BigInt(0);
        this.serviceSpent.set(serviceId, serviceSpent + price);
    }
}

/**
 * Strategy Engine - Combines all factors into final decision
 */
class StrategyEngine {
    constructor(strategy = 'balanced') {
        if (!STRATEGY_WEIGHTS[strategy]) {
            throw new Error(`Unknown strategy: ${strategy}. Use: aggressive, balanced, conservative`);
        }
        this.strategy = strategy;
        this.weights = STRATEGY_WEIGHTS[strategy];
    }

    /**
     * Make final decision based on all factors
     * @returns {Object} { shouldPay, confidence, score, reasoning }
     */
    decide(factors) {
        const { valueScore, roiScore, reputationScore, budgetScore } = factors;
        
        // Calculate weighted score
        const weightedScore = 
            valueScore * this.weights.value +
            roiScore * this.weights.roi +
            reputationScore * this.weights.reputation +
            budgetScore * this.weights.budget;
        
        const finalScore = Math.round(weightedScore);
        const shouldPay = finalScore >= this.weights.threshold;
        const confidence = finalScore / 100;

        // Generate reasoning
        const reasoning = this.generateReasoning(factors, finalScore, shouldPay);

        return {
            shouldPay,
            confidence,
            score: finalScore,
            threshold: this.weights.threshold,
            strategy: this.strategy,
            reasoning
        };
    }

    generateReasoning(factors, score, shouldPay) {
        const parts = [];
        
        // Identify strongest/weakest factors
        const factorScores = [
            { name: 'Value', score: factors.valueScore },
            { name: 'ROI', score: factors.roiScore },
            { name: 'Reputation', score: factors.reputationScore },
            { name: 'Budget', score: factors.budgetScore }
        ].sort((a, b) => b.score - a.score);

        const strongest = factorScores[0];
        const weakest = factorScores[3];

        if (shouldPay) {
            parts.push(`Approved: ${strongest.name} score strong (${strongest.score}/100)`);
            if (weakest.score < 50) {
                parts.push(`Note: ${weakest.name} is a concern (${weakest.score}/100)`);
            }
        } else {
            parts.push(`Declined: Score ${score} below ${this.strategy} threshold`);
            if (weakest.score < 40) {
                parts.push(`Main issue: ${weakest.name} too low (${weakest.score}/100)`);
            }
        }

        return parts.join('. ');
    }
}

/**
 * Decision Brain - Main class that orchestrates all components
 */
class DecisionBrain {
    constructor(config = {}) {
        this.valueEstimator = new ValueEstimator();
        this.roiCalculator = new ROICalculator();
        this.reputationChecker = new ReputationChecker();
        this.budgetManager = new BudgetManager(config);
        this.strategyEngine = new StrategyEngine(config.strategy || 'balanced');
        
        this.learningEnabled = config.learningEnabled !== false;
        this.historyPath = path.join(__dirname, 'decision-history.json');
        this.history = this.loadHistory();
    }

    /**
     * Load decision history from file
     */
    loadHistory() {
        try {
            if (fs.existsSync(this.historyPath)) {
                return JSON.parse(fs.readFileSync(this.historyPath, 'utf8'));
            }
        } catch (e) {
            console.log('   Creating new decision history');
        }
        return { decisions: [], stats: { total: 0, paid: 0, declined: 0 } };
    }

    /**
     * Save decision history to file
     */
    saveHistory() {
        if (this.learningEnabled) {
            fs.writeFileSync(this.historyPath, JSON.stringify(this.history, null, 2));
        }
    }

    /**
     * Main evaluation method - decides whether to pay
     * @param {Object} challenge - The x402 challenge from server
     * @param {Contract} contract - The PayFlowOrchestrator contract
     * @returns {Object} Decision result with reasoning
     */
    async evaluate(challenge, contract) {
        console.log('\n🧠 Decision Brain Analysis:');
        console.log('─'.repeat(45));
        
        const serviceId = challenge.serviceId;
        const priceWei = challenge.priceWei;

        // 1. Estimate Value
        const valueResult = await this.valueEstimator.estimateValue(serviceId, priceWei);
        console.log(`   ├─ Value Score: ${valueResult.score}/100`);
        
        // 2. Calculate ROI
        const roiResult = await this.roiCalculator.calculateROI(
            priceWei, 
            valueResult.estimatedValue
        );
        console.log(`   ├─ ROI Score: ${roiResult.score}/100 (Expected: ${roiResult.expectedROI.toFixed(1)}%)`);
        
        // 3. Check Reputation
        const reputationResult = await this.reputationChecker.checkReputation(contract, serviceId);
        console.log(`   ├─ Reputation: ${reputationResult.score}/100`);
        
        // 4. Check Budget
        const budgetResult = this.budgetManager.canAfford(priceWei, serviceId);
        console.log(`   ├─ Budget: ${budgetResult.score}/100`);
        
        // 5. Make Final Decision
        const decision = this.strategyEngine.decide({
            valueScore: valueResult.score,
            roiScore: roiResult.score,
            reputationScore: reputationResult.score,
            budgetScore: budgetResult.score
        });
        
        console.log(`   └─ Final Score: ${decision.score}/100 (threshold: ${decision.threshold})`);
        console.log('─'.repeat(45));

        // Record decision in history
        if (this.learningEnabled) {
            this.recordDecision({
                serviceId,
                price: ethers.formatEther(priceWei),
                decision: decision.shouldPay,
                score: decision.score,
                timestamp: new Date().toISOString()
            });
        }

        // If paying, record the spend
        if (decision.shouldPay) {
            this.budgetManager.recordSpend(priceWei, serviceId);
        }

        return {
            shouldPay: decision.shouldPay,
            confidence: decision.confidence,
            reasoning: decision.reasoning,
            details: {
                value: valueResult,
                roi: roiResult,
                reputation: reputationResult,
                budget: budgetResult,
                strategy: decision.strategy,
                score: decision.score,
                threshold: decision.threshold
            }
        };
    }

    /**
     * Record decision for learning
     */
    recordDecision(decision) {
        this.history.decisions.push(decision);
        this.history.stats.total++;
        if (decision.decision) {
            this.history.stats.paid++;
        } else {
            this.history.stats.declined++;
        }
        this.saveHistory();
    }

    /**
     * Set market volatility (0-1)
     */
    setMarketVolatility(volatility) {
        this.valueEstimator.setMarketVolatility(volatility);
    }

    /**
     * Get decision statistics
     */
    getStats() {
        return {
            ...this.history.stats,
            approvalRate: this.history.stats.total > 0 
                ? (this.history.stats.paid / this.history.stats.total * 100).toFixed(1) + '%'
                : 'N/A'
        };
    }
}

module.exports = {
    DecisionBrain,
    ValueEstimator,
    ROICalculator,
    ReputationChecker,
    BudgetManager,
    StrategyEngine,
    STRATEGY_WEIGHTS
};
