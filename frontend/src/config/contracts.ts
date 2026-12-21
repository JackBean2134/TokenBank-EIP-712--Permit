import type { Address } from 'viem';

function envAddress(value: string | undefined, fallback: `0x${string}`): Address {
  return (value || fallback) as Address;
}

export const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 31337);
export const RPC_URL = import.meta.env.VITE_RPC_URL || 'http://127.0.0.1:8545';
export const API_URL = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');

export const CONTRACTS = {
  dgyToken: envAddress(import.meta.env.VITE_DGY_TOKEN, '0x5FbDB2315678afecb367f032d93F642f64180aa3'),
  tokenBank: envAddress(import.meta.env.VITE_TOKEN_BANK, '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512'),
  dgyNFT: envAddress(import.meta.env.VITE_DGY_NFT, '0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0'),
  nftMarket: envAddress(import.meta.env.VITE_NFT_MARKET, '0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9'),
} as const;

/** EIP-2612 Permit 与白名单凭证的默认有效期（秒）。 */
export const DEADLINE_SECONDS = 30 * 60;

export const EXPLORER_TX_URL = ''; // 本地 Anvil 无区块浏览器