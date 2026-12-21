import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  block_number INTEGER NOT NULL,
  block_timestamp INTEGER NOT NULL,
  contract TEXT NOT NULL,
  type TEXT NOT NULL,
  user_address TEXT NOT NULL,
  counterparty TEXT NOT NULL,
  amount TEXT NOT NULL,
  token_id TEXT,
  via_permit INTEGER NOT NULL DEFAULT 0,
  deadline TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(tx_hash, log_index, type)
);
CREATE INDEX IF NOT EXISTS idx_activities_order ON activities(block_number DESC, log_index DESC);
CREATE INDEX IF NOT EXISTS idx_activities_user ON activities(user_address);
CREATE INDEX IF NOT EXISTS idx_activities_counterparty ON activities(counterparty);
CREATE INDEX IF NOT EXISTS idx_activities_type ON activities(type);

CREATE TABLE IF NOT EXISTS token_transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  block_number INTEGER NOT NULL,
  block_timestamp INTEGER NOT NULL,
  token_address TEXT NOT NULL,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  amount TEXT NOT NULL,
  context TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS idx_token_transfers_order ON token_transfers(block_number DESC, log_index DESC);
CREATE INDEX IF NOT EXISTS idx_token_transfers_from ON token_transfers(from_address);
CREATE INDEX IF NOT EXISTS idx_token_transfers_to ON token_transfers(to_address);

CREATE TABLE IF NOT EXISTS nft_transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  block_number INTEGER NOT NULL,
  block_timestamp INTEGER NOT NULL,
  collection_address TEXT NOT NULL,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  token_id TEXT NOT NULL,
  context TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS idx_nft_transfers_order ON nft_transfers(block_number DESC, log_index DESC);
CREATE INDEX IF NOT EXISTS idx_nft_transfers_to ON nft_transfers(to_address);
`;

export function openDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);
  return db;
}

export function getMeta(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setMeta(db, key, value) {
  db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, String(value));
}

export function resetIndexedData(db) {
  db.exec('DELETE FROM activities; DELETE FROM token_transfers; DELETE FROM nft_transfers;');
  db.exec("DELETE FROM meta WHERE key IN ('lastIndexedBlock', 'lastIndexedBlockHash');");
}

export function clearIndexedData(db) {
  db.exec('DELETE FROM activities; DELETE FROM token_transfers; DELETE FROM nft_transfers;');
}

export function mapActivity(row) {
  return {
    id: row.id,
    txHash: row.tx_hash,
    logIndex: row.log_index,
    blockNumber: row.block_number,
    blockTimestamp: row.block_timestamp,
    contract: row.contract,
    type: row.type,
    user: row.user_address,
    counterparty: row.counterparty,
    amount: row.amount,
    tokenId: row.token_id,
    viaPermit: Boolean(row.via_permit),
    deadline: row.deadline,
    createdAt: row.created_at,
  };
}

export function mapTokenTransfer(row) {
  return {
    id: row.id,
    txHash: row.tx_hash,
    logIndex: row.log_index,
    blockNumber: row.block_number,
    blockTimestamp: row.block_timestamp,
    token: row.token_address,
    from: row.from_address,
    to: row.to_address,
    amount: row.amount,
    context: row.context,
  };
}

export function mapNftTransfer(row) {
  return {
    id: row.id,
    txHash: row.tx_hash,
    logIndex: row.log_index,
    blockNumber: row.block_number,
    blockTimestamp: row.block_timestamp,
    collection: row.collection_address,
    from: row.from_address,
    to: row.to_address,
    tokenId: row.token_id,
    context: row.context,
  };
}