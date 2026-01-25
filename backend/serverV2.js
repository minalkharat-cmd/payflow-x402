/**
 * PayFlow x402 Backend Server V2
 * Enhanced with Redis, ERC-20 support, webhooks, rate limiting, metrics
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { ethers } = require('ethers');
const Redis = require('ioredis');
require('dotenv').config();

const app = express();

// ============ MIDDLEWARE ============
app.use(helmet());
app.use(cors());
app.use(express.json());

// Rate limiting
const limiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 100,
      message: { error: 'Too many requests' }
});
app.use('/api/', limiter);

// ============ REDIS ============
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
redis.on('error', (err) => console.error('Redis error:', err));

// ============ CONTRACT CONFIG ============
const CONTRACT_ADDRESS = process.env.CONTRACT_ADDRESS || '0x8A0918149BD77326db99Da12703D4aEd2df507Ae';
const CRONOS_TESTNET_RPC = process.env.RPC_URL || 'https://evm-t3.cronos.org';

const CONTRACT_ABI = [
      'function getServiceInfo(string serviceId) view returns (tuple(address,string,string,string,uint256,address,bool,uint256,uint256,uint256))',
      'function getAgentInfo(address) view returns (tuple(address,string,uint256,uint256,bool,uint256,uint256,uint256))',
      'function isPaymentValid(bytes32) view returns (bool)',
      'function getSubscription(address,string) view returns (tuple(uint256,uint256,bool))',
      'event PaymentExecuted(bytes32 indexed,address indexed,string,uint256)'
  ];

const provider = new ethers.JsonRpcProvider(CRONOS_TESTNET_RPC);
const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, provider);

// ============ SUPPORTED TOKENS ============
const SUPPORTED_TOKENS = {
      'TCRO': { address: 'native', decimals: 18 },
      'USDC': { address: process.env.USDC_ADDRESS, decimals: 6 }
};

// ============ SERVICES ============
const SERVICES = {
      'ai-market-analysis': { name: 'AI Market Analysis', price: ethers.parseEther('0.01'), tokens: ['TCRO', 'USDC'] },
      'sentiment-data': { name: 'Sentiment Feed', price: ethers.parseEther('0.005'), tokens: ['TCRO'] },
      'price-prediction': { name: 'Price Prediction', price: ethers.parseEther('0.02'), tokens: ['TCRO', 'USDC'] },
      'whale-alerts': { name: 'Whale Alerts', price: ethers.parseEther('0.008'), tokens: ['TCRO'] }
};

// ============ WEBHOOKS & METRICS ============
const webhooks = new Map();
const metrics = { payments: 0, byService: {}, failed: 0 };

// ============ HELPERS ============
function generateChallenge(serviceId) {
      const s = SERVICES[serviceId];
      if (!s) return null;
      return {
                x402Version: '1.0', contractAddress: CONTRACT_ADDRESS,
                network: 'cronos-testnet', chainId: 338, serviceId,
                priceWei: s.price.toString(), tokens: s.tokens, validFor: 300
      };
}

async function verifyPayment(txHash, serviceId, agent) {
      const used = await redis.get(`used:${txHash}`);
      if (used) return { valid: false, reason: 'Already used' };

    const tx = await provider.getTransaction(txHash);
      if (!tx) return { valid: false, reason: 'Not found' };

    const receipt = await provider.getTransactionReceipt(txHash);
      if (!receipt?.status) return { valid: false, reason: 'Failed' };
      if (tx.to?.toLowerCase() !== CONTRACT_ADDRESS.toLowerCase()) 
          return { valid: false, reason: 'Wrong contract' };

    return { valid: true, from: tx.from };
}

async function checkSubscription(agent, serviceId) {
      try {
                const sub = await contract.getSubscription(agent, serviceId);
                return sub[2] && sub[0] > Math.floor(Date.now()/1000) && sub[1] > 0;
      } catch { return false; }
}

function getPremiumData(serviceId) {
      const data = {
                'ai-market-analysis': { analysis: ['BULLISH','BEARISH','NEUTRAL'][Math.floor(Math.random()*3)], confidence: (0.6+Math.random()*0.35).toFixed(2), signals: ['RSI','MACD','Volume'] },
                'sentiment-data': { sentiment: 'POSITIVE', score: 0.72, sources: { twitter: 0.68, reddit: 0.78 } },
                'price-prediction': { prediction: { '24h': '+2.5%', '7d': '+8.1%' }, model: 'LSTM-v2' },
                'whale-alerts': { alerts: [{ amount: '500 BTC', to: 'Binance' }], count: 45 }
      };
      return { ...data[serviceId], timestamp: new Date().toISOString() };
}

// ============ ROUTES ============
app.get('/', (req, res) => res.json({
      name: 'PayFlow x402 Gateway V2', version: '2.0.0', status: 'operational',
      contract: CONTRACT_ADDRESS, services: Object.keys(SERVICES)
}));

app.get('/api/services', (req, res) => res.json({
      services: Object.entries(SERVICES).map(([id, s]) => ({
                serviceId: id, name: s.name, price: ethers.formatEther(s.price) + ' TCRO', tokens: s.tokens
      }))
}));

app.get('/api/premium/:serviceId', async (req, res) => {
      const { serviceId } = req.params;
      const proof = req.headers['x-payment-proof'];
      const agent = req.headers['x-agent-address'];
      const useSub = req.headers['x-subscription'] === 'true';

            if (!SERVICES[serviceId]) return res.status(404).json({ error: 'Not found' });

            // Check subscription
            if (useSub && agent && await checkSubscription(agent, serviceId)) {
                      metrics.payments++; metrics.byService[serviceId] = (metrics.byService[serviceId]||0) + 1;
                      return res.json({ service: serviceId, type: 'subscription', data: getPremiumData(serviceId) });
            }

            // Check payment
            if (proof) {
                      const cached = await redis.get(`payment:${proof}`);
                      if (cached) {
                                    const p = JSON.parse(cached);
                                    if (p.serviceId === serviceId)
                                                      return res.json({ service: serviceId, type: 'payment', data: getPremiumData(serviceId) });
                      }
            }

            // 402 Challenge
            res.status(402).json({ error: 'Payment Required', x402Challenge: generateChallenge(serviceId) });
});

app.post('/api/verify-payment', async (req, res) => {
      const { txHash, serviceId, agentAddress } = req.body;
      if (!txHash || !serviceId) return res.status(400).json({ error: 'Missing params' });

             const v = await verifyPayment(txHash, serviceId, agentAddress);
      if (v.valid) {
                await redis.set(`payment:${txHash}`, JSON.stringify({ serviceId, agent: v.from }), 'EX', 3600);
                await redis.set(`used:${txHash}`, '1', 'EX', 604800);
                metrics.payments++; metrics.byService[serviceId] = (metrics.byService[serviceId]||0) + 1;

          // Notify webhooks
          (webhooks.get(serviceId) || []).forEach(w => {
                        fetch(w.url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                                                      body: JSON.stringify({ event: 'payment', txHash, serviceId }) }).catch(() => {});
          });

          return res.json({ success: true, accessToken: txHash, expiresIn: 3600 });
      }
      metrics.failed++;
      res.status(400).json({ success: false, error: v.reason });
});

app.post('/api/webhooks/register', (req, res) => {
      const { serviceId, url, secret } = req.body;
      if (!serviceId || !url) return res.status(400).json({ error: 'Missing params' });
      const list = webhooks.get(serviceId) || [];
      list.push({ url, secret });
      webhooks.set(serviceId, list);
      res.json({ success: true });
});

app.get('/api/metrics', (req, res) => res.json({ ...metrics, uptime: process.uptime() }));

// ============ START ============
const PORT = process.env.PORT || 3402;
app.listen(PORT, () => console.log(`PayFlow V2 running on port ${PORT}`));

module.exports = app;
