/**
 * PayFlow x402 AI Agent Client
 * Autonomous agent that handles 402 Payment Required responses
 * Built for Cronos x402 Paytech Hackathon
 */

const { ethers } = require('ethers');
const axios = require('axios');
require('dotenv').config();

// Decision Brain - Intelligent Economic Decision Layer
const { DecisionBrain } = require('./decision-brain');

// Autonomy Module - Full Autonomous Capabilities
const { AutonomousAgent, executePipeline } = require('./autonomy');

// Configuration
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3402';
const CRONOS_TESTNET_RPC = 'https://evm-t3.cronos.org';
const CONTRACT_ADDRESS = '0x8A0918149BD77326db99Da12703D4aEd2df507Ae';

// PayFlowOrchestrator ABI 
const CONTRACT_ABI = [
    'function registerAgent(string calldata agentId) external',
    'function registerService(string calldata serviceId, string calldata name, string calldata endpoint, uint256 pricePerCall, address paymentToken) external',
    'function executePayment(string calldata serviceId) external payable',
    'function getAgentInfo(address agentAddress) external view returns (tuple(address agentAddress, string agentId, uint256 reputation, uint256 totalTransactions, bool isActive, uint256 registeredAt))',
    'function getServiceInfo(string calldata serviceId) external view returns (tuple(address providerAddress, string serviceId, string name, string endpoint, uint256 pricePerCall, address paymentToken, bool isActive, uint256 reputation, uint256 totalCalls, uint256 registeredAt))',
    'function agents(address) external view returns (address agentAddress, string agentId, uint256 reputation, uint256 totalTransactions, bool isActive, uint256 registeredAt)'
];

class PayFlowAgent {
    constructor(privateKey, options = {}) {
        this.provider = new ethers.JsonRpcProvider(CRONOS_TESTNET_RPC);
        this.wallet = new ethers.Wallet(privateKey, this.provider);
        this.contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, this.wallet);
        this.agentId = `agent-${this.wallet.address.slice(0, 8)}`;

        // Initialize Decision Brain - Intelligent Economic Decision Layer
        this.decisionBrain = new DecisionBrain({
            strategy: options.strategy || 'balanced',
            dailyLimit: options.dailyBudget || ethers.parseEther('0.1'),
            learningEnabled: options.learningEnabled !== false
        });
        console.log(`   Strategy: ${options.strategy || 'balanced'}`);
        console.log(`   Decision Brain: Active 🧠`);
    }

    async initialize() {
        console.log('\n🤖 PayFlow AI Agent Initializing...');
        console.log(`   Address: ${this.wallet.address}`);

        const balance = await this.provider.getBalance(this.wallet.address);
        console.log(`   Balance: ${ethers.formatEther(balance)} TCRO\n`);

        // Check if already registered
        const agentInfo = await this.contract.agents(this.wallet.address);
        if (agentInfo.isActive) {
            console.log('✅ Agent already registered on chain');
            return true;
        }

        // Register as agent
        console.log('📝 Registering as agent on PayFlow contract...');
        try {
            const tx = await this.contract.registerAgent(this.agentId);
            console.log(`   Transaction: ${tx.hash}`);
            await tx.wait();
            console.log('✅ Agent registered successfully!\n');
            return true;
        } catch (error) {
            if (error.message.includes('Agent already registered')) {
                console.log('✅ Agent already registered\n');
                return true;
            }
            console.error('❌ Registration failed:', error.message);
            return false;
        }
    }

    /**
     * Request premium data - handles 402 automatically
     */
    async requestPremiumData(serviceId) {
        console.log(`\n🔍 Requesting premium data: ${serviceId}`);
        console.log('─'.repeat(50));

        try {
            // First attempt - expect 402
            const response = await axios.get(`${BACKEND_URL}/api/premium/${serviceId}`, {
                validateStatus: (status) => status < 500 // Don't throw on 402
            });

            if (response.status === 200) {
                console.log('✅ Access granted! Premium data received:');
                console.log(JSON.stringify(response.data, null, 2));
                return response.data;
            }

            if (response.status === 402) {
                console.log('💰 HTTP 402: Payment Required');
                console.log('   Received x402 challenge from server');

                const challenge = response.data.x402Challenge;
                console.log(`   Service: ${challenge.serviceId}`);
                console.log(`   Price: ${challenge.priceFormatted}`);
                console.log(`   Contract: ${challenge.contractAddress}`);

                // Autonomous payment decision
                const shouldPay = await this.decidePayment(challenge);

                if (shouldPay) {
                    return await this.executePaymentFlow(challenge);
                } else {
                    console.log('🚫 Agent decided not to pay');
                    return null;
                }
            }

            console.log(`⚠️ Unexpected status: ${response.status}`);
            return null;

        } catch (error) {
            console.error('❌ Request failed:', error.message);
            return null;
        }
    }

    /**
     * AI decision logic for payment - powered by Decision Brain
     */
    async decidePayment(challenge) {
        // Use Decision Brain for intelligent evaluation
        const decision = await this.decisionBrain.evaluate(challenge, this.contract);

        console.log(`\n${decision.shouldPay ? '✅' : '🚫'} Decision: ${decision.shouldPay ? 'PAY' : 'DECLINE'}`);
        console.log(`   Confidence: ${(decision.confidence * 100).toFixed(1)}%`);
        console.log(`   Reasoning: ${decision.reasoning}`);

        return decision.shouldPay;
    }

    /**
     * Set market volatility for decision making (0-1)
     */
    setMarketVolatility(volatility) {
        this.decisionBrain.setMarketVolatility(volatility);
    }

    /**
     * Get decision statistics
     */
    getDecisionStats() {
        return this.decisionBrain.getStats();
    }

    /**
     * Execute on-chain payment and verify
     */
    async executePaymentFlow(challenge) {
        console.log('\n⚡ Executing on-chain payment...');

        try {
            // First, ensure service is registered (for demo purposes)
            await this.ensureServiceRegistered(challenge.serviceId);

            // Execute payment on contract
            const tx = await this.contract.executePayment(challenge.serviceId, {
                value: challenge.priceWei
            });

            console.log(`   Transaction sent: ${tx.hash}`);
            console.log('   Waiting for confirmation...');

            const receipt = await tx.wait();
            console.log(`✅ Payment confirmed in block ${receipt.blockNumber}`);

            // Verify payment with backend
            console.log('\n🔐 Verifying payment with backend...');
            const verifyResponse = await axios.post(`${BACKEND_URL}/api/verify-payment`, {
                txHash: tx.hash,
                serviceId: challenge.serviceId,
                agentAddress: this.wallet.address
            });

            if (verifyResponse.data.success) {
                console.log('✅ Payment verified by backend');

                // Now request data with payment proof
                console.log('\n📥 Fetching premium data with payment proof...');
                const dataResponse = await axios.get(
                    `${BACKEND_URL}/api/premium/${challenge.serviceId}`,
                    {
                        headers: {
                            'x-payment-proof': tx.hash,
                            'x-agent-address': this.wallet.address
                        }
                    }
                );

                console.log('✅ Premium data received:');
                console.log(JSON.stringify(dataResponse.data, null, 2));
                return dataResponse.data;
            }

        } catch (error) {
            console.error('❌ Payment flow failed:', error.message);
            return null;
        }
    }

    /**
     * Ensure the demo service is registered
     */
    async ensureServiceRegistered(serviceId) {
        try {
            const serviceInfo = await this.contract.getServiceInfo(serviceId);
            if (serviceInfo.isActive) {
                console.log(`   Service "${serviceId}" already exists`);
                return;
            }
        } catch {
            // Service doesn't exist, register it
        }

        console.log(`   Registering service "${serviceId}" on chain...`);
        const price = serviceId === 'ai-market-analysis'
            ? ethers.parseEther('0.01')
            : ethers.parseEther('0.005');

        try {
            const tx = await this.contract.registerService(
                serviceId,
                serviceId === 'ai-market-analysis' ? 'AI Market Analysis' : 'Sentiment Data',
                `${BACKEND_URL}/api/premium/${serviceId}`,
                price,
                ethers.ZeroAddress // Native TCRO payment
            );
            await tx.wait();
            console.log(`   ✅ Service registered`);
        } catch (error) {
            if (!error.message.includes('Service ID exists')) {
                throw error;
            }
        }
    }
}

// Demo execution
async function main() {
    console.log(`
╔═══════════════════════════════════════════════════════════╗
║        PayFlow x402 AI Agent - Demo Client                ║
║        Cronos x402 Paytech Hackathon Submission           ║
║                                                           ║
║  🧠 Now with Decision Brain - Intelligent Payments!       ║
╚═══════════════════════════════════════════════════════════╝
  `);

    // Check for private key
    const PRIVATE_KEY = process.env.PRIVATE_KEY;

    if (!PRIVATE_KEY) {
        console.log('⚠️  No private key provided.');
        console.log('   Create a .env file with: PRIVATE_KEY=your_private_key_here');
        console.log('\n   For demo, using a test flow without actual transactions...\n');

        // Demo without wallet
        await demoWithoutWallet();
        return;
    }

    // Configure agent with Decision Brain options
    const agentOptions = {
        strategy: process.env.STRATEGY || 'balanced',
        dailyBudget: ethers.parseEther(process.env.DAILY_BUDGET || '0.1'),
        learningEnabled: true
    };

    const agent = new PayFlowAgent(PRIVATE_KEY, agentOptions);

    // Simulate market volatility (higher = data more valuable)
    const marketVolatility = parseFloat(process.env.MARKET_VOLATILITY || '0.5');
    agent.setMarketVolatility(marketVolatility);
    console.log(`   Market Volatility: ${marketVolatility * 100}%\n`);

    // Initialize agent
    const initialized = await agent.initialize();
    if (!initialized) {
        console.log('Failed to initialize agent');
        return;
    }

    // Request premium data - triggers x402 flow with Decision Brain
    console.log('\n' + '═'.repeat(60));
    console.log('DEMO: Requesting AI Market Analysis (0.01 TCRO)');
    console.log('════ Decision Brain will evaluate before paying ════');
    console.log('═'.repeat(60));

    await agent.requestPremiumData('ai-market-analysis');

    // Show decision stats
    console.log('\n📊 Decision Brain Statistics:');
    console.log(agent.getDecisionStats());
}

async function demoWithoutWallet() {
    console.log('📡 Demonstrating x402 Protocol Flow (Read-Only Mode)');
    console.log('─'.repeat(50));

    try {
        // Show available services
        console.log('\n1️⃣ Fetching available services...');
        const services = await axios.get(`${BACKEND_URL}/api/services`);
        console.log('   Available:', services.data.services.map(s => s.serviceId).join(', '));

        // Try to access premium endpoint
        console.log('\n2️⃣ Attempting to access premium endpoint...');
        const response = await axios.get(`${BACKEND_URL}/api/premium/ai-market-analysis`, {
            validateStatus: () => true
        });

        console.log(`   Status: ${response.status} (${response.status === 402 ? 'Payment Required' : 'OK'})`);

        if (response.status === 402) {
            console.log('\n3️⃣ x402 Challenge received:');
            console.log(JSON.stringify(response.data.x402Challenge, null, 2));

            console.log('\n📋 To complete the flow with a real wallet:');
            console.log('   1. Add PRIVATE_KEY to agent/.env');
            console.log('   2. Ensure wallet has TCRO');
            console.log('   3. Run: npm start');
        }

    } catch (error) {
        console.log('⚠️ Backend not running. Start it with:');
        console.log('   cd ../backend && npm install && npm start');
    }
}

/**
 * Autonomous Demo - Full autonomous goal execution
 */
async function demoAutonomous() {
    console.log(`
╔═══════════════════════════════════════════════════════════╗
║        PayFlow x402 - AUTONOMOUS MODE                     ║
║                                                           ║
║  🤖 Full autonomous goal-based execution                  ║
║  🔗 Multi-service pipeline                                ║
║  🛡️ Self-healing error recovery                          ║
║  📡 Dynamic service discovery                             ║
╚═══════════════════════════════════════════════════════════╝
    `);

    const PRIVATE_KEY = process.env.PRIVATE_KEY;

    if (!PRIVATE_KEY) {
        console.log('⚠️  Autonomous mode requires a wallet.');
        console.log('   Add PRIVATE_KEY to agent/.env');
        return;
    }

    // Create base agent
    const agentOptions = {
        strategy: process.env.STRATEGY || 'balanced',
        dailyBudget: ethers.parseEther(process.env.DAILY_BUDGET || '0.1'),
        learningEnabled: true
    };

    const baseAgent = new PayFlowAgent(PRIVATE_KEY, agentOptions);
    await baseAgent.initialize();

    // Wrap with autonomous capabilities
    const autonomousAgent = new AutonomousAgent(baseAgent, {
        maxBudget: ethers.parseEther('0.05'),
        autoDiscover: true
    });

    // Enable autonomy
    await autonomousAgent.enableAutonomy();

    // Print dashboard
    autonomousAgent.printDashboard();

    // Execute a goal
    console.log('\n🎯 Executing autonomous goal...');
    const result = await autonomousAgent.executeGoal({
        objective: 'Analyze market conditions and sentiment for trading decision',
        budget: ethers.parseEther('0.03'),
        constraints: ['ROI > 1.5', 'confidence > 0.6']
    });

    console.log('\n📈 Final Result:', result);

    // Show analytics
    console.log('\n📊 Session Analytics:');
    console.log(autonomousAgent.getAnalytics());
}

// Check for autonomous mode flag
if (process.argv.includes('--autonomous') || process.argv.includes('-a')) {
    demoAutonomous().catch(console.error);
} else {
    main().catch(console.error);
}
