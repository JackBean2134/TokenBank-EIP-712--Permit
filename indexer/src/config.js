import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexerRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(indexerRoot, '..');

// Public Anvil dev key #0. Local demo only — see .env.example.
export const ANVIL_ACCOUNT_0_PK =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
export const ANVIL_ACCOUNT_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

function resolveFromRepo(value) {
  return path.isAbsolute(value) ? value : path.resolve(repoRoot, value);
}

function loadDeployment() {
  const file = resolveFromRepo(process.env.DEPLOYMENT_FILE || 'deployments/local.json');
  if (!fs.existsSync(file)) {
    throw new Error(
      `Deployment file not found: ${file}\n` +
        'Run the local deploy first:\n' +
        '  cd contracts && forge script script/DeployLocal.s.sol:DeployLocal --rpc-url http://127.0.0.1:8545 --broadcast',
    );
  }
  return { file, data: JSON.parse(fs.readFileSync(file, 'utf8')) };
}

function parseAllowlist(raw) {
  return new Set(
    String(raw || ANVIL_ACCOUNT_1)
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => /^0x[a-f0-9]{40}$/.test(item)),
  );
}

const deploymentInfo = loadDeployment();

export const config = {
  repoRoot,
  indexerRoot,
  port: Number(process.env.PORT || 8787),
  rpcUrl: process.env.RPC_URL || 'http://127.0.0.1:8545',
  deploymentFile: deploymentInfo.file,
  deployment: deploymentInfo.data,
  dbPath: resolveFromRepo(process.env.DB_PATH || 'indexer/data/indexer.db'),
  pollIntervalMs: Number(process.env.POLL_INTERVAL_MS || 1500),
  maxBlockRange: Number(process.env.MAX_BLOCK_RANGE || 2000),
  corsOrigin: process.env.CORS_ORIGIN || '*',
  frontendUrl: process.env.FRONTEND_URL || 'http://127.0.0.1:5173',
  signerPrivateKey: process.env.DEMO_SIGNER_PRIVATE_KEY || ANVIL_ACCOUNT_0_PK,
  whitelistedBuyers: parseAllowlist(process.env.WHITELISTED_BUYERS || ANVIL_ACCOUNT_1),
  whitelistTtlSeconds: Number(process.env.WHITELIST_TTL_SECONDS || 1800),
};