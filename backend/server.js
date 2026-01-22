/**
 * PayFlow x402 Backend Server
 * Implements HTTP 402 Payment Required protocol for AI Agent payments
 * Built for Cronos x402 Paytech Hackathon
 */

const express = require('express');
const cors = require('cors');
const { ethers } = require('ethers');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

// Contract configuration
const CONTRACT_ADDRESS = '0x7860BCA657075Fe717e4f3583Ac369D7FA9d0C86';
const CRONOS_TESTNET_RPC = 'https://evm-t3.cronos.org';

// PayFlowOrchestrator ABI (minimal for verification)
const CONTRACT_ABI = [
  'function getServiceInfo(string calldata serviceId) external view returns (tuple(address providerAddress, string serviceId, string name, string endpoint, uint256 pricePerCall, address paymentToken, bool isActive, uint256 reputation, uint256 totalCalls, uint256 registeredAt))',
  'function getRegisteredServicesCount() external view returns (uint256)',
  'event PaymentExecuted(bytes32 indexed paymentId, address indexed agent, string serviceId, uint256 amount)'
];

const provider = new ethers.JsonRpcProvider(CRONOS_TESTNET_RPC);
const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, provider);

// Premium service registry (simulated)
const PREMIUM_SERVICES = {
  'ai-market-analysis': {
    serviceId: 'ai-market-analysis',
    name: 'AI Market Analysis API',
    priceInWei: ethers.parseEther('0.01'), // 0.01 TCRO
    description: 'Real-time AI-powered cryptocurrency market analysis'
  },
  'sentiment-data': {
    serviceId: 'sentiment-data',
    name: 'Sentiment Analysis Feed',
    priceInWei: ethers.parseEther('0.005'), // 0.005 TCRO
    description: 'Social sentiment data for trading decisions'
  }
};

// Store verified payments (in production, use database)
const verifiedPayments = new Map();

/**
 * Generate x402 payment challenge
 */
function generateX402Challenge(serviceId) {
  const service = PREMIUM_SERVICES[serviceId];
  if (!service) return null;

  return {
    x402Version: '1.0',
    contractAddress: CONTRACT_ADDRESS,
    network: 'cronos-testnet',
    chainId: 338,
    serviceId: service.serviceId,
    priceWei: service.priceInWei.toString(),
    priceFormatted: ethers.formatEther(service.priceInWei) + ' TCRO',
    paymentMethod: 'native',
    validFor: 300, // 5 minutes
    timestamp: Date.now()
  };
}

/**
 * Verify on-chain payment
 */
async function verifyPayment(txHash, serviceId, agentAddress) {
  try {
    const tx = await provider.getTransaction(txHash);
    if (!tx) return { valid: false, reason: 'Transaction not found' };

    const receipt = await provider.getTransactionReceipt(txHash);
    if (!receipt || receipt.status !== 1) {
      return { valid: false, reason: 'Transaction failed' };
    }

    // Check if transaction was to our contract
    if (tx.to?.toLowerCase() !== CONTRACT_ADDRESS.toLowerCase()) {
      return { valid: false, reason: 'Wrong contract address' };
    }

    return { valid: true, receipt };
  } catch (error) {
    return { valid: false, reason: error.message };
  }
}

// ============ ROUTES ============

/**
 * Home / Health check
 */
app.get('/', (req, res) => {
  res.json({
    name: 'PayFlow x402 Gateway',
    version: '1.0.0',
    status: 'operational',
    contractAddress: CONTRACT_ADDRESS,
    network: 'Cronos Testnet',
    availableServices: Object.keys(PREMIUM_SERVICES)
  });
});

/**
 * List available premium services
 */
app.get('/api/services', (req, res) => {
  const services = Object.values(PREMIUM_SERVICES).map(s => ({
    serviceId: s.serviceId,
    name: s.name,
    description: s.description,
    priceWei: s.priceInWei.toString(),
    priceFormatted: ethers.formatEther(s.priceInWei) + ' TCRO'
  }));
  res.json({ services });
});

/**
 * Premium endpoint - Returns 402 if not paid
 * This is the core x402 flow!
 */
app.get('/api/premium/:serviceId', async (req, res) => {
  const { serviceId } = req.params;
  const paymentProof = req.headers['x-payment-proof'];
  const agentAddress = req.headers['x-agent-address'];

  // Check if service exists
  if (!PREMIUM_SERVICES[serviceId]) {
    return res.status(404).json({ error: 'Service not found' });
  }

  // Check if payment has been verified
  if (paymentProof && verifiedPayments.has(paymentProof)) {
    // Payment verified! Return premium data
    return res.json({
      service: serviceId,
      data: generatePremiumData(serviceId),
      paymentId: paymentProof,
      timestamp: new Date().toISOString()
    });
  }

  // No valid payment - return 402 with x402 challenge
  const challenge = generateX402Challenge(serviceId);

  res.status(402).json({
    error: 'Payment Required',
    message: 'This endpoint requires payment via the x402 protocol',
    x402Challenge: challenge,
    instructions: {
      step1: 'Register as an agent on the contract using registerAgent()',
      step2: `Ensure service "${serviceId}" is registered via registerService()`,
      step3: 'Call executePayment() with the service ID and required payment',
      step4: 'Include the transaction hash in x-payment-proof header',
      step5: 'Include your wallet address in x-agent-address header'
    }
  });
});

/**
 * Verify payment and grant access
 */
app.post('/api/verify-payment', async (req, res) => {
  const { txHash, serviceId, agentAddress } = req.body;

  if (!txHash || !serviceId) {
    return res.status(400).json({ error: 'Missing txHash or serviceId' });
  }

  const verification = await verifyPayment(txHash, serviceId, agentAddress);

  if (verification.valid) {
    // Store verified payment
    verifiedPayments.set(txHash, {
      serviceId,
      agentAddress,
      verifiedAt: Date.now()
    });

    return res.json({
      success: true,
      message: 'Payment verified! You can now access the premium endpoint.',
      accessToken: txHash, // Use tx hash as access token
      expiresIn: 3600 // 1 hour access
    });
  }

  res.status(400).json({
    success: false,
    error: verification.reason
  });
});

/**
 * Generate mock premium data based on service
 */
function generatePremiumData(serviceId) {
  const timestamp = new Date().toISOString();

  switch (serviceId) {
    case 'ai-market-analysis':
      return {
        analysis: 'BULLISH',
        confidence: 0.85,
        signals: ['RSI oversold', 'MACD crossover', 'Volume spike'],
        recommendation: 'BUY',
        priceTarget: '$52,000',
        generatedAt: timestamp
      };
    case 'sentiment-data':
      return {
        overallSentiment: 'POSITIVE',
        score: 0.72,
        sources: { twitter: 0.68, reddit: 0.78, news: 0.71 },
        trendingTopics: ['ETF approval', 'Institutional buying'],
        generatedAt: timestamp
      };
    default:
      return { message: 'Premium data', generatedAt: timestamp };
  }
}

// Start server
const PORT = process.env.PORT || 3402;
app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║          PayFlow x402 Gateway - Cronos Testnet            ║
╠═══════════════════════════════════════════════════════════╣
║  Server running on:     http://localhost:${PORT}              ║
║  Contract Address:      ${CONTRACT_ADDRESS}  ║
║  Network:               Cronos Testnet (Chain ID: 338)    ║
╚═══════════════════════════════════════════════════════════╝
  `);
  console.log('Available endpoints:');
  console.log('  GET  /                        - Health check');
  console.log('  GET  /api/services            - List premium services');
  console.log('  GET  /api/premium/:serviceId  - Premium data (402 if unpaid)');
  console.log('  POST /api/verify-payment      - Verify payment & get access\n');
});

module.exports = app;
