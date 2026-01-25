/**
 * PayFlowOrchestrator Smart Contract Tests
 * Run: npx hardhat test
 */

const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("PayFlowOrchestratorV2", function () {
    let contract, owner, agent1, agent2, provider1, signer1, signer2;
    const SERVICE_ID = "ai-market-analysis";
    const SERVICE_PRICE = ethers.parseEther("0.01");

           beforeEach(async function () {
                 [owner, agent1, agent2, provider1, signer1, signer2] = await ethers.getSigners();

                          const PayFlow = await ethers.getContractFactory("PayFlowOrchestratorV2");
                 contract = await PayFlow.deploy(owner.address, [signer1.address, signer2.address]);
                 await contract.waitForDeployment();
           });

           describe("Agent Registration", function () {
                 it("should register a new agent", async function () {
                         await contract.connect(agent1).registerAgent("agent-001");
                         const info = await contract.getAgentInfo(agent1.address);
                         expect(info.isActive).to.be.true;
                         expect(info.agentId).to.equal("agent-001");
                 });

                        it("should prevent duplicate registration", async function () {
                                await contract.connect(agent1).registerAgent("agent-001");
                                await expect(
                                          contract.connect(agent1).registerAgent("agent-002")
                                        ).to.be.revertedWith("Agent already registered");
                        });

                        it("should reject empty agent ID", async function () {
                                await expect(
                                          contract.connect(agent1).registerAgent("")
                                        ).to.be.revertedWith("Invalid agent ID");
                        });
           });

           describe("Service Registration", function () {
                 it("should register a new service", async function () {
                         await contract.connect(provider1).registerService(
                                   SERVICE_ID, "AI Analysis", "https://api.example.com", SERVICE_PRICE, ethers.ZeroAddress
                                 );
                         const info = await contract.getServiceInfo(SERVICE_ID);
                         expect(info.isActive).to.be.true;
                         expect(info.pricePerCall).to.equal(SERVICE_PRICE);
                 });

                        it("should prevent duplicate service IDs", async function () {
                                await contract.connect(provider1).registerService(
                                          SERVICE_ID, "Service 1", "https://api.example.com", SERVICE_PRICE, ethers.ZeroAddress
                                        );
                                await expect(
                                          contract.connect(provider1).registerService(
                                                      SERVICE_ID, "Service 2", "https://api.example.com", SERVICE_PRICE, ethers.ZeroAddress
                                                    )
                                        ).to.be.revertedWith("Service ID exists");
                        });
           });

           describe("Payment Execution", function () {
                 beforeEach(async function () {
                         await contract.connect(agent1).registerAgent("agent-001");
                         await contract.connect(provider1).registerService(
                                   SERVICE_ID, "AI Analysis", "https://api.example.com", SERVICE_PRICE, ethers.ZeroAddress
                                 );
                 });

                        it("should execute payment successfully", async function () {
                                await expect(
                                          contract.connect(agent1).executePayment(SERVICE_ID, { value: SERVICE_PRICE })
                                        ).to.emit(contract, "PaymentExecuted");
                        });

                        it("should reject insufficient payment", async function () {
                                await expect(
                                          contract.connect(agent1).executePayment(SERVICE_ID, { value: ethers.parseEther("0.001") })
                                        ).to.be.revertedWith("Insufficient payment");
                        });

                        it("should reject unregistered agent", async function () {
                                await expect(
                                          contract.connect(agent2).executePayment(SERVICE_ID, { value: SERVICE_PRICE })
                                        ).to.be.revertedWith("Not a registered agent");
                        });

                        it("should update balances correctly", async function () {
                                await contract.connect(agent1).executePayment(SERVICE_ID, { value: SERVICE_PRICE });
                                const providerBalance = await contract.providerBalances(provider1.address);
                                expect(providerBalance).to.be.gt(0);
                        });
           });

           describe("Subscription", function () {
                 beforeEach(async function () {
                         await contract.connect(agent1).registerAgent("agent-001");
                         await contract.connect(provider1).registerService(
                                   SERVICE_ID, "AI Analysis", "https://api.example.com", SERVICE_PRICE, ethers.ZeroAddress
                                 );
                 });

                        it("should purchase subscription", async function () {
                                const duration = 7 * 24 * 60 * 60; // 7 days
                                 const calls = 100;
                                await expect(
                                          contract.connect(agent1).purchaseSubscription(SERVICE_ID, duration, calls, {
                                                      value: SERVICE_PRICE * BigInt(calls)
                                          })
                                        ).to.emit(contract, "SubscriptionPurchased");
                        });

                        it("should use subscription", async function () {
                                const duration = 7 * 24 * 60 * 60;
                                const calls = 10;
                                await contract.connect(agent1).purchaseSubscription(SERVICE_ID, duration, calls, {
                                          value: SERVICE_PRICE * BigInt(calls)
                                });

                                 await contract.connect(agent1).useSubscription(SERVICE_ID);
                                const sub = await contract.getSubscription(agent1.address, SERVICE_ID);
                                expect(sub.callsRemaining).to.equal(calls - 1);
                        });
           });

           describe("Rate Limiting", function () {
                 beforeEach(async function () {
                         await contract.connect(agent1).registerAgent("agent-001");
                         await contract.connect(provider1).registerService(
                                   SERVICE_ID, "AI Analysis", "https://api.example.com", SERVICE_PRICE, ethers.ZeroAddress
                                 );
                 });

                        it("should enforce daily limit", async function () {
                                await contract.connect(agent1).setAgentDailyLimit(SERVICE_PRICE);
                                await contract.connect(agent1).executePayment(SERVICE_ID, { value: SERVICE_PRICE });

                                 await expect(
                                           contract.connect(agent1).executePayment(SERVICE_ID, { value: SERVICE_PRICE })
                                         ).to.be.revertedWith("Daily limit exceeded");
                        });
           });

           describe("Withdrawal", function () {
                 beforeEach(async function () {
                         await contract.connect(agent1).registerAgent("agent-001");
                         await contract.connect(provider1).registerService(
                                   SERVICE_ID, "AI Analysis", "https://api.example.com", SERVICE_PRICE, ethers.ZeroAddress
                                 );
                         await contract.connect(agent1).executePayment(SERVICE_ID, { value: SERVICE_PRICE });
                 });

                        it("should allow provider to withdraw", async function () {
                                const balanceBefore = await ethers.provider.getBalance(provider1.address);
                                await contract.connect(provider1).withdrawNative();
                                const balanceAfter = await ethers.provider.getBalance(provider1.address);
                                expect(balanceAfter).to.be.gt(balanceBefore);
                        });
           });

           describe("Admin Functions", function () {
                 it("should pause and unpause", async function () {
                         await contract.pause();
                         await contract.connect(agent1).registerAgent("agent-001");
                         await contract.connect(provider1).registerService(
                                   SERVICE_ID, "Test", "https://api.example.com", SERVICE_PRICE, ethers.ZeroAddress
                                 );

                          await expect(
                                    contract.connect(agent1).executePayment(SERVICE_ID, { value: SERVICE_PRICE })
                                  ).to.be.reverted;

                          await contract.unpause();
                         await contract.connect(agent1).executePayment(SERVICE_ID, { value: SERVICE_PRICE });
                 });
           });
});
