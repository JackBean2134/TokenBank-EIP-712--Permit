#!/usr/bin/env node
/**
 * End-to-end demo against a fresh local Anvil node + running indexer/API.
 *
 * Prerequisites:
 *   1. anvil --host 127.0.0.1 --port 8545 --chain-id 31337
 *   2. cd contracts && forge script script/DeployLocal.s.sol:DeployLocal --rpc-url http://127.0.0.1:8545 --broadcast
 *   3. cd indexer && npm start
 *   4. cd indexer && npm run e2e | tee ../docs/e2e-demo.log
 *
 * Accounts (public Anvil test keys — local demo only):
 *   #0 deployer / NFT whitelist signer
 *   #1 whitelisted demo buyer
 *   #2 non-whitelisted demo buyer
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  getAddress,
  http,
  parseEther,
  parseSignature,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const deploymentFile = process.env.DEPLOYMENT_FILE || path.join(repoRoot, 'deployments/local.json');
const deployment = JSON.parse(fs.readFileSync(deploymentFile, 'utf8'));

const RPC_URL = process.env.RPC_URL || 'http://127.0.0.1:8545';
const API_URL = (process.env.API_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');

const PK = {
  deployer: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  buyer1: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  buyer2: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
};

const chain = defineChain({
  id: Number(deployment.chainId),
  name: 'Anvil Local',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });

const account0 = privateKeyToAccount(PK.deployer);
const account1 = privateKeyToAccount(PK.buyer1);
const account2 = privateKeyToAccount(PK.buyer2);

function walletFor(account) {
  return createWalletClient({ account, chain, transport: http(RPC_URL) });
}

const wallet0 = walletFor(account0);
const wallet1 = walletFor(account1);
const wallet2 = walletFor(account2);

const ADDR = {
  dgy: getAddress(deployment.dgyToken),
  bank: getAddress(deployment.tokenBank),
  nft: getAddress(deployment.dgyNFT),
  market: getAddress(deployment.nftMarket),
};

const DGY_ABI = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'allowance', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'nonces', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'approve', stateMutability: 'nonpayable', inputs: [{ name: 'spender', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'permit', stateMutability: 'nonpayable', inputs: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'deadline', type: 'uint256' }, { name: 'v', type: 'uint8' }, { name: 'r', type: 'bytes32' }, { name: 's', type: 'bytes32' }], outputs: [] },
  { type: 'function', name: 'transfer', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'transferFrom', stateMutability: 'nonpayable', inputs: [{ name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }] },
];

const BANK_ABI = [
  { type: 'function', name: 'deposit', stateMutability: 'nonpayable', inputs: [{ name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'withdraw', stateMutability: 'nonpayable', inputs: [{ name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'permitDeposit', stateMutability: 'nonpayable', inputs: [{ name: 'amount', type: 'uint256' }, { name: 'deadline', type: 'uint256' }, { name: 'v', type: 'uint8' }, { name: 'r', type: 'bytes32' }, { name: 's', type: 'bytes32' }], outputs: [] },
  { type: 'function', name: 'balances', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'totalDeposits', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
];

const NFT_ABI = [
  { type: 'function', name: 'ownerOf', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'getApproved', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'approve', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'tokenId', type: 'uint256' }], outputs: [] },
];

const MARKET_ABI = [
  { type: 'error', name: 'NotWhitelisted', inputs: [] },
  { type: 'error', name: 'InvalidSignature', inputs: [] },
  { type: 'error', name: 'SignatureExpired', inputs: [] },
  { type: 'error', name: 'NotListed', inputs: [] },
  { type: 'error', name: 'IncorrectPayment', inputs: [] },
  { type: 'error', name: 'NotSeller', inputs: [] },
  { type: 'error', name: 'AlreadyListed', inputs: [] },
  { type: 'error', name: 'NotTokenOwner', inputs: [] },
  { type: 'error', name: 'ZeroPrice', inputs: [] },
  { type: 'function', name: 'listings', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ name: 'seller', type: 'address' }, { name: 'price', type: 'uint256' }, { name: 'active', type: 'bool' }] },
  { type: 'function', name: 'whitelistNonces', stateMutability: 'view', inputs: [{ name: 'buyer', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'list', stateMutability: 'nonpayable', inputs: [{ name: 'tokenId', type: 'uint256' }, { name: 'price', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'cancelListing', stateMutability: 'nonpayable', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'buyNFT', stateMutability: 'payable', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'permitBuy', stateMutability: 'payable', inputs: [{ name: 'tokenId', type: 'uint256' }, { name: 'deadline', type: 'uint256' }, { name: 'signature', type: 'bytes' }], outputs: [] },
];

const PERMIT_TYPES = {
  Permit: [
    { name: 'owner', type: 'address' },
    { name: 'spender', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
};

const WHITELIST_TYPES = {
  WhitelistPermit: [
    { name: 'buyer', type: 'address' },
    { name: 'tokenId', type: 'uint256' },
    { name: 'price', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
  ],
};

// ------------------------------------------------------------------ helpers

const dgy = (wei) => `${formatEther(wei)} DGY`;
const short = (value) => `${value.slice(0, 10)}…${value.slice(-6)}`;
let stepNo = 0;

function section(title) {
  console.log(`\n${'='.repeat(78)}\n${title}\n${'='.repeat(78)}`);
}

function step(title) {
  stepNo += 1;
  console.log(`\n[${stepNo}] ${title}`);
}

function info(line) {
  console.log(`    ${line}`);
}

async function waitOk(hash) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, 'success', `transaction ${hash} reverted`);
  return receipt;
}

async function send(wallet, { address, abi, functionName, args = [], value }) {
  const hash = await wallet.writeContract({
    address,
    abi,
    functionName,
    args,
    value,
    account: wallet.account,
    chain,
  });
  const receipt = await waitOk(hash);
  return { hash, receipt };
}

async function read(address, abi, functionName, args = []) {
  return publicClient.readContract({ address, abi, functionName, args });
}

async function latestTimestamp() {
  const block = await publicClient.getBlock({ blockTag: 'latest' });
  return block.timestamp;
}

async function signDgyPermit({ ownerAccount, spender, value, nonce, deadline }) {
  const signature = await ownerAccount.signTypedData({
    domain: { name: 'Dgy Token', version: '1', chainId: chain.id, verifyingContract: ADDR.dgy },
    types: PERMIT_TYPES,
    primaryType: 'Permit',
    message: { owner: ownerAccount.address, spender, value, nonce, deadline },
  });
  const sig = parseSignature(signature);
  const v = Number(sig.v ?? 27n + BigInt(sig.yParity ?? 0));
  return { signature, v, r: sig.r, s: sig.s };
}

async function api(method, route, body) {
  const response = await fetch(`${API_URL}${route}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, ok: response.ok, data };
}

async function waitFor(predicate, { timeoutMs = 30_000, intervalMs = 1_000, label = 'condition' } = {}) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    last = await predicate();
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

// --------------------------------------------------------------------- main

async function main() {
  section('DGY Vault — E2E demo on local Anvil (chain 31337)');
  console.log(`RPC            : ${RPC_URL}`);
  console.log(`Indexer API    : ${API_URL}`);
  console.log(`Deployment file: ${deploymentFile}`);
  console.log(`Dgy Token      : ${ADDR.dgy}`);
  console.log(`TokenBank      : ${ADDR.bank}`);
  console.log(`DgyNFT         : ${ADDR.nft}`);
  console.log(`NFTMarket      : ${ADDR.market}`);
  console.log(`WhitelistSigner: ${getAddress(deployment.whitelistSigner)}`);
  console.log(`Anvil #0 (deployer / signer)      : ${account0.address}`);
  console.log(`Anvil #1 (whitelisted buyer)      : ${account1.address}`);
  console.log(`Anvil #2 (non-whitelisted buyer)  : ${account2.address}`);

  section('PREFLIGHT — indexer health & signer configuration');
  const health0 = await api('GET', '/api/health');
  assert.equal(health0.status, 200, `indexer API not healthy: ${health0.status}`);
  assert.equal(health0.data.ok, true);
  assert.equal(health0.data.whitelist.signerMatches, true, 'signer does not match NFTMarket.whitelistSigner');
  info(`indexer online: chainId=${health0.data.chainId} latestBlock=${health0.data.indexer.latestBlock} lastIndexedBlock=${health0.data.indexer.lastIndexedBlock}`);
  info(`database rows before demo: activities=${health0.data.database.activities} tokenTransfers=${health0.data.database.tokenTransfers} nftTransfers=${health0.data.database.nftTransfers}`);
  info(`whitelist signer matches contract: ${health0.data.whitelist.signerMatches}; allowlisted buyers: ${health0.data.whitelist.allowlistedCount}`);

  const before = {
    activities: health0.data.database.activities,
    tokenTransfers: health0.data.database.tokenTransfers,
    nftTransfers: health0.data.database.nftTransfers,
  };

  // ---------------------------------------------------------------- part 1
  section('PART 1 — TokenBank: approve + deposit (Anvil #1 deposits 120 DGY)');
  const AMOUNT_DEPOSIT = parseEther('120');
  {
    step('1.1 Read balances before deposit');
    const walletBefore = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const bankBefore = await read(ADDR.bank, BANK_ABI, 'balances', [account1.address]);
    const allowanceBefore = await read(ADDR.dgy, DGY_ABI, 'allowance', [account1.address, ADDR.bank]);
    info(`wallet DGY balance [Anvil #1] : ${dgy(walletBefore)}`);
    info(`bank balance       [Anvil #1] : ${dgy(bankBefore)}`);
    info(`DGY allowance (Anvil #1 -> TokenBank): ${dgy(allowanceBefore)}`);

    step('1.2 Anvil #1 calls DGY.approve(TokenBank, 120 DGY)');
    const approve = await send(wallet1, {
      address: ADDR.dgy,
      abi: DGY_ABI,
      functionName: 'approve',
      args: [ADDR.bank, AMOUNT_DEPOSIT],
    });
    info(`approve tx: ${approve.hash}`);
    const allowanceAfterApprove = await read(ADDR.dgy, DGY_ABI, 'allowance', [account1.address, ADDR.bank]);
    assert.equal(allowanceAfterApprove, AMOUNT_DEPOSIT);
    info(`DGY allowance after approve: ${dgy(allowanceAfterApprove)}`);

    step('1.3 Anvil #1 calls TokenBank.deposit(120 DGY)');
    const deposit = await send(wallet1, {
      address: ADDR.bank,
      abi: BANK_ABI,
      functionName: 'deposit',
      args: [AMOUNT_DEPOSIT],
    });
    info(`deposit tx: ${deposit.hash}`);
    const walletAfter = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const bankAfter = await read(ADDR.bank, BANK_ABI, 'balances', [account1.address]);
    const allowanceAfterDeposit = await read(ADDR.dgy, DGY_ABI, 'allowance', [account1.address, ADDR.bank]);
    assert.equal(walletAfter, walletBefore - AMOUNT_DEPOSIT, 'wallet balance should decrease by 120 DGY');
    assert.equal(bankAfter, bankBefore + AMOUNT_DEPOSIT, 'bank balance should increase by 120 DGY');
    assert.equal(allowanceAfterDeposit, 0n, 'allowance should be fully consumed');
    console.log(`    Token transfer: Anvil #1 (${short(account1.address)}) -> TokenBank (${short(ADDR.bank)}): ${dgy(AMOUNT_DEPOSIT)}`);
    info(`wallet DGY balance [Anvil #1] : ${dgy(walletBefore)} -> ${dgy(walletAfter)}`);
    info(`bank balance       [Anvil #1] : ${dgy(bankBefore)} -> ${dgy(bankAfter)}`);
    info(`DGY allowance after deposit   : ${dgy(allowanceAfterDeposit)}`);
  }

  // ---------------------------------------------------------------- part 2
  section('PART 2 — TokenBank.permitDeposit (off-chain EIP-2612 Permit, Anvil #1 deposits 80 DGY)');
  const AMOUNT_PERMIT_DEPOSIT = parseEther('80');
  {
    step('2.1 Check nonce and that no on-chain allowance is needed');
    const nonce = await read(ADDR.dgy, DGY_ABI, 'nonces', [account1.address]);
    const allowanceBefore = await read(ADDR.dgy, DGY_ABI, 'allowance', [account1.address, ADDR.bank]);
    const walletBefore = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const bankBefore = await read(ADDR.bank, BANK_ABI, 'balances', [account1.address]);
    assert.equal(allowanceBefore, 0n, 'permitDeposit must work without prior approve');
    info(`Permit nonce [Anvil #1]        : ${nonce}`);
    info(`DGY allowance (Anvil #1 -> TokenBank): ${dgy(allowanceBefore)}  <-- no approve tx!`);
    info(`wallet DGY balance [Anvil #1] : ${dgy(walletBefore)}`);
    info(`bank balance       [Anvil #1] : ${dgy(bankBefore)}`);

    step('2.2 Anvil #1 signs EIP-712 Permit offline (eth_signTypedData_v4 — no gas)');
    const deadline = (await latestTimestamp()) + 1800n;
    const permit = await signDgyPermit({
      ownerAccount: account1,
      spender: ADDR.bank,
      value: AMOUNT_PERMIT_DEPOSIT,
      nonce,
      deadline,
    });
    info('domain : { name: "Dgy Token", version: "1", chainId: 31337, verifyingContract: Dgy }');
    info(`message: { owner: ${account1.address}, spender: ${ADDR.bank}, value: ${dgy(AMOUNT_PERMIT_DEPOSIT)}, nonce: ${nonce}, deadline: ${deadline} }`);
    info(`signature: ${permit.signature.slice(0, 34)}…${permit.signature.slice(-18)} (v=${permit.v})`);

    step('2.3 Anvil #1 calls TokenBank.permitDeposit(80 DGY, deadline, v, r, s)');
    const permitDeposit = await send(wallet1, {
      address: ADDR.bank,
      abi: BANK_ABI,
      functionName: 'permitDeposit',
      args: [AMOUNT_PERMIT_DEPOSIT, deadline, permit.v, permit.r, permit.s],
    });
    info(`permitDeposit tx: ${permitDeposit.hash}`);
    const nonceAfter = await read(ADDR.dgy, DGY_ABI, 'nonces', [account1.address]);
    const walletAfter = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const bankAfter = await read(ADDR.bank, BANK_ABI, 'balances', [account1.address]);
    assert.equal(nonceAfter, nonce + 1n, 'permit nonce should be consumed');
    assert.equal(walletAfter, walletBefore - AMOUNT_PERMIT_DEPOSIT);
    assert.equal(bankAfter, bankBefore + AMOUNT_PERMIT_DEPOSIT);
    console.log(`    Token transfer: Anvil #1 (${short(account1.address)}) -> TokenBank (${short(ADDR.bank)}): ${dgy(AMOUNT_PERMIT_DEPOSIT)}  [via EIP-2612 Permit]`);
    info(`Permit nonce [Anvil #1]        : ${nonce} -> ${nonceAfter}`);
    info(`wallet DGY balance [Anvil #1] : ${dgy(walletBefore)} -> ${dgy(walletAfter)}`);
    info(`bank balance       [Anvil #1] : ${dgy(bankBefore)} -> ${dgy(bankAfter)}`);
  }

  // ---------------------------------------------------------------- part 3
  section('PART 3 — TokenBank.withdraw (Anvil #1 withdraws 50 DGY)');
  const AMOUNT_WITHDRAW = parseEther('50');
  {
    step('3.1 Anvil #1 calls TokenBank.withdraw(50 DGY)');
    const walletBefore = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const bankBefore = await read(ADDR.bank, BANK_ABI, 'balances', [account1.address]);
    const totalBefore = await read(ADDR.bank, BANK_ABI, 'totalDeposits');
    const withdraw = await send(wallet1, {
      address: ADDR.bank,
      abi: BANK_ABI,
      functionName: 'withdraw',
      args: [AMOUNT_WITHDRAW],
    });
    info(`withdraw tx: ${withdraw.hash}`);
    const walletAfter = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const bankAfter = await read(ADDR.bank, BANK_ABI, 'balances', [account1.address]);
    const totalAfter = await read(ADDR.bank, BANK_ABI, 'totalDeposits');
    assert.equal(walletAfter, walletBefore + AMOUNT_WITHDRAW);
    assert.equal(bankAfter, bankBefore - AMOUNT_WITHDRAW);
    assert.equal(totalAfter, totalBefore - AMOUNT_WITHDRAW);
    console.log(`    Token transfer: TokenBank (${short(ADDR.bank)}) -> Anvil #1 (${short(account1.address)}): ${dgy(AMOUNT_WITHDRAW)}`);
    info(`wallet DGY balance [Anvil #1] : ${dgy(walletBefore)} -> ${dgy(walletAfter)}`);
    info(`bank balance       [Anvil #1] : ${dgy(bankBefore)} -> ${dgy(bankAfter)}`);
    info(`TokenBank.totalDeposits       : ${dgy(totalBefore)} -> ${dgy(totalAfter)}`);
  }

  // ---------------------------------------------------------------- part 4
  section('PART 4 — DGY EIP-2612 permit allowance transfer (Anvil #1 permits Anvil #2 to pull 20 DGY)');
  const AMOUNT_PERMIT_TRANSFER = parseEther('20');
  {
    step('4.1 Anvil #1 signs an off-chain Permit with spender = Anvil #2');
    const nonce = await read(ADDR.dgy, DGY_ABI, 'nonces', [account1.address]);
    const deadline = (await latestTimestamp()) + 1800n;
    const permit = await signDgyPermit({
      ownerAccount: account1,
      spender: account2.address,
      value: AMOUNT_PERMIT_TRANSFER,
      nonce,
      deadline,
    });
    info(`Permit(owner=Anvil #1, spender=Anvil #2, value=${dgy(AMOUNT_PERMIT_TRANSFER)}, nonce=${nonce}, deadline=${deadline}) signed offline`);

    step('4.2 Anvil #2 submits Dgy.permit(...) then Dgy.transferFrom(Anvil #1 -> Anvil #2, 20 DGY)');
    const wallet1Before = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const wallet2Before = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account2.address]);
    const permitTx = await send(wallet2, {
      address: ADDR.dgy,
      abi: DGY_ABI,
      functionName: 'permit',
      args: [account1.address, account2.address, AMOUNT_PERMIT_TRANSFER, deadline, permit.v, permit.r, permit.s],
    });
    info(`permit tx: ${permitTx.hash}`);
    const transferTx = await send(wallet2, {
      address: ADDR.dgy,
      abi: DGY_ABI,
      functionName: 'transferFrom',
      args: [account1.address, account2.address, AMOUNT_PERMIT_TRANSFER],
    });
    info(`transferFrom tx: ${transferTx.hash}`);
    const wallet1After = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const wallet2After = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account2.address]);
    assert.equal(wallet1After, wallet1Before - AMOUNT_PERMIT_TRANSFER);
    assert.equal(wallet2After, wallet2Before + AMOUNT_PERMIT_TRANSFER);
    console.log(`    Token transfer: Anvil #1 (${short(account1.address)}) -> Anvil #2 (${short(account2.address)}): ${dgy(AMOUNT_PERMIT_TRANSFER)}  [via EIP-2612 Permit allowance]`);
    info(`wallet DGY balance [Anvil #1] : ${dgy(wallet1Before)} -> ${dgy(wallet1After)}`);
    info(`wallet DGY balance [Anvil #2] : ${dgy(wallet2Before)} -> ${dgy(wallet2After)}`);
  }

  // ---------------------------------------------------------------- part 5
  section('PART 5 — NFTMarket: whitelist EIP-712 voucher + permitBuy (Anvil #1 buys Genesis Pass #1 for 100 DGY)');
  {
    const listing = await read(ADDR.market, MARKET_ABI, 'listings', [1n]);
    const [seller, price, active] = listing;
    assert.equal(active, true, 'NFT #1 should be listed by DeployLocal');
    assert.equal(getAddress(seller), account0.address);
    info(`listing #1: seller=${seller} price=${dgy(price)} active=${active}`);
    info(`NFT #1 escrow owner before purchase: ${await read(ADDR.nft, NFT_ABI, 'ownerOf', [1n])}`);

    step('5.1 Anvil #1 asks the project signer API for a whitelist voucher');
    const status1 = await api('GET', `/api/whitelist/status?buyer=${account1.address}`);
    assert.equal(status1.data.whitelisted, true, 'Anvil #1 must be whitelisted');
    info(`GET /api/whitelist/status?buyer=${account1.address} -> whitelisted=${status1.data.whitelisted} nonce=${status1.data.nonce}`);

    const signRes = await api('POST', '/api/whitelist/sign', { buyer: account1.address, tokenId: 1 });
    assert.equal(signRes.status, 200, `whitelist sign failed: ${JSON.stringify(signRes.data)}`);
    const voucher = signRes.data;
    assert.equal(voucher.allowed, true);
    assert.equal(BigInt(voucher.price), price);
    assert.equal(BigInt(voucher.nonce), 0n);
    assert.equal(getAddress(voucher.signer), getAddress(deployment.whitelistSigner));
    info(`POST /api/whitelist/sign -> WhitelistPermit(buyer=Anvil #1, tokenId=1, price=${dgy(BigInt(voucher.price))}, deadline=${voucher.deadline}, nonce=${voucher.nonce})`);
    info(`off-chain signature by signer ${voucher.signer}: ${voucher.signature.slice(0, 34)}…${voucher.signature.slice(-18)}`);

    step('5.2 Anvil #1 approves NFTMarket to spend 100 DGY');
    const dgyBefore = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const sellerDgyBefore = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account0.address]);
    const approve = await send(wallet1, {
      address: ADDR.dgy,
      abi: DGY_ABI,
      functionName: 'approve',
      args: [ADDR.market, price],
    });
    info(`DGY.approve(NFTMarket, ${dgy(price)}) tx: ${approve.hash}`);

    step('5.3 Anvil #1 calls NFTMarket.permitBuy(1, deadline, signature) with value = 100 DGY');
    const buy = await send(wallet1, {
      address: ADDR.market,
      abi: MARKET_ABI,
      functionName: 'permitBuy',
      args: [1n, BigInt(voucher.deadline), voucher.signature],
      value: price,
    });
    info(`permitBuy tx: ${buy.hash}`);

    const ownerAfter = await read(ADDR.nft, NFT_ABI, 'ownerOf', [1n]);
    const nonceAfter = await read(ADDR.market, MARKET_ABI, 'whitelistNonces', [account1.address]);
    const listingAfter = await read(ADDR.market, MARKET_ABI, 'listings', [1n]);
    const dgyAfter = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]);
    const sellerDgyAfter = await read(ADDR.dgy, DGY_ABI, 'balanceOf', [account0.address]);

    assert.equal(getAddress(ownerAfter), account1.address, 'NFT #1 should now belong to Anvil #1');
    assert.equal(nonceAfter, 1n, 'whitelist nonce should be consumed');
    assert.equal(listingAfter[2], false, 'listing should be closed');
    assert.equal(dgyAfter, dgyBefore - price, 'buyer pays 100 DGY');
    assert.equal(sellerDgyAfter, sellerDgyBefore + price, 'seller receives 100 DGY');

    console.log(`    NFT transfer: NFTMarket escrow (${short(ADDR.market)}) -> Anvil #1 (${short(account1.address)}): DGY Genesis Pass #1`);
    console.log(`    Token transfer: Anvil #1 (${short(account1.address)}) -> deployer (${short(account0.address)}): ${dgy(price)}  [NFT #1 payment]`);
    info(`WhitelistNonceConsumed: buyer=Anvil #1 tokenId=1 nonce=0 -> whitelistNonces now ${nonceAfter}`);
    info(`ownerOf(1)           : ${ADDR.market} -> ${ownerAfter}`);
    info(`DGY balance [Anvil #1]: ${dgy(dgyBefore)} -> ${dgy(dgyAfter)}`);
    info(`DGY balance [deployer]: ${dgy(sellerDgyBefore)} -> ${dgy(sellerDgyAfter)}`);
  }

  // ---------------------------------------------------------------- part 6
  section('PART 6 — Non-whitelisted buyer (Anvil #2) is rejected: API 403 + on-chain NotWhitelisted revert');
  {
    const listing2 = await read(ADDR.market, MARKET_ABI, 'listings', [2n]);
    const [seller2, price2, active2] = listing2;
    assert.equal(active2, true, 'NFT #2 should still be listed for 250 DGY');
    info(`listing #2: seller=${seller2} price=${dgy(price2)} active=${active2}`);

    step('6.1 API refuses to sign a voucher for Anvil #2');
    const status2 = await api('GET', `/api/whitelist/status?buyer=${account2.address}`);
    assert.equal(status2.data.whitelisted, false);
    info(`GET /api/whitelist/status?buyer=${account2.address} -> whitelisted=${status2.data.whitelisted}`);

    const denied = await api('POST', '/api/whitelist/sign', { buyer: account2.address, tokenId: 2 });
    assert.equal(denied.status, 403);
    assert.equal(denied.data.error, 'BUYER_NOT_WHITELISTED');
    info(`POST /api/whitelist/sign -> HTTP ${denied.status} ${denied.data.error}: ${denied.data.message}`);

    step('6.2 Even with a self-made forged voucher, NFTMarket.permitBuy reverts with NotWhitelisted');
    const nonce2 = await read(ADDR.market, MARKET_ABI, 'whitelistNonces', [account2.address]);
    const deadline2 = (await latestTimestamp()) + 1800n;
    const forgedVoucher = {
      buyer: account2.address,
      tokenId: 2n,
      price: price2,
      deadline: deadline2,
      nonce: nonce2,
    };
    const forgedSignature = await account2.signTypedData({
      domain: { name: 'DgyNFTMarket', version: '1', chainId: chain.id, verifyingContract: ADDR.market },
      types: WHITELIST_TYPES,
      primaryType: 'WhitelistPermit',
      message: forgedVoucher,
    });
    info(`forged voucher signed by Anvil #2 (NOT the project signer): ${forgedSignature.slice(0, 34)}…${forgedSignature.slice(-18)}`);

    let revertName = null;
    try {
      await publicClient.simulateContract({
        account: account2,
        address: ADDR.market,
        abi: MARKET_ABI,
        functionName: 'permitBuy',
        args: [2n, deadline2, forgedSignature],
        value: price2,
      });
    } catch (error) {
      revertName =
        error?.walk?.((e) => e?.data?.errorName)?.data?.errorName ??
        error?.data?.errorName ??
        error?.cause?.data?.errorName ??
        null;
      info(`simulateContract reverted: ${revertName ?? error.shortMessage ?? error.message}`);
    }
    assert.equal(revertName, 'NotWhitelisted', 'forged signature must revert with NotWhitelisted');
    const owner2 = await read(ADDR.nft, NFT_ABI, 'ownerOf', [2n]);
    assert.equal(getAddress(owner2), ADDR.market, 'NFT #2 stays in market escrow');
    info(`permitBuy(2, …) from Anvil #2 REVERTED with custom error NotWhitelisted ✔`);
    info(`ownerOf(2) still ${owner2} (market escrow) — NFT #2 remains listed for the UI demo`);
  }

  // ---------------------------------------------------------------- part 7
  section('PART 7 — Listing lifecycle on NFT #3 (deployer lists 180 DGY, then cancels)');
  {
    const price3 = parseEther('180');
    step('7.1 deployer approves NFTMarket for Genesis Pass #3 and lists it at 180 DGY');
    const approve = await send(wallet0, {
      address: ADDR.nft,
      abi: NFT_ABI,
      functionName: 'approve',
      args: [ADDR.market, 3n],
    });
    info(`DgyNFT.approve(NFTMarket, 3) tx: ${approve.hash}`);
    const list = await send(wallet0, {
      address: ADDR.market,
      abi: MARKET_ABI,
      functionName: 'list',
      args: [3n, price3],
    });
    info(`list(3, ${dgy(price3)}) tx: ${list.hash}`);
    console.log(`    NFT transfer: deployer (${short(account0.address)}) -> NFTMarket escrow (${short(ADDR.market)}): DGY Genesis Pass #3  [listed ${dgy(price3)}]`);
    const listing3 = await read(ADDR.market, MARKET_ABI, 'listings', [3n]);
    assert.equal(listing3[2], true);
    assert.equal(listing3[1], price3);

    step('7.2 deployer cancels the listing; NFT #3 returns to deployer wallet');
    const cancel = await send(wallet0, {
      address: ADDR.market,
      abi: MARKET_ABI,
      functionName: 'cancelListing',
      args: [3n],
    });
    info(`cancelListing(3) tx: ${cancel.hash}`);
    console.log(`    NFT transfer: NFTMarket escrow (${short(ADDR.market)}) -> deployer (${short(account0.address)}): DGY Genesis Pass #3  [listing cancelled]`);
    const owner3 = await read(ADDR.nft, NFT_ABI, 'ownerOf', [3n]);
    const listing3After = await read(ADDR.market, MARKET_ABI, 'listings', [3n]);
    assert.equal(getAddress(owner3), account0.address);
    assert.equal(listing3After[2], false);
    info(`ownerOf(3) after cancel: ${owner3}; listing active=${listing3After[2]} (ready to be listed again from the dApp UI)`);
  }

  // ---------------------------------------------------------------- part 8
  section('PART 8 — Indexer picks up events automatically and the API serves them to the frontend');
  const expected = {
    activities: before.activities + 4,
    tokenTransfers: before.tokenTransfers + 5,
    nftTransfers: before.nftTransfers + 3,
  };
  {
    step('8.1 Wait for indexer to sync to the latest block and flush SQLite');
    const latestBlock = await publicClient.getBlockNumber({ cacheTime: 0 });
    const health = await waitFor(
      async () => {
        const res = await api('GET', '/api/health');
        if (!res.ok) return null;
        const { indexer, database } = res.data;
        if (indexer.lastIndexedBlock < Number(latestBlock)) return null;
        if (database.activities < expected.activities) return null;
        if (database.tokenTransfers < expected.tokenTransfers) return null;
        if (database.nftTransfers < expected.nftTransfers) return null;
        return res.data;
      },
      { timeoutMs: 30_000, intervalMs: 800, label: 'indexer sync' },
    );
    info(`latestBlock=${latestBlock} lastIndexedBlock=${health.indexer.lastIndexedBlock} lag=${health.indexer.lag}`);
    info(`database rows after demo: activities=${health.database.activities} tokenTransfers=${health.database.tokenTransfers} nftTransfers=${health.database.nftTransfers}`);
    assert.equal(health.database.activities, expected.activities);
    assert.equal(health.database.tokenTransfers, expected.tokenTransfers);
    assert.equal(health.database.nftTransfers, expected.nftTransfers);

    step('8.2 GET /api/activity — activities table used by the frontend "链上转账记录"');
    const activityRes = await api('GET', '/api/activity?limit=10');
    assert.equal(activityRes.status, 200);
    assert.equal(activityRes.data.total, expected.activities);
    const types = activityRes.data.items.map((item) => item.type).sort();
    assert.deepEqual(types, ['deposit', 'nft_purchase', 'permit_deposit', 'withdraw']);
    for (const item of activityRes.data.items) {
      const amount = dgy(BigInt(item.amount));
      const permit = item.viaPermit ? ' viaPermit=true' : '';
      const tokenId = item.tokenId ? ` tokenId=${item.tokenId}` : '';
      console.log(
        `    #${String(item.id).padEnd(2)} block ${String(item.blockNumber).padEnd(3)} ${item.type.padEnd(14)} user=${short(item.user)} amount=${amount.padEnd(12)}${permit}${tokenId} tx=${short(item.txHash)}`,
      );
    }

    step('8.3 GET /api/token-transfers — every DGY Transfer seen by the indexer');
    const tokenRes = await api('GET', '/api/token-transfers?limit=20');
    assert.equal(tokenRes.status, 200);
    const bankRelated = tokenRes.data.items.filter((item) => ['bank', 'nft_payment', 'wallet'].includes(item.context));
    info(`recent DGY transfers indexed (context = bank / nft_payment / wallet):`);
    for (const item of bankRelated) {
      console.log(
        `    block ${String(item.blockNumber).padEnd(3)} ${item.context.padEnd(12)} ${short(item.from)} -> ${short(item.to)}: ${dgy(BigInt(item.amount))}  tx=${short(item.txHash)}`,
      );
    }
    const bankRows = tokenRes.data.items.filter((item) => item.context === 'bank');
    assert.ok(bankRows.some((item) => getAddress(item.from) === account1.address && getAddress(item.to) === ADDR.bank), 'deposit / permitDeposit transfer into TokenBank must be indexed');
    assert.ok(bankRows.some((item) => getAddress(item.from) === ADDR.bank && getAddress(item.to) === account1.address), 'withdraw transfer out of TokenBank must be indexed');
    assert.ok(bankRelated.some((item) => item.context === 'nft_payment' && getAddress(item.from) === account1.address), 'NFT payment transfer must be indexed');
    assert.ok(bankRelated.some((item) => item.context === 'wallet' && getAddress(item.from) === account1.address && getAddress(item.to) === account2.address), 'EIP-2612 permit transfer must be indexed');

    step('8.4 GET /api/nft-transfers — ERC-721 transfers including the permitBuy delivery');
    const nftRes = await api('GET', '/api/nft-transfers?limit=20');
    assert.equal(nftRes.status, 200);
    const purchases = nftRes.data.items.filter((item) => item.context === 'purchase');
    assert.equal(purchases.length, 1, 'exactly one purchase transfer expected');
    assert.equal(purchases[0].tokenId, '1');
    assert.equal(getAddress(purchases[0].from), ADDR.market);
    assert.equal(getAddress(purchases[0].to), account1.address);
    info(`recent NFT transfers:`);
    for (const item of nftRes.data.items.filter((i) => ['purchase', 'escrow', 'cancel_return'].includes(i.context))) {
      console.log(
        `    block ${String(item.blockNumber).padEnd(3)} ${item.context.padEnd(13)} ${short(item.from)} -> ${short(item.to)}: DGY Genesis Pass #${item.tokenId}  tx=${short(item.txHash)}`,
      );
    }

    step('8.5 GET /api/stats — volumes aggregated from SQLite');
    const stats = await api('GET', '/api/stats');
    assert.equal(stats.status, 200);
    info(`totalActivities       : ${stats.data.totalActivities}`);
    info(`depositVolume         : ${dgy(BigInt(stats.data.depositVolume))}`);
    info(`permitDepositVolume   : ${dgy(BigInt(stats.data.permitDepositVolume))}`);
    info(`totalDepositVolume    : ${dgy(BigInt(stats.data.totalDepositVolume))}`);
    info(`withdrawVolume        : ${dgy(BigInt(stats.data.withdrawVolume))}`);
    info(`nftPurchaseVolume     : ${dgy(BigInt(stats.data.nftPurchaseVolume))}`);
    const whitelistStats = await api('GET', `/api/whitelist/status?buyer=${account1.address}`);
    info(`whitelist nonce [Anvil #1] after permitBuy: ${whitelistStats.data.nonce}`);
    assert.equal(whitelistStats.data.nonce, '1');
  }

  section('FINAL STATE SUMMARY');
  const finalRows = await Promise.all([
    read(ADDR.dgy, DGY_ABI, 'balanceOf', [account1.address]),
    read(ADDR.bank, BANK_ABI, 'balances', [account1.address]),
    read(ADDR.dgy, DGY_ABI, 'balanceOf', [account2.address]),
    read(ADDR.nft, NFT_ABI, 'ownerOf', [1n]),
    read(ADDR.nft, NFT_ABI, 'ownerOf', [2n]),
    read(ADDR.nft, NFT_ABI, 'ownerOf', [3n]),
    read(ADDR.market, MARKET_ABI, 'listings', [2n]),
  ]);
  const [b1Dgy, b1Bank, b2Dgy, nft1Owner, nft2Owner, nft3Owner, listing2] = finalRows;
  info(`Anvil #1 wallet DGY          : ${dgy(b1Dgy)}`);
  info(`Anvil #1 TokenBank deposit   : ${dgy(b1Bank)}`);
  info(`Anvil #2 wallet DGY          : ${dgy(b2Dgy)}  (received 20 DGY via EIP-2612 permit)`);
  info(`NFT #1 owner                 : ${nft1Owner}  (Anvil #1, bought via permitBuy)`);
  info(`NFT #2 owner                 : ${nft2Owner}  (market escrow, listed for ${dgy(listing2[1])})`);
  info(`NFT #3 owner                 : ${nft3Owner}  (deployer, unlisted — list it from the UI)`);
  console.log('\nALL E2E CHECKS PASSED ✔');
}

main().catch((error) => {
  console.error('\nE2E DEMO FAILED ✘');
  console.error(error);
  process.exit(1);
});