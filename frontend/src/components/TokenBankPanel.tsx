import { useMemo, useState } from 'react';
import { usePublicClient, useSignTypedData, useWriteContract } from 'wagmi';
import { parseSignature, type Address } from 'viem';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpRight,
  ChevronDown,
  Info,
  KeyRound,
  Landmark,
  LoaderCircle,
  ShieldCheck,
} from 'lucide-react';
import { DGY_ABI } from '../abis/Dgy';
import { TOKEN_BANK_ABI } from '../abis/TokenBank';
import { CHAIN_ID, CONTRACTS, DEADLINE_SECONDS } from '../config/contracts';
import { formatInputAmount, formatToken, parseAmountInput } from '../lib/format';
import { describeError } from '../lib/errors';
import type { VaultData } from '../types';
import { useToast } from './ToastProvider';

const PERMIT_TYPES = {
  Permit: [
    { name: 'owner', type: 'address' },
    { name: 'spender', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
} as const;

type Action = 'approve' | 'deposit' | 'permit' | 'withdraw';

interface TokenBankPanelProps {
  address?: Address;
  isConnected: boolean;
  active: boolean;
  vault: VaultData;
  loading: boolean;
  onConnect: () => void;
  onSwitch: () => void;
  onRefresh: () => Promise<void>;
}

export function TokenBankPanel({
  address,
  isConnected,
  active,
  vault,
  loading,
  onConnect,
  onSwitch,
  onRefresh,
}: TokenBankPanelProps) {
  const publicClient = usePublicClient({ chainId: CHAIN_ID });
  const { writeContractAsync } = useWriteContract();
  const { signTypedDataAsync } = useSignTypedData();
  const toast = useToast();

  const [amountInput, setAmountInput] = useState('');
  const [busy, setBusy] = useState<Action | null>(null);

  const parsedAmount = useMemo(() => parseAmountInput(amountInput), [amountInput]);
  const amountValid = parsedAmount !== null;
  const allowanceEnough = parsedAmount !== null && vault.allowance >= parsedAmount;
  const walletEnough = parsedAmount !== null && vault.walletDgy >= parsedAmount;
  const bankEnough = parsedAmount !== null && vault.bankDgy >= parsedAmount;
  const isBusy = busy !== null;

  const canStart = (): boolean => {
    if (!isConnected) {
      toast.push({ kind: 'info', title: '请先连接 MetaMask', message: '连接钱包后即可使用 TokenBank。' });
      onConnect();
      return false;
    }
    if (!active || !address) {
      toast.push({
        kind: 'info',
        title: '请先切换到 Anvil Local',
        message: `合约部署在 Chain ID ${CHAIN_ID}，切换网络后再操作。`,
      });
      onSwitch();
      return false;
    }
    if (!publicClient) {
      toast.push({ kind: 'error', title: '节点尚未就绪', message: '无法连接 RPC，请稍后重试。' });
      return false;
    }
    return true;
  };

  const requireAmount = (): bigint | null => {
    if (parsedAmount === null) {
      toast.push({
        kind: 'info',
        title: '请输入有效金额',
        message: '金额必须大于 0，最多 18 位小数。',
      });
      return null;
    }
    return parsedAmount;
  };

  const waitForSuccess = async (hash: `0x${string}`) => {
    if (!publicClient) throw new Error('RPC client is not ready');
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error('Transaction reverted');
  };

  const run = async (
    action: Action,
    title: string,
    task: (toastId: number) => Promise<{ title: string; message: string }>,
  ) => {
    if (!canStart()) return;
    const toastId = toast.push({ kind: 'pending', title, message: '请在 MetaMask 中确认操作…' });
    setBusy(action);
    try {
      const result = await task(toastId);
      toast.update(toastId, { kind: 'success', title: result.title, message: result.message });
      await onRefresh();
    } catch (error) {
      toast.update(toastId, { kind: 'error', title: `${title}失败`, message: describeError(error) });
    } finally {
      setBusy(null);
    }
  };

  const handleApprove = () => {
    const amount = requireAmount();
    if (!amount) return;
    void run('approve', '授权 DGY', async (toastId) => {
      toast.update(toastId, { message: '请在 MetaMask 中确认 approve 交易…' });
      const hash = await writeContractAsync({
        address: CONTRACTS.dgyToken,
        abi: DGY_ABI,
        functionName: 'approve',
        args: [CONTRACTS.tokenBank, amount],
      });
      toast.update(toastId, { message: '授权交易已提交，等待链上确认…', txHash: hash });
      await waitForSuccess(hash);
      return { title: '授权成功', message: `已允许 TokenBank 使用 ${formatToken(amount, true)} DGY` };
    });
  };

  const handleDeposit = () => {
    const amount = requireAmount();
    if (!amount) return;
    if (!allowanceEnough) {
      toast.push({
        kind: 'error',
        title: '授权额度不足',
        message: '请先点击「授权」，或直接使用「Permit 签名存款」一步完成授权与存款。',
      });
      return;
    }
    if (!walletEnough) {
      toast.push({
        kind: 'error',
        title: '钱包 DGY 余额不足',
        message: `当前钱包余额 ${formatToken(vault.walletDgy, true)} DGY。`,
      });
      return;
    }
    void run('deposit', '存入 TokenBank', async (toastId) => {
      toast.update(toastId, { message: '请在 MetaMask 中确认 deposit 交易…' });
      const hash = await writeContractAsync({
        address: CONTRACTS.tokenBank,
        abi: TOKEN_BANK_ABI,
        functionName: 'deposit',
        args: [amount],
      });
      toast.update(toastId, { message: '存款交易已提交，等待链上确认…', txHash: hash });
      await waitForSuccess(hash);
      return {
        title: '存款成功',
        message: `${formatToken(amount, true)} DGY 已存入 TokenBank，可在转账记录中查看。`,
      };
    });
  };

  const handlePermitDeposit = () => {
    const amount = requireAmount();
    if (!amount) return;
    if (!walletEnough) {
      toast.push({
        kind: 'error',
        title: '钱包 DGY 余额不足',
        message: `当前钱包余额 ${formatToken(vault.walletDgy, true)} DGY。`,
      });
      return;
    }
    void run('permit', 'Permit 签名存款', async (toastId) => {
      if (!publicClient || !address) throw new Error('Wallet is not connected');
      const nonce = (await publicClient.readContract({
        address: CONTRACTS.dgyToken,
        abi: DGY_ABI,
        functionName: 'nonces',
        args: [address],
      })) as bigint;
      const deadline = BigInt(Math.floor(Date.now() / 1000) + DEADLINE_SECONDS);

      toast.update(toastId, {
        message: '请在 MetaMask 中签名 EIP-712 Permit（离线授权，不消耗 Gas）…',
      });
      const signature = await signTypedDataAsync({
        domain: {
          name: 'Dgy Token',
          version: '1',
          chainId: BigInt(CHAIN_ID),
          verifyingContract: CONTRACTS.dgyToken,
        },
        types: PERMIT_TYPES,
        primaryType: 'Permit',
        message: {
          owner: address,
          spender: CONTRACTS.tokenBank,
          value: amount,
          nonce,
          deadline,
        },
      });

      const sig = parseSignature(signature);
      const v = Number(sig.v ?? 27n + BigInt(sig.yParity ?? 0));
      toast.update(toastId, {
        message: '离线签名完成，正在提交 permitDeposit 交易（无需单独 approve）…',
      });
      const hash = await writeContractAsync({
        address: CONTRACTS.tokenBank,
        abi: TOKEN_BANK_ABI,
        functionName: 'permitDeposit',
        args: [amount, deadline, v, sig.r, sig.s],
      });
      toast.update(toastId, { message: 'permitDeposit 已提交，等待链上确认…', txHash: hash });
      await waitForSuccess(hash);
      return {
        title: 'Permit 存款成功',
        message: `离线签名已生效，${formatToken(amount, true)} DGY 已存入 TokenBank，无需单独的 approve 交易。`,
      };
    });
  };

  const handleWithdraw = () => {
    const amount = requireAmount();
    if (!amount) return;
    if (!bankEnough) {
      toast.push({
        kind: 'error',
        title: '银行存款余额不足',
        message: `当前可取出 ${formatToken(vault.bankDgy, true)} DGY。`,
      });
      return;
    }
    void run('withdraw', '从 TokenBank 取款', async (toastId) => {
      toast.update(toastId, { message: '请在 MetaMask 中确认 withdraw 交易…' });
      const hash = await writeContractAsync({
        address: CONTRACTS.tokenBank,
        abi: TOKEN_BANK_ABI,
        functionName: 'withdraw',
        args: [amount],
      });
      toast.update(toastId, { message: '取款交易已提交，等待链上确认…', txHash: hash });
      await waitForSuccess(hash);
      return { title: '取款成功', message: `${formatToken(amount, true)} DGY 已从 TokenBank 返回钱包。` };
    });
  };

  const hint = !isConnected
    ? '连接 MetaMask 后即可授权、存款与取款'
    : !active
      ? `请先切换到 Anvil Local（Chain ID ${CHAIN_ID}）`
      : !amountValid
        ? '输入金额后选择操作；Permit 存款可省去单独的授权交易'
        : allowanceEnough
          ? '授权额度充足，可直接点击「存款」'
          : '授权额度不足，请先「授权」或使用「Permit 签名存款」';

  return (
    <section className="panel token-bank-panel" id="bank" aria-labelledby="token-bank-title">
      <div className="panel-head">
        <div className="panel-title-wrap">
          <span className="panel-icon panel-icon-green">
            <Landmark size={20} />
          </span>
          <div>
            <h2 id="token-bank-title">Token Bank</h2>
            <p>授权并管理你的 DGY 资产</p>
          </div>
        </div>
        <span className="meta-pill">EIP-2612</span>
      </div>

      <div className="bank-stats-row">
        <div>
          <span className="mini-label">
            可用额度
            <Info size={13} />
          </span>
          <strong className={loading ? 'is-loading' : ''}>{formatToken(vault.allowance, true)} DGY</strong>
        </div>
        <div className="bank-stats-right">
          <span className="mini-label">Permit Nonce</span>
          <strong>{active ? vault.nonce.toString() : '—'}</strong>
        </div>
      </div>

      <div className="amount-block">
        <label htmlFor="bank-amount" className="sr-only">
          输入 DGY 金额
        </label>
        <div className={`amount-input-wrap ${amountValid ? 'has-value' : ''}`}>
          <input
            id="bank-amount"
            className="amount-input"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="1,000.00"
            value={amountInput}
            onChange={(event) => setAmountInput(event.target.value.slice(0, 28))}
            disabled={isBusy}
          />
          <span className="amount-suffix">DGY</span>
        </div>
        <div className="quick-amounts" aria-label="快捷金额">
          <button type="button" onClick={() => setAmountInput('100')} disabled={isBusy}>
            100
          </button>
          <button type="button" onClick={() => setAmountInput('500')} disabled={isBusy}>
            500
          </button>
          <button type="button" onClick={() => setAmountInput('1000')} disabled={isBusy}>
            1,000
          </button>
          <button
            type="button"
            onClick={() => setAmountInput(formatInputAmount(vault.walletDgy))}
            disabled={isBusy || vault.walletDgy === 0n}
            title="填入钱包全部 DGY"
          >
            钱包全部
          </button>
          <button
            type="button"
            onClick={() => setAmountInput(formatInputAmount(vault.bankDgy))}
            disabled={isBusy || vault.bankDgy === 0n}
            title="填入银行存款全部余额"
          >
            存款全部
          </button>
        </div>
      </div>

      <div className="action-grid">
        <button
          type="button"
          className="action-btn action-btn-dark"
          onClick={handleApprove}
          disabled={isBusy || !amountValid}
        >
          <span className="action-btn-label">
            {busy === 'approve' ? <LoaderCircle size={17} className="spin" /> : <ShieldCheck size={17} />}
            {allowanceEnough ? '更新授权' : '授权'}
          </span>
          <ArrowUpRight size={16} />
        </button>

        <button
          type="button"
          className={`action-btn action-btn-outline ${allowanceEnough ? '' : 'is-soft-warn'}`}
          onClick={handleDeposit}
          disabled={isBusy || !amountValid}
        >
          <span className="action-btn-label">
            {busy === 'deposit' ? <LoaderCircle size={17} className="spin" /> : <ArrowDownToLine size={17} />}
            存款
          </span>
          <ArrowUpRight size={16} />
        </button>

        <button
          type="button"
          className="action-btn action-btn-dark action-btn-permit"
          onClick={handlePermitDeposit}
          disabled={isBusy || !amountValid}
          title="离线签名 EIP-2612 Permit，并在同一笔交易中完成授权与存款"
        >
          <span className="action-btn-label">
            {busy === 'permit' ? <LoaderCircle size={17} className="spin" /> : <KeyRound size={17} />}
            Permit 签名存款
          </span>
          <ArrowUpRight size={16} />
        </button>

        <button
          type="button"
          className="action-btn action-btn-outline"
          onClick={handleWithdraw}
          disabled={isBusy || !amountValid}
        >
          <span className="action-btn-label">
            {busy === 'withdraw' ? <LoaderCircle size={17} className="spin" /> : <ArrowUpFromLine size={17} />}
            取款
          </span>
          <ArrowUpRight size={16} />
        </button>
      </div>

      <div className={`bank-hint ${amountValid && active ? (allowanceEnough ? 'is-ok' : 'is-warn') : ''}`}>
        <span className="hint-dot" />
        <span>{hint}</span>
      </div>

      <details className="permit-details">
        <summary>
          <span>查看 EIP-712 Permit 签名结构</span>
          <ChevronDown size={15} />
        </summary>
        <div className="permit-detail-body">
          <div>
            <span>domain.name</span>
            <code>Dgy Token</code>
          </div>
          <div>
            <span>domain.version</span>
            <code>1</code>
          </div>
          <div>
            <span>domain.verifyingContract</span>
            <code>{CONTRACTS.dgyToken}</code>
          </div>
          <div>
            <span>message</span>
            <code>owner · spender · value · nonce · deadline</code>
          </div>
        </div>
      </details>
    </section>
  );
}