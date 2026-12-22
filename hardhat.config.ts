import fhevmPlugin from '@fhevm/hardhat-plugin-v3';
import hardhatToolboxViemPlugin from '@nomicfoundation/hardhat-toolbox-viem';
import { configVariable, defineConfig } from 'hardhat/config';

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin, fhevmPlugin],
  solidity: {
    version: '0.8.28',
    settings: { evmVersion: 'cancun', optimizer: { enabled: true, runs: 200 }, viaIR: true },
  },
  networks: {
    // `npx hardhat node` with the cleartext FHEVM stack. The chain id must stay 31337.
    localhost: { type: 'http', chainType: 'l1', chainId: 31337, url: 'http://127.0.0.1:8545' },
    bscTestnet: {
      type: 'http',
      chainType: 'l1',
      chainId: 97,
      url: process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com',
      accounts: [configVariable('DEPLOYER_PRIVATE_KEY')],
    },
  },
  chainDescriptors: {
    97: {
      name: 'BNB Smart Chain Testnet',
      blockExplorers: {
        etherscan: { name: 'BscScan', url: 'https://testnet.bscscan.com', apiUrl: 'https://api.etherscan.io/v2/api' },
      },
    },
  },
  verify: { etherscan: { apiKey: configVariable('ETHERSCAN_API_KEY') } },
});
