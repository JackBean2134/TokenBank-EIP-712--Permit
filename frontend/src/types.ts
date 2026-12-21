import type { Address } from 'viem';

export interface VaultData {
  walletDgy: bigint;
  bankDgy: bigint;
  allowance: bigint;
  nonce: bigint;
  ethBalance: bigint;
  totalDeposits: bigint;
}

export const EMPTY_VAULT: VaultData = {
  walletDgy: 0n,
  bankDgy: 0n,
  allowance: 0n,
  nonce: 0n,
  ethBalance: 0n,
  totalDeposits: 0n,
};

export interface NftMetadata {
  name?: string;
  description?: string;
  image?: string;
  attributes?: Array<{ trait_type?: string; value?: string | number }>;
}

export interface NftItem {
  id: bigint;
  owner: Address;
  seller: Address;
  price: bigint;
  active: boolean;
  tokenURI: string;
  metadata: NftMetadata;
  image: string;
  tier: string;
}

export interface WhitelistVoucher {
  allowed: boolean;
  buyer: Address;
  tokenId: string;
  seller: Address;
  price: string;
  deadline: string;
  nonce: string;
  signature: `0x${string}`;
  signer: Address;
  domain: { name: string; version: string; chainId: number; verifyingContract: Address };
  types: Record<string, Array<{ name: string; type: string }>>;
}

export type ActivityType = 'deposit' | 'permit_deposit' | 'withdraw' | 'nft_purchase';

export interface ActivityItem {
  id: number;
  txHash: `0x${string}`;
  logIndex: number;
  blockNumber: number;
  blockTimestamp: number;
  contract: Address;
  type: ActivityType;
  user: Address;
  counterparty: Address;
  amount: string;
  tokenId: string | null;
  viaPermit: boolean;
  deadline: string | null;
  createdAt: number;
}

export interface TokenTransferItem {
  id: number;
  txHash: `0x${string}`;
  logIndex: number;
  blockNumber: number;
  blockTimestamp: number;
  token: Address;
  from: Address;
  to: Address;
  amount: string;
  context: string;
}

export interface NftTransferItem {
  id: number;
  txHash: `0x${string}`;
  logIndex: number;
  blockNumber: number;
  blockTimestamp: number;
  collection: Address;
  from: Address;
  to: Address;
  tokenId: string;
  context: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface IndexerState {
  ready: boolean;
  syncing: boolean;
  chainId: number;
  latestBlock: number;
  lastIndexedBlock: number;
  lastSyncAt: string | null;
  lastError: string | null;
  blocksProcessed: number;
  lag: number;
}

export interface IndexerHealth {
  ok: boolean;
  time: string;
  chainId: number;
  rpcUrl: string;
  deployment: {
    dgyToken: Address;
    tokenBank: Address;
    dgyNFT: Address;
    nftMarket: Address;
    whitelistSigner: Address;
    startBlock: number;
  };
  indexer: IndexerState;
  database: {
    path: string;
    activities: number;
    tokenTransfers: number;
    nftTransfers: number;
  };
  whitelist: {
    signer: Address;
    signerMatches: boolean;
    allowlistedCount: number;
    ttlSeconds: number;
  };
}

export interface WhitelistStatus {
  buyer: Address;
  whitelisted: boolean;
  signer: Address;
  signerMatches: boolean;
  nonce: string;
}

export interface IndexerStats {
  totalActivities: number;
  depositVolume: string;
  permitDepositVolume: string;
  totalDepositVolume: string;
  withdrawVolume: string;
  nftPurchaseVolume: string;
  indexer: IndexerState;
}