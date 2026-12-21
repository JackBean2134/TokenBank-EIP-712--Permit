import { createConfig, http } from 'wagmi';
import { injected } from 'wagmi/connectors';
import { defineChain } from 'viem';
import { CHAIN_ID, RPC_URL } from './contracts';

export const anvilLocal = defineChain({
  id: CHAIN_ID,
  name: 'Anvil Local',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: {
    default: { http: [RPC_URL] },
  },
  testnet: true,
});

export const wagmiConfig = createConfig({
  chains: [anvilLocal],
  connectors: [
    injected({
      shimDisconnect: true,
      target: 'metaMask',
    }),
    injected({
      shimDisconnect: true,
    }),
  ],
  transports: {
    [anvilLocal.id]: http(RPC_URL),
  },
});

declare module 'wagmi' {
  interface Register {
    config: typeof wagmiConfig;
  }
}