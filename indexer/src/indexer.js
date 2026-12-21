import { createPublicClient, defineChain, http, zeroAddress } from 'viem';
import { marketAbi, nftAbi, tokenAbi, tokenBankAbi } from './abis.js';
import { clearIndexedData, getMeta, resetIndexedData, setMeta } from './db.js';

export function createChain(deployment) {
  return defineChain({
    id: Number(deployment.chainId),
    name: 'Anvil Local',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: {
      default: { http: ['http://127.0.0.1:8545'] },
    },
  });
}

export function createRpcClient(config) {
  return createPublicClient({
    chain: createChain(config.deployment),
    transport: http(config.rpcUrl, { timeout: 10_000, retryCount: 2 }),
  });
}

export function createIndexer({ db, config, logger = console }) {
  const deployment = config.deployment;
  const client = createRpcClient(config);
  const startBlock = Number(deployment.startBlock ?? 0);
  const bank = deployment.tokenBank.toLowerCase();
  const token = deployment.dgyToken.toLowerCase();
  const nft = deployment.dgyNFT.toLowerCase();
  const market = deployment.nftMarket.toLowerCase();
  const deployer = deployment.deployer.toLowerCase();
  const zero = zeroAddress.toLowerCase();
  const fingerprint = [deployment.chainId, token, bank, nft, market, startBlock].join(':');

  const blockTimestampCache = new Map();
  let pollTimer = null;
  let bootTimer = null;
  let stopped = false;

  const runtime = {
    ready: false,
    syncing: false,
    chainId: null,
    latestBlock: 0,
    lastIndexedBlock: startBlock - 1,
    lastSyncAt: null,
    lastError: null,
    blocksProcessed: 0,
  };

  const insertActivity = db.prepare(`
    INSERT OR IGNORE INTO activities
      (tx_hash, log_index, block_number, block_timestamp, contract, type, user_address,
       counterparty, amount, token_id, via_permit, deadline, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertTokenTransfer = db.prepare(`
    INSERT OR IGNORE INTO token_transfers
      (tx_hash, log_index, block_number, block_timestamp, token_address,
       from_address, to_address, amount, context, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertNftTransfer = db.prepare(`
    INSERT OR IGNORE INTO nft_transfers
      (tx_hash, log_index, block_number, block_timestamp, collection_address,
       from_address, to_address, token_id, context, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  function resetToStart() {
    resetIndexedData(db);
    setMeta(db, 'deployment', fingerprint);
    setMeta(db, 'lastIndexedBlock', startBlock - 1);
    runtime.lastIndexedBlock = startBlock - 1;
  }

  async function bootstrap() {
    const chainId = await client.getChainId();
    if (chainId !== Number(deployment.chainId)) {
      throw new Error(`RPC chainId ${chainId} does not match deployment chainId ${deployment.chainId}`);
    }
    runtime.chainId = chainId;

    const storedFingerprint = getMeta(db, 'deployment');
    if (storedFingerprint !== fingerprint) {
      resetToStart();
      return;
    }

    const storedBlock = getMeta(db, 'lastIndexedBlock');
    runtime.lastIndexedBlock = storedBlock === null ? startBlock - 1 : Number(storedBlock);
    const storedHash = getMeta(db, 'lastIndexedBlockHash');

    // Anvil restarts with deterministic addresses but a new genesis timestamp/hash.
    // If the stored block hash no longer exists on-chain, wipe the stale index and rescan.
    if (storedHash && runtime.lastIndexedBlock >= 0) {
      try {
        const block = await client.getBlock({ blockNumber: BigInt(runtime.lastIndexedBlock) });
        if (block.hash !== storedHash) {
          logger.warn('[indexer] chain history changed; resetting SQLite index');
          resetToStart();
          return;
        }
      } catch {
        logger.warn('[indexer] last indexed block not found; resetting SQLite index');
        resetToStart();
        return;
      }
    }

    setMeta(db, 'deployment', fingerprint);
  }

  async function blockTimestamp(blockNumber) {
    const key = String(blockNumber);
    if (blockTimestampCache.has(key)) return blockTimestampCache.get(key);
    try {
      const block = await client.getBlock({ blockNumber: BigInt(blockNumber) });
      const timestamp = Number(block.timestamp);
      if (blockTimestampCache.size > 2000) blockTimestampCache.clear();
      blockTimestampCache.set(key, timestamp);
      return timestamp;
    } catch {
      return Math.floor(Date.now() / 1000);
    }
  }

  function tokenContext(txHash, from, to, purchaseTxSet) {
    if (purchaseTxSet.has(txHash)) return 'nft_payment';
    const f = from.toLowerCase();
    const t = to.toLowerCase();
    if (f === zero) return 'mint';
    if (f === bank || t === bank) return 'bank';
    if (f === market || t === market) return 'market';
    if (f === deployer) return 'seed';
    return 'wallet';
  }

  function nftContext(txHash, from, to, purchaseTxSet) {
    if (from.toLowerCase() === zero) return 'mint';
    if (purchaseTxSet.has(txHash)) return 'purchase';
    if (to.toLowerCase() === market) return 'escrow';
    if (from.toLowerCase() === market) return 'cancel_return';
    return 'wallet';
  }

  async function processRange(fromBlock, toBlock) {
    const range = { fromBlock: BigInt(fromBlock), toBlock: BigInt(toBlock) };
    const [deposits, permitDeposits, withdrawals, purchases, tokenTransfers, nftTransfers] =
      await Promise.all([
        client.getContractEvents({ address: bank, abi: tokenBankAbi, eventName: 'Deposit', ...range }),
        client.getContractEvents({
          address: bank,
          abi: tokenBankAbi,
          eventName: 'PermitDeposit',
          ...range,
        }),
        client.getContractEvents({ address: bank, abi: tokenBankAbi, eventName: 'Withdraw', ...range }),
        client.getContractEvents({ address: market, abi: marketAbi, eventName: 'Purchased', ...range }),
        client.getContractEvents({ address: token, abi: tokenAbi, eventName: 'Transfer', ...range }),
        client.getContractEvents({ address: nft, abi: nftAbi, eventName: 'Transfer', ...range }),
      ]);

    const purchaseTxSet = new Set(purchases.map((log) => log.transactionHash.toLowerCase()));
    const blockNumbers = new Set();
    for (const log of [
      ...deposits,
      ...permitDeposits,
      ...withdrawals,
      ...purchases,
      ...tokenTransfers,
      ...nftTransfers,
    ]) {
      blockNumbers.add(Number(log.blockNumber));
    }

    // Warm timestamps before opening the SQLite transaction.
    await Promise.all([...blockNumbers].map((number) => blockTimestamp(number)));

    const activities = [
      ...deposits.map((log) => ({
        log,
        contract: 'token_bank',
        type: 'deposit',
        user: log.args.user,
        counterparty: deployment.tokenBank,
        amount: log.args.amount,
        tokenId: null,
        viaPermit: 0,
        deadline: null,
      })),
      ...permitDeposits.map((log) => ({
        log,
        contract: 'token_bank',
        type: 'permit_deposit',
        user: log.args.user,
        counterparty: deployment.tokenBank,
        amount: log.args.amount,
        tokenId: null,
        viaPermit: 1,
        deadline: log.args.deadline,
      })),
      ...withdrawals.map((log) => ({
        log,
        contract: 'token_bank',
        type: 'withdraw',
        user: log.args.user,
        counterparty: deployment.tokenBank,
        amount: log.args.amount,
        tokenId: null,
        viaPermit: 0,
        deadline: null,
      })),
      ...purchases.map((log) => ({
        log,
        contract: 'nft_market',
        type: 'nft_purchase',
        user: log.args.buyer,
        counterparty: log.args.seller,
        amount: log.args.price,
        tokenId: log.args.tokenId,
        viaPermit: log.args.viaPermit ? 1 : 0,
        deadline: null,
      })),
    ].sort((a, b) => {
      const blockDiff = Number(a.log.blockNumber) - Number(b.log.blockNumber);
      if (blockDiff !== 0) return blockDiff;
      return Number(a.log.logIndex) - Number(b.log.logIndex);
    });

    const now = Math.floor(Date.now() / 1000);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const item of activities) {
        const log = item.log;
        insertActivity.run(
          log.transactionHash,
          Number(log.logIndex),
          Number(log.blockNumber),
          blockTimestampCache.get(String(Number(log.blockNumber))) ?? now,
          item.contract,
          item.type,
          item.user.toLowerCase(),
          item.counterparty.toLowerCase(),
          item.amount.toString(),
          item.tokenId === null ? null : item.tokenId.toString(),
          item.viaPermit,
          item.deadline === null ? null : item.deadline.toString(),
          now,
        );
      }

      for (const log of tokenTransfers) {
        const blockNumber = Number(log.blockNumber);
        insertTokenTransfer.run(
          log.transactionHash,
          Number(log.logIndex),
          blockNumber,
          blockTimestampCache.get(String(blockNumber)) ?? now,
          token,
          log.args.from.toLowerCase(),
          log.args.to.toLowerCase(),
          log.args.value.toString(),
          tokenContext(log.transactionHash.toLowerCase(), log.args.from, log.args.to, purchaseTxSet),
          now,
        );
      }

      for (const log of nftTransfers) {
        const blockNumber = Number(log.blockNumber);
        insertNftTransfer.run(
          log.transactionHash,
          Number(log.logIndex),
          blockNumber,
          blockTimestampCache.get(String(blockNumber)) ?? now,
          nft,
          log.args.from.toLowerCase(),
          log.args.to.toLowerCase(),
          log.args.tokenId.toString(),
          nftContext(log.transactionHash.toLowerCase(), log.args.from, log.args.to, purchaseTxSet),
          now,
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  async function syncOnce() {
    if (runtime.syncing || !runtime.ready || stopped) return;
    runtime.syncing = true;
    try {
      const latest = Number(await client.getBlockNumber());
      runtime.latestBlock = latest;
      let chunks = 0;

      while (runtime.lastIndexedBlock < latest && chunks < 20) {
        const from = runtime.lastIndexedBlock + 1;
        const to = Math.min(latest, from + config.maxBlockRange - 1);
        await processRange(from, to);
        const endBlock = await client.getBlock({ blockNumber: BigInt(to) });
        setMeta(db, 'lastIndexedBlock', to);
        setMeta(db, 'lastIndexedBlockHash', endBlock.hash);
        runtime.lastIndexedBlock = to;
        runtime.blocksProcessed += to - from + 1;
        runtime.lastSyncAt = new Date().toISOString();
        runtime.lastError = null;
        chunks += 1;
      }
      if (chunks === 0) runtime.lastSyncAt = new Date().toISOString();
    } catch (error) {
      runtime.lastError = error.shortMessage || error.message || String(error);
      logger.error(`[indexer] sync failed: ${runtime.lastError}`);
    } finally {
      runtime.syncing = false;
    }
  }

  async function tryBootstrap() {
    try {
      await bootstrap();
      runtime.ready = true;
      if (bootTimer) {
        clearInterval(bootTimer);
        bootTimer = null;
      }
      await syncOnce();
      pollTimer = setInterval(() => void syncOnce(), config.pollIntervalMs);
      logger.log(
        `[indexer] ready: chainId=${runtime.chainId} startBlock=${startBlock} poll=${config.pollIntervalMs}ms`,
      );
    } catch (error) {
      runtime.lastError = error.shortMessage || error.message || String(error);
      logger.error(`[indexer] bootstrap failed: ${runtime.lastError}`);
    }
  }

  return {
    client,
    async start() {
      stopped = false;
      await tryBootstrap();
      if (!runtime.ready && !bootTimer) {
        bootTimer = setInterval(() => void tryBootstrap(), 2000);
      }
    },
    stop() {
      stopped = true;
      if (pollTimer) clearInterval(pollTimer);
      if (bootTimer) clearInterval(bootTimer);
      pollTimer = null;
      bootTimer = null;
    },
    syncOnce,
    getState() {
      return {
        ...runtime,
        lag: Math.max(0, runtime.latestBlock - runtime.lastIndexedBlock),
      };
    },
  };
}