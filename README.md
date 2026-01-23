# PayFlow x402 - AI Agent Payment Protocol

> **Cronos x402 Paytech Hackathon Submission**

PayFlow is a decentralized payment orchestration protocol that enables AI agents to autonomously pay for premium services using the **x402 (HTTP 402 Payment Required)** standard on Cronos.

## 🎯 What It Does

PayFlow solves a critical problem in AI agent economics: **How can AI agents pay for services without human intervention?**

When an AI agent needs premium data (market analysis, sentiment feeds, API access), it:
1. Requests the protected resource
2. Receives an HTTP **402 Payment Required** with an x402 challenge
3. Autonomously decides whether to pay based on its budget/rules
4. Executes on-chain payment via the PayFlowOrchestrator contract
5. Receives access to the premium data

## 🏗️ Architecture

```
┌─────────────────┐     HTTP 402      ┌─────────────────┐
│    AI Agent     │◄──────────────────│   x402 Backend  │
│  (client.js)    │                   │   (server.js)   │
└────────┬────────┘                   └────────┬────────┘
         │                                     │
         │  executePayment()                   │  verifyPayment()
         ▼                                     ▼
┌──────────────────────────────────────────────────────────┐
│              PayFlowOrchestrator Contract                │
│           (Cronos Testnet: 0x7860BCA...)                 │
└──────────────────────────────────────────────────────────┘
```

## 📦 Components

| Component | Description |
|-----------|-------------|
| **PayFlowOrchestrator.sol** | On-chain payment router for AI agents |
| **backend/server.js** | x402 Gateway - returns 402 for unpaid requests |
| **agent/client.js** | Autonomous AI agent that handles payments |

## 🚀 Quick Start

### 1. Start the Backend
```bash
cd backend
npm install
npm start
# Server runs on http://localhost:3402
```

### 2. Run the Agent (Demo Mode)
```bash
cd agent
npm install
npm start
# Shows x402 flow without wallet
```

### 3. Run with Real Wallet
```bash
# Create agent/.env
echo "PRIVATE_KEY=your_cronos_testnet_private_key" > agent/.env
npm start
```

## 📋 Contract Details

| Field | Value |
|-------|-------|
| **Network** | Cronos Testnet |
| **Chain ID** | 338 |
| **Contract** | `0x8A0918149BD77326db99Da12703D4aEd2df507Ae` |
| **Explorer** | [View on Cronos Explorer](https://explorer.cronos.org/testnet/address/0x8A0918149BD77326db99Da12703D4aEd2df507Ae) |

## 🔄 x402 Flow Demonstration

```javascript
// 1. Agent requests premium data
GET /api/premium/ai-market-analysis

// 2. Server returns 402 with challenge
HTTP 402 Payment Required
{
  "x402Challenge": {
    "contractAddress": "0x7860BCA...",
    "serviceId": "ai-market-analysis",
    "priceWei": "10000000000000000",
    "priceFormatted": "0.01 TCRO"
  }
}

// 3. Agent pays on-chain
contract.executePayment("ai-market-analysis", { value: "0.01" })

// 4. Agent retries with payment proof
GET /api/premium/ai-market-analysis
Headers: x-payment-proof: 0x...txhash

// 5. Server verifies & returns premium data
HTTP 200 OK
{
  "analysis": "BULLISH",
  "confidence": 0.85,
  "recommendation": "BUY"
}
```

## 🏆 Hackathon Tracks

This project targets:
- **Main Track**: x402 Applications - Broad use cases
- **Best x402 AI Agentic Finance**: Autonomous agent payments

## 📄 License

MIT

---

Built for the **Cronos x402 Paytech Hackathon** 🚀
