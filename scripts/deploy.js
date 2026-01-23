/**
 * PayFlow x402 - Contract Deployment Script
 * Deploys PayFlowOrchestrator to Cronos Testnet
 * 
 * Usage: npx hardhat run scripts/deploy.js --network cronosTestnet
 */

const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
    console.log("\n🚀 Deploying PayFlowOrchestrator to Cronos Testnet...\n");

    const [deployer] = await hre.ethers.getSigners();
    console.log("Deploying with account:", deployer.address);

    const balance = await hre.ethers.provider.getBalance(deployer.address);
    console.log("Account balance:", hre.ethers.formatEther(balance), "TCRO");

    if (balance < hre.ethers.parseEther("0.1")) {
        console.log("\n⚠️ WARNING: Low balance. Get TCRO from https://cronos.org/faucet\n");
    }

    // Deploy contract with deployer as fee collector
    const PayFlowOrchestrator = await hre.ethers.getContractFactory("PayFlowOrchestrator");
    const contract = await PayFlowOrchestrator.deploy(deployer.address);

    await contract.waitForDeployment();
    const contractAddress = await contract.getAddress();

    console.log("\n✅ PayFlowOrchestrator deployed to:", contractAddress);
    console.log("   Explorer: https://explorer.cronos.org/testnet/address/" + contractAddress);

    // Update contract address in all files
    console.log("\n📝 Updating contract address in project files...");

    const filesToUpdate = [
        { path: "backend/server.js", line: 17 },
        { path: "agent/client.js", line: 14 },
        { path: "contracts/PayFlowOrchestrator.sol", line: 16 },
        { path: "README.md", lines: [30, 73, 74] }
    ];

    const oldAddress = "0x7860BCA657075Fe717e4f3583Ac369D7FA9d0C86";

    for (const file of filesToUpdate) {
        const filePath = path.join(__dirname, "..", file.path);
        if (fs.existsSync(filePath)) {
            let content = fs.readFileSync(filePath, "utf8");
            content = content.replace(new RegExp(oldAddress, "gi"), contractAddress);
            fs.writeFileSync(filePath, content);
            console.log(`   ✓ Updated ${file.path}`);
        }
    }

    console.log("\n" + "=".repeat(60));
    console.log("🎉 DEPLOYMENT COMPLETE!");
    console.log("=".repeat(60));
    console.log("\n📋 Next Steps:");
    console.log("   1. Verify contract: Check Explorer link above");
    console.log("   2. Push to GitHub: git add . && git commit -m 'Deploy contract' && git push");
    console.log("   3. Record demo video");
    console.log("   4. Update DoraHacks with new contract address");
    console.log("\n   New Contract Address: " + contractAddress);
    console.log("");
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
