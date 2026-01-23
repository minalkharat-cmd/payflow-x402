/**
 * PayFlow x402 - Dynamic Service Discovery
 * Auto-discover and manage services from on-chain registry
 * 
 * Features:
 * - Scan contract for registered services
 * - Filter by price, reputation, category
 * - Auto-update service pool
 * - Service health monitoring
 * 
 * Built for Cronos x402 Paytech Hackathon
 */

const { ethers } = require('ethers');
const { EventEmitter } = require('events');

/**
 * Service categories for filtering
 */
const SERVICE_CATEGORIES = {
    MARKET_ANALYSIS: ['ai-market-analysis', 'technical-analysis', 'price-prediction'],
    SENTIMENT: ['sentiment-data', 'social-sentiment', 'news-sentiment'],
    WHALE_TRACKING: ['whale-tracker', 'large-transactions', 'wallet-monitor'],
    PRICE_FEED: ['price-feed', 'ohlcv-data', 'real-time-price'],
    NEWS: ['news-feed', 'crypto-news', 'market-news']
};

/**
 * Extended contract ABI for service discovery
 */
const DISCOVERY_ABI = [
    'function getRegisteredServicesCount() external view returns (uint256)',
    'function registeredServices(uint256) external view returns (string)',
    'function getServiceInfo(string calldata serviceId) external view returns (tuple(address providerAddress, string serviceId, string name, string endpoint, uint256 pricePerCall, address paymentToken, bool isActive, uint256 reputation, uint256 totalCalls, uint256 registeredAt))'
];

/**
 * Service Discovery Engine
 * Automatically discovers and manages available services
 */
class ServiceDiscovery extends EventEmitter {
    constructor(provider, contractAddress, options = {}) {
        super();
        this.provider = provider;
        this.contractAddress = contractAddress;
        this.contract = new ethers.Contract(contractAddress, DISCOVERY_ABI, provider);

        // Cache of discovered services
        this.services = new Map();
        this.lastScan = null;

        // Configuration
        this.config = {
            maxPrice: options.maxPrice || ethers.parseEther('0.05'),
            minReputation: options.minReputation || 50,
            onlyActive: options.onlyActive !== false,
            refreshInterval: options.refreshInterval || 300000, // 5 minutes
            autoRefresh: options.autoRefresh || false
        };

        // Start auto-refresh if enabled
        if (this.config.autoRefresh) {
            this.startAutoRefresh();
        }
    }

    /**
     * Scan the contract for all registered services
     * @returns {Array} List of discovered services
     */
    async scanServices() {
        console.log('\n🔍 Scanning for services on-chain...');

        try {
            const count = await this.contract.getRegisteredServicesCount();
            console.log(`   Found ${count} registered services`);

            const discovered = [];

            for (let i = 0; i < count; i++) {
                try {
                    const serviceId = await this.contract.registeredServices(i);
                    const info = await this.contract.getServiceInfo(serviceId);

                    const service = {
                        serviceId: info.serviceId,
                        name: info.name,
                        endpoint: info.endpoint,
                        provider: info.providerAddress,
                        priceWei: info.pricePerCall.toString(),
                        priceFormatted: ethers.formatEther(info.pricePerCall) + ' TCRO',
                        paymentToken: info.paymentToken,
                        isActive: info.isActive,
                        reputation: Number(info.reputation),
                        totalCalls: Number(info.totalCalls),
                        registeredAt: new Date(Number(info.registeredAt) * 1000),
                        category: this.categorizeService(info.serviceId)
                    };

                    this.services.set(serviceId, service);
                    discovered.push(service);

                } catch (err) {
                    console.log(`   ⚠️ Failed to fetch service ${i}: ${err.message}`);
                }
            }

            this.lastScan = new Date();
            console.log(`   ✅ Cached ${discovered.length} services`);

            this.emit('scan-complete', discovered);
            return discovered;

        } catch (error) {
            console.error('❌ Service scan failed:', error.message);
            this.emit('scan-error', error);
            return [];
        }
    }

    /**
     * Get services matching specific criteria
     * @param {Object} filters - { category, maxPrice, minReputation, onlyActive }
     * @returns {Array} Filtered services
     */
    async getServices(filters = {}) {
        // Refresh cache if stale
        if (!this.lastScan || Date.now() - this.lastScan > this.config.refreshInterval) {
            await this.scanServices();
        }

        let services = Array.from(this.services.values());

        // Apply filters
        if (filters.category) {
            const categoryServices = SERVICE_CATEGORIES[filters.category] || [];
            services = services.filter(s =>
                categoryServices.some(cat => s.serviceId.includes(cat)) ||
                s.category === filters.category
            );
        }

        if (filters.maxPrice) {
            const maxPriceWei = typeof filters.maxPrice === 'string'
                ? BigInt(filters.maxPrice)
                : filters.maxPrice;
            services = services.filter(s => BigInt(s.priceWei) <= maxPriceWei);
        }

        if (filters.minReputation) {
            services = services.filter(s => s.reputation >= filters.minReputation);
        }

        if (filters.onlyActive !== false) {
            services = services.filter(s => s.isActive);
        }

        // Sort by reputation (highest first)
        services.sort((a, b) => b.reputation - a.reputation);

        return services;
    }

    /**
     * Get the best service for a specific need
     * @param {String} category - Service category
     * @param {Object} preferences - { preferCheap, preferReliable }
     * @returns {Object} Best matching service
     */
    async getBestService(category, preferences = {}) {
        const services = await this.getServices({
            category,
            maxPrice: this.config.maxPrice,
            minReputation: this.config.minReputation
        });

        if (services.length === 0) {
            return null;
        }

        // Score each service
        const scored = services.map(s => {
            let score = 0;

            // Base reputation score (0-40)
            score += (s.reputation / 100) * 40;

            // Usage score (0-20) - more calls = more trusted
            score += Math.min(20, s.totalCalls / 5);

            // Price score (0-20) - cheaper is better
            const maxPriceNum = Number(ethers.formatEther(this.config.maxPrice));
            const priceNum = Number(ethers.formatEther(s.priceWei));
            score += ((maxPriceNum - priceNum) / maxPriceNum) * 20;

            // Preference adjustments
            if (preferences.preferCheap) {
                score += ((maxPriceNum - priceNum) / maxPriceNum) * 20;
            }
            if (preferences.preferReliable) {
                score += (s.reputation / 100) * 20;
            }

            return { ...s, score };
        });

        // Sort by score
        scored.sort((a, b) => b.score - a.score);

        return scored[0];
    }

    /**
     * Build an optimal pipeline for a goal
     * @param {String} goal - High-level goal
     * @param {Object} budget - { maxTotal, maxPerService }
     * @returns {Array} Recommended service pipeline
     */
    async buildPipeline(goal, budget = {}) {
        console.log(`\n🎯 Building pipeline for: "${goal}"`);

        const maxTotal = budget.maxTotal || ethers.parseEther('0.05');
        const pipeline = [];
        let spent = BigInt(0);

        // Parse goal to determine needed services
        const neededCategories = this.parseGoalToCategories(goal);

        for (const category of neededCategories) {
            const service = await this.getBestService(category, { preferReliable: true });

            if (service) {
                const price = BigInt(service.priceWei);

                if (spent + price <= maxTotal) {
                    pipeline.push({
                        serviceId: service.serviceId,
                        weight: this.getCategoryWeight(category),
                        required: category === neededCategories[0] // First is required
                    });
                    spent += price;
                    console.log(`   ✅ Added: ${service.serviceId} (${service.priceFormatted})`);
                } else {
                    console.log(`   ⏭️ Skipped: ${service.serviceId} (budget exceeded)`);
                }
            }
        }

        console.log(`   📊 Pipeline: ${pipeline.length} services, ~${ethers.formatEther(spent)} TCRO`);

        return pipeline;
    }

    /**
     * Parse a goal into service categories
     */
    parseGoalToCategories(goal) {
        const goalLower = goal.toLowerCase();
        const categories = [];

        if (goalLower.includes('market') || goalLower.includes('analysis') || goalLower.includes('trade')) {
            categories.push('MARKET_ANALYSIS');
        }
        if (goalLower.includes('sentiment') || goalLower.includes('social')) {
            categories.push('SENTIMENT');
        }
        if (goalLower.includes('whale') || goalLower.includes('large')) {
            categories.push('WHALE_TRACKING');
        }
        if (goalLower.includes('price') || goalLower.includes('data')) {
            categories.push('PRICE_FEED');
        }
        if (goalLower.includes('news')) {
            categories.push('NEWS');
        }

        // Default to market analysis if nothing matched
        if (categories.length === 0) {
            categories.push('MARKET_ANALYSIS');
        }

        return categories;
    }

    /**
     * Get weight for a category (importance in decision)
     */
    getCategoryWeight(category) {
        const weights = {
            MARKET_ANALYSIS: 0.4,
            SENTIMENT: 0.25,
            WHALE_TRACKING: 0.2,
            PRICE_FEED: 0.1,
            NEWS: 0.05
        };
        return weights[category] || 0.2;
    }

    /**
     * Categorize a service based on ID
     */
    categorizeService(serviceId) {
        const id = serviceId.toLowerCase();

        for (const [category, keywords] of Object.entries(SERVICE_CATEGORIES)) {
            if (keywords.some(kw => id.includes(kw))) {
                return category;
            }
        }

        return 'OTHER';
    }

    /**
     * Start auto-refresh of service cache
     */
    startAutoRefresh() {
        this.refreshTimer = setInterval(() => {
            this.scanServices();
        }, this.config.refreshInterval);
    }

    /**
     * Stop auto-refresh
     */
    stopAutoRefresh() {
        if (this.refreshTimer) {
            clearInterval(this.refreshTimer);
            this.refreshTimer = null;
        }
    }

    /**
     * Get cached service by ID
     */
    getService(serviceId) {
        return this.services.get(serviceId);
    }

    /**
     * Get discovery stats
     */
    getStats() {
        const services = Array.from(this.services.values());
        return {
            totalServices: services.length,
            activeServices: services.filter(s => s.isActive).length,
            avgReputation: services.length > 0
                ? Math.round(services.reduce((s, srv) => s + srv.reputation, 0) / services.length)
                : 0,
            lastScan: this.lastScan,
            categories: Object.fromEntries(
                Object.keys(SERVICE_CATEGORIES).map(cat => [
                    cat,
                    services.filter(s => s.category === cat).length
                ])
            )
        };
    }
}

module.exports = {
    ServiceDiscovery,
    SERVICE_CATEGORIES,
    DISCOVERY_ABI
};
