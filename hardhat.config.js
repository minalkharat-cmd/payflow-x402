require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
    solidity: {
        version: "0.8.20",
        settings: {
            evmVersion: "paris",
            optimizer: {
                enabled: true,
                runs: 200
            }
        }
    },
    networks: {
        cronosTestnet: {
            url: "https://evm-t3.cronos.org",
            chainId: 338,
            accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
            gasPrice: 5000000000000 // 5000 gwei - Cronos testnet needs higher gas
        }
    },
    etherscan: {
        apiKey: {
            cronosTestnet: "no-api-key-needed" // Cronos uses Sourcify, no API key required
        },
        customChains: [
            {
                network: "cronosTestnet",
                chainId: 338,
                urls: {
                    apiURL: "https://explorer-api.cronos.org/testnet/api",
                    browserURL: "https://explorer.cronos.org/testnet"
                }
            }
        ]
    },
    sourcify: {
        enabled: true
    },
    paths: {
        sources: "./contracts",
        cache: "./cache",
        artifacts: "./artifacts"
    }
};
