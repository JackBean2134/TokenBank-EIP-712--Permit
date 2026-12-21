import { ApiError } from './api';

const REVERT_MESSAGES: Record<string, string> = {
  ZeroAmount: '金额必须大于 0。',
  ZeroAddress: '地址参数无效（零地址）。',
  ZeroPrice: '上架价格必须大于 0 DGY。',
  InsufficientBalance: '你在 TokenBank 的存款余额不足。',
  InsufficientAllowance: 'DGY 授权额度不足，请先授权或使用 Permit 签名存款。',
  PermitFailed: 'EIP-2612 Permit 签名校验失败：签名过期、nonce 不匹配或签名无效。',
  NotWhitelisted: '合约校验失败：该离线签名不是项目方白名单签名者签发的（NotWhitelisted）。',
  InvalidSignature: '白名单签名格式无效（InvalidSignature）。',
  SignatureExpired: '白名单签名已过期，请重新申请项目方签名。',
  NotListed: '该 NFT 当前未上架或已被购买（NotListed）。',
  IncorrectPayment: '支付的 ETH 与 NFT 售价不一致（IncorrectPayment）。',
  AlreadyListed: '该 NFT 已经在市场上架（AlreadyListed）。',
  NotTokenOwner: '你不是该 NFT 的持有人，无法上架（NotTokenOwner）。',
  NotSeller: '只有卖家本人可以下架该 NFT（NotSeller）。',
  SafeERC20FailedOperation: 'DGY 转账失败：余额或授权额度不足。',
  ERC20InsufficientAllowance: 'DGY 授权额度不足。',
  ERC20InsufficientBalance: 'DGY 余额不足。',
};

interface ErrorLike {
  name?: string;
  code?: number | string;
  shortMessage?: string;
  message?: string;
  data?: { errorName?: string };
  cause?: unknown;
  details?: string;
}

function collect(error: unknown, depth = 0): ErrorLike[] {
  if (!error || typeof error !== 'object' || depth > 8) return [];
  const record = error as ErrorLike;
  return [record, ...collect(record.cause, depth + 1)];
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'BUYER_NOT_WHITELISTED') {
      return '该地址不在项目方白名单中，签名服务拒绝签发凭证（BUYER_NOT_WHITELISTED），合约 permitBuy() 也会 revert。';
    }
    if (error.code === 'LISTING_NOT_ACTIVE') {
      return '该 NFT 已下架或已售出，请刷新页面后重试。';
    }
    if (error.code === 'SIGNER_MISMATCH') {
      return '后端签名私钥与 NFTMarket.whitelistSigner 不一致，请检查 indexer/.env。';
    }
    if (error.code === 'NETWORK_ERROR') {
      return error.message;
    }
    return error.message || '索引器 API 请求失败。';
  }

  const chain = collect(error);

  for (const item of chain) {
    if (item.data?.errorName && REVERT_MESSAGES[item.data.errorName]) {
      return REVERT_MESSAGES[item.data.errorName];
    }
  }

  for (const item of chain) {
    const code = item.code;
    const name = item.name || '';
    const message = `${item.shortMessage || ''} ${item.message || ''} ${item.details || ''}`;

    if (code === 4001 || code === 'ACTION_REJECTED' || /UserRejectedRequestError|User rejected|denied transaction|rejected the request/i.test(`${name} ${message}`)) {
      return '你已在 MetaMask 中取消了本次操作。';
    }
    if (code === 4902 || /Unrecognized chain ID|Try adding the chain/i.test(message)) {
      return 'MetaMask 尚未添加 Anvil Local 网络（Chain ID 31337），请先添加本地 RPC。';
    }
    if (/ChainMismatchError|chain mismatch|does not match the target chain/i.test(`${name} ${message}`)) {
      return '当前钱包网络不是 Anvil Local（31337），请切换网络后重试。';
    }
    if (code === -32000 || /insufficient funds/i.test(message)) {
      return '账户 ETH 余额不足以支付 Gas，请确认使用 Anvil 测试账号。';
    }
    if (/ContractFunctionExecutionError/i.test(name)) {
      continue;
    }
  }

  // Fall back to the innermost meaningful revert reason or short message.
  for (const item of chain) {
    const message = `${item.shortMessage || ''} ${item.message || ''}`.trim();
    if (message && /revert|execution reverted/i.test(message)) {
      return message.split('\n')[0].slice(0, 180);
    }
  }
  for (const item of chain) {
    const short = item.shortMessage?.trim();
    if (short) return short.slice(0, 180);
  }
  if (error instanceof Error && error.message) return error.message.slice(0, 180);
  return '操作失败，请查看浏览器控制台了解详情。';
}