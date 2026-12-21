import cors from 'cors';
import express from 'express';
import { privateKeyToAccount } from 'viem/accounts';
import { marketAbi } from './abis.js';
import { mapActivity, mapNftTransfer, mapTokenTransfer } from './db.js';
import { createRpcClient } from './indexer.js';

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const ACTIVITY_TYPES = new Set(['deposit', 'permit_deposit', 'withdraw', 'nft_purchase']);
const WHITELIST_TYPES = {
  WhitelistPermit: [
    { name: 'buyer', type: 'address' },
    { name: 'tokenId', type: 'uint256' },
    { name: 'price', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
  ],
};
const TIERS = ['Emerald', 'Aurora', 'Verdant'];

function clampInt(raw, fallback, min, max) {
  const value = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function csv(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function placeholders(items) {
  return items.map(() => '?').join(', ');
}

function buildStats(db) {
  const rows = db.prepare('SELECT type, amount FROM activities').all();
  let deposit = 0n;
  let permitDeposit = 0n;
  let withdraw = 0n;
  let nftPurchase = 0n;

  for (const row of rows) {
    const amount = BigInt(row.amount);
    if (row.type === 'deposit') deposit += amount;
    else if (row.type === 'permit_deposit') permitDeposit += amount;
    else if (row.type === 'withdraw') withdraw += amount;
    else if (row.type === 'nft_purchase') nftPurchase += amount;
  }

  return {
    totalActivities: rows.length,
    depositVolume: deposit.toString(),
    permitDepositVolume: permitDeposit.toString(),
    totalDepositVolume: (deposit + permitDeposit).toString(),
    withdrawVolume: withdraw.toString(),
    nftPurchaseVolume: nftPurchase.toString(),
  };
}

export function createApp({ db, indexer, config, logger = console }) {
  const app = express();
  const client = createRpcClient(config);
  const signerAccount = privateKeyToAccount(config.signerPrivateKey);
  const signerMatches =
    signerAccount.address.toLowerCase() === config.deployment.whitelistSigner.toLowerCase();

  if (!signerMatches) {
    logger.warn(
      `[signer] configured signer ${signerAccount.address} does not match market whitelistSigner ${config.deployment.whitelistSigner}; /api/whitelist/sign will be disabled`,
    );
  }

  app.use(cors({ origin: config.corsOrigin === '*' ? true : csv(config.corsOrigin) }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/', (_req, res) => {
    res.json({
      name: 'DGY Vault Indexer API',
      version: '1.0.0',
      endpoints: [
        'GET /api/health',
        'GET /api/stats',
        'GET /api/activity?limit=30&offset=0&type=deposit,permit_deposit,withdraw,nft_purchase&user=0x...',
        'GET /api/token-transfers?limit=30&offset=0&context=bank,nft_payment&address=0x...',
        'GET /api/nft-transfers?limit=30&offset=0&context=mint,escrow,purchase,cancel_return&address=0x...',
        'GET /api/whitelist/status?buyer=0x...',
        'POST /api/whitelist/sign  { "buyer": "0x...", "tokenId": 1 }',
        'GET /api/nft/metadata/:id',
      ],
    });
  });

  app.get('/api/health', (_req, res) => {
    const activityCount = Number(
      db.prepare('SELECT COUNT(*) AS count FROM activities').get().count,
    );
    const tokenTransferCount = Number(
      db.prepare('SELECT COUNT(*) AS count FROM token_transfers').get().count,
    );
    const nftTransferCount = Number(
      db.prepare('SELECT COUNT(*) AS count FROM nft_transfers').get().count,
    );

    res.json({
      ok: true,
      time: new Date().toISOString(),
      chainId: Number(config.deployment.chainId),
      rpcUrl: config.rpcUrl,
      deployment: {
        dgyToken: config.deployment.dgyToken,
        tokenBank: config.deployment.tokenBank,
        dgyNFT: config.deployment.dgyNFT,
        nftMarket: config.deployment.nftMarket,
        whitelistSigner: config.deployment.whitelistSigner,
        startBlock: Number(config.deployment.startBlock ?? 0),
      },
      indexer: indexer.getState(),
      database: {
        path: config.dbPath,
        activities: activityCount,
        tokenTransfers: tokenTransferCount,
        nftTransfers: nftTransferCount,
      },
      whitelist: {
        signer: signerAccount.address,
        signerMatches,
        allowlistedCount: config.whitelistedBuyers.size,
        ttlSeconds: config.whitelistTtlSeconds,
      },
    });
  });

  app.get('/api/stats', (_req, res) => {
    res.json({
      ...buildStats(db),
      indexer: indexer.getState(),
    });
  });

  app.get('/api/activity', (req, res) => {
    const limit = clampInt(req.query.limit, 30, 1, 100);
    const offset = clampInt(req.query.offset, 0, 0, 100_000);
    const types = csv(req.query.type).filter((type) => ACTIVITY_TYPES.has(type));
    const user = String(req.query.user || '').toLowerCase();

    const where = [];
    const params = [];
    if (types.length > 0) {
      where.push(`type IN (${placeholders(types)})`);
      params.push(...types);
    }
    if (ADDRESS_RE.test(user)) {
      where.push('(user_address = ? OR counterparty = ?)');
      params.push(user, user);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT * FROM activities ${whereSql}
         ORDER BY block_number DESC, log_index DESC, id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset);
    const total = Number(
      db.prepare(`SELECT COUNT(*) AS count FROM activities ${whereSql}`).get(...params).count,
    );

    res.json({ items: rows.map(mapActivity), total, limit, offset });
  });

  app.get('/api/token-transfers', (req, res) => {
    const limit = clampInt(req.query.limit, 30, 1, 100);
    const offset = clampInt(req.query.offset, 0, 0, 100_000);
    const contexts = csv(req.query.context);
    const address = String(req.query.address || '').toLowerCase();

    const where = [];
    const params = [];
    if (contexts.length > 0) {
      where.push(`context IN (${placeholders(contexts)})`);
      params.push(...contexts);
    }
    if (ADDRESS_RE.test(address)) {
      where.push('(from_address = ? OR to_address = ?)');
      params.push(address, address);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT * FROM token_transfers ${whereSql}
         ORDER BY block_number DESC, log_index DESC, id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset);
    const total = Number(
      db.prepare(`SELECT COUNT(*) AS count FROM token_transfers ${whereSql}`).get(...params).count,
    );

    res.json({ items: rows.map(mapTokenTransfer), total, limit, offset });
  });

  app.get('/api/nft-transfers', (req, res) => {
    const limit = clampInt(req.query.limit, 30, 1, 100);
    const offset = clampInt(req.query.offset, 0, 0, 100_000);
    const contexts = csv(req.query.context);
    const address = String(req.query.address || '').toLowerCase();

    const where = [];
    const params = [];
    if (contexts.length > 0) {
      where.push(`context IN (${placeholders(contexts)})`);
      params.push(...contexts);
    }
    if (ADDRESS_RE.test(address)) {
      where.push('(from_address = ? OR to_address = ?)');
      params.push(address, address);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT * FROM nft_transfers ${whereSql}
         ORDER BY block_number DESC, log_index DESC, id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset);
    const total = Number(
      db.prepare(`SELECT COUNT(*) AS count FROM nft_transfers ${whereSql}`).get(...params).count,
    );

    res.json({ items: rows.map(mapNftTransfer), total, limit, offset });
  });

  app.get('/api/whitelist/status', async (req, res, next) => {
    try {
      const buyer = String(req.query.buyer || '');
      if (!ADDRESS_RE.test(buyer)) {
        return res.status(400).json({ error: 'INVALID_ADDRESS', message: 'buyer 必须是合法 EVM 地址' });
      }
      const nonce = await client.readContract({
        address: config.deployment.nftMarket,
        abi: marketAbi,
        functionName: 'whitelistNonces',
        args: [buyer],
      });
      res.json({
        buyer,
        whitelisted: config.whitelistedBuyers.has(buyer.toLowerCase()),
        signer: signerAccount.address,
        signerMatches,
        nonce: nonce.toString(),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/whitelist/sign', async (req, res, next) => {
    try {
      if (!signerMatches) {
        return res.status(503).json({
          error: 'SIGNER_MISMATCH',
          message: '后端签名私钥与 NFTMarket.whitelistSigner 不一致，请检查 indexer/.env',
        });
      }

      const buyer = String(req.body?.buyer || '');
      const tokenIdRaw = String(req.body?.tokenId ?? '');
      if (!ADDRESS_RE.test(buyer)) {
        return res.status(400).json({ error: 'INVALID_ADDRESS', message: 'buyer 必须是合法 EVM 地址' });
      }
      if (!/^\d+$/.test(tokenIdRaw) || BigInt(tokenIdRaw) <= 0n) {
        return res.status(400).json({ error: 'INVALID_TOKEN_ID', message: 'tokenId 必须是正整数' });
      }
      if (!config.whitelistedBuyers.has(buyer.toLowerCase())) {
        return res.status(403).json({
          error: 'BUYER_NOT_WHITELISTED',
          message: '该地址不在项目方白名单中，无法获得 permitBuy 签名',
        });
      }

      const tokenId = BigInt(tokenIdRaw);
      const [listing, nonce, block] = await Promise.all([
        client.readContract({
          address: config.deployment.nftMarket,
          abi: marketAbi,
          functionName: 'listings',
          args: [tokenId],
        }),
        client.readContract({
          address: config.deployment.nftMarket,
          abi: marketAbi,
          functionName: 'whitelistNonces',
          args: [buyer],
        }),
        client.getBlock({ blockTag: 'latest' }),
      ]);

      const [seller, price, active] = listing;
      if (!active) {
        return res.status(409).json({
          error: 'LISTING_NOT_ACTIVE',
          message: `NFT #${tokenId} 当前未上架或已被购买`,
        });
      }

      const deadline = BigInt(block.timestamp) + BigInt(config.whitelistTtlSeconds);
      const domain = {
        name: 'DgyNFTMarket',
        version: '1',
        chainId: Number(config.deployment.chainId),
        verifyingContract: config.deployment.nftMarket,
      };
      const message = {
        buyer,
        tokenId,
        price,
        deadline,
        nonce,
      };

      const signature = await signerAccount.signTypedData({
        domain,
        types: WHITELIST_TYPES,
        primaryType: 'WhitelistPermit',
        message,
      });

      res.json({
        allowed: true,
        buyer,
        tokenId: tokenId.toString(),
        seller,
        price: price.toString(),
        deadline: deadline.toString(),
        nonce: nonce.toString(),
        signature,
        signer: signerAccount.address,
        domain,
        types: WHITELIST_TYPES,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/nft/metadata/:id', (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0 || id > 100_000) {
      return res.status(400).json({ error: 'INVALID_TOKEN_ID', message: 'tokenId 必须是正整数' });
    }
    res.json({
      name: `DGY Genesis Pass #${id}`,
      description:
        'DGY Genesis Pass 是 DGY Vault 社区的创世身份 NFT，可作为体验 TokenBank 与白名单 NFT 市场的链上凭证。',
      image: `${config.frontendUrl}/nft/${id}.svg`,
      external_url: config.frontendUrl,
      attributes: [
        { trait_type: 'Collection', value: 'DGY Genesis Pass' },
        { trait_type: 'Edition', value: `#${id}` },
        { trait_type: 'Tier', value: TIERS[(id - 1) % TIERS.length] },
        { trait_type: 'Access', value: 'Whitelist Permit' },
      ],
    });
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}` });
  });

  app.use((error, _req, res, _next) => {
    logger.error('[api] unhandled error:', error);
    res.status(502).json({
      error: 'RPC_OR_SERVER_ERROR',
      message: error.shortMessage || error.message || '服务暂时不可用，请确认 Anvil 节点正在运行',
    });
  });

  return app;
}