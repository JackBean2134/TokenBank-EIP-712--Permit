import { useState } from 'react';
import { usePublicClient, useWriteContract } from 'wagmi';
import type { Address, Hex } from 'viem';
import {
  BadgeCheck,
  Check,
  Gem,
  KeyRound,
  LoaderCircle,
  Lock,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  Tag,
} from 'lucide-react';
import { DGY_ABI } from '../abis/Dgy';
import { DGY_NFT_ABI } from '../abis/DgyNFT';
import { NFT_MARKET_ABI } from '../abis/NFTMarket';
import { CHAIN_ID, CONTRACTS } from '../config/contracts';
import { useWhitelistStatus } from '../hooks/useIndexer';
import { api } from '../lib/api';
import { describeError } from '../lib/errors';
import { formatDeadline, formatToken, parseAmountInput, shortAddress, shortHash } from '../lib/format';
import type { NftItem, WhitelistVoucher } from '../types';
import { useToast } from './ToastProvider';

const PREVIEW_PASSES = [
  { id: 1n, tier: 'Emerald' },
  { id: 2n, tier: 'Aurora' },
  { id: 3n, tier: 'Verdant' },
];

interface NftGalleryProps {
  address?: Address;
  isConnected: boolean;
  active: boolean;
  nfts: NftItem[];
  loading: boolean;
  isError: boolean;
  onConnect: () => void;
  onSwitch: () => void;
  onRefresh: () => Promise<void>;
}

export function NftGallery({
  address,
  isConnected,
  active,
  nfts,
  loading,
  isError,
  onConnect,
  onSwitch,
  onRefresh,
}: NftGalleryProps) {
  const publicClient = usePublicClient({ chainId: CHAIN_ID });
  const { writeContractAsync } = useWriteContract();
  const toast = useToast();
  const whitelistQuery = useWhitelistStatus(active ? address : undefined);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [listingId, setListingId] = useState<bigint | null>(null);
  const [listingPrice, setListingPrice] = useState('150');
  const [lastVoucher, setLastVoucher] = useState<WhitelistVoucher | null>(null);

  const isBusy = busyKey !== null;

  const ensureReady = (): boolean => {
    if (!isConnected) {
      toast.push({
        kind: 'info',
        title: '请先连接 MetaMask',
        message: '连接钱包后即可购买或上架 DGY Genesis Pass。',
      });
      onConnect();
      return false;
    }
    if (!active || !address) {
      toast.push({
        kind: 'info',
        title: '请先切换到 Anvil Local',
        message: `NFTMarket 部署在 Chain ID ${CHAIN_ID}，切换网络后再操作。`,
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

  const waitForSuccess = async (hash: `0x${string}`) => {
    if (!publicClient) throw new Error('RPC client is not ready');
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error('Transaction reverted');
  };

  const run = async (
    key: string,
    title: string,
    task: (toastId: number) => Promise<{ title: string; message: string }>,
  ) => {
    if (!ensureReady()) return;
    const toastId = toast.push({ kind: 'pending', title, message: '正在准备交易…' });
    setBusyKey(key);
    try {
      const result = await task(toastId);
      toast.update(toastId, { kind: 'success', title: result.title, message: result.message });
      await onRefresh();
    } catch (error) {
      toast.update(toastId, { kind: 'error', title: `${title}失败`, message: describeError(error) });
    } finally {
      setBusyKey(null);
    }
  };

  const ensureDgyAllowance = async (spender: Address, amount: bigint, toastId: number, context: string) => {
    if (!address || !publicClient) throw new Error('Wallet is not connected');
    const current = (await publicClient.readContract({
      address: CONTRACTS.dgyToken,
      abi: DGY_ABI,
      functionName: 'allowance',
      args: [address, spender],
    })) as bigint;
    if (current >= amount) return;

    toast.update(toastId, {
      message: `${context}：DGY 支付额度不足，请在 MetaMask 中确认授权 ${formatToken(amount, true)} DGY…`,
    });
    const hash = await writeContractAsync({
      address: CONTRACTS.dgyToken,
      abi: DGY_ABI,
      functionName: 'approve',
      args: [spender, amount],
    });
    toast.update(toastId, { message: 'DGY 授权交易已提交，等待链上确认…', txHash: hash });
    await waitForSuccess(hash);
  };

  const handlePermitBuy = (nft: NftItem) => {
    if (isBusy) return;
    setLastVoucher(null);
    void run(`permit-${nft.id}`, `Permit 购买 NFT #${nft.id}`, async (toastId) => {
      if (!address) throw new Error('Wallet is not connected');

      toast.update(toastId, { message: '正在向项目方签名服务申请 EIP-712 白名单凭证…' });
      const voucher = await api.signWhitelist(address, nft.id.toString());
      setLastVoucher(voucher);
      const price = BigInt(voucher.price);

      await ensureDgyAllowance(CONTRACTS.nftMarket, price, toastId, '白名单 Permit 购买');

      toast.update(toastId, {
        message: `已获得项目方离线签名（nonce ${voucher.nonce}），请在 MetaMask 中确认 permitBuy…`,
      });
      const hash = await writeContractAsync({
        address: CONTRACTS.nftMarket,
        abi: NFT_MARKET_ABI,
        functionName: 'permitBuy',
        args: [nft.id, BigInt(voucher.deadline), voucher.signature as Hex],
        value: price,
      });
      toast.update(toastId, { message: 'permitBuy 已提交，等待合约校验白名单签名…', txHash: hash });
      await waitForSuccess(hash);

      return {
        title: '白名单 Permit 购买成功',
        message: `合约校验通过，NFT #${nft.id} 已转入钱包，${formatToken(price, true)} DGY 已支付给卖家。`,
      };
    });
  };

  const handlePublicBuy = (nft: NftItem) => {
    if (isBusy) return;
    void run(`public-${nft.id}`, `公开购买 NFT #${nft.id}`, async (toastId) => {
      await ensureDgyAllowance(CONTRACTS.nftMarket, nft.price, toastId, '公开购买');
      toast.update(toastId, { message: '请在 MetaMask 中确认 buyNFT 交易（支付 DGY）…' });
      const hash = await writeContractAsync({
        address: CONTRACTS.nftMarket,
        abi: NFT_MARKET_ABI,
        functionName: 'buyNFT',
        args: [nft.id],
        value: nft.price,
      });
      toast.update(toastId, { message: 'buyNFT 已提交，等待链上确认…', txHash: hash });
      await waitForSuccess(hash);
      return {
        title: '公开购买成功',
        message: `NFT #${nft.id} 已转入钱包，${formatToken(nft.price, true)} DGY 已支付给卖家。`,
      };
    });
  };

  const handleList = (nft: NftItem) => {
    if (isBusy) return;
    const price = parseAmountInput(listingPrice);
    if (!price) {
      toast.push({
        kind: 'info',
        title: '请输入有效的上架价格',
        message: '价格必须大于 0，单位为 DGY。',
      });
      return;
    }
    void run(`list-${nft.id}`, `上架 NFT #${nft.id}`, async (toastId) => {
      if (!address || !publicClient) throw new Error('Wallet is not connected');

      const approved = (await publicClient.readContract({
        address: CONTRACTS.dgyNFT,
        abi: DGY_NFT_ABI,
        functionName: 'getApproved',
        args: [nft.id],
      })) as Address;
      if (approved.toLowerCase() !== CONTRACTS.nftMarket.toLowerCase()) {
        toast.update(toastId, { message: `请先在 MetaMask 中授权 NFTMarket 托管 NFT #${nft.id}…` });
        const approveHash = await writeContractAsync({
          address: CONTRACTS.dgyNFT,
          abi: DGY_NFT_ABI,
          functionName: 'approve',
          args: [CONTRACTS.nftMarket, nft.id],
        });
        toast.update(toastId, { message: 'NFT 托管授权已提交，等待链上确认…', txHash: approveHash });
        await waitForSuccess(approveHash);
      }

      toast.update(toastId, {
        message: `请在 MetaMask 中确认上架交易：${formatToken(price, true)} DGY…`,
      });
      const hash = await writeContractAsync({
        address: CONTRACTS.nftMarket,
        abi: NFT_MARKET_ABI,
        functionName: 'list',
        args: [nft.id, price],
      });
      toast.update(toastId, { message: '上架交易已提交，等待链上确认…', txHash: hash });
      await waitForSuccess(hash);
      setListingId(null);

      return {
        title: '上架成功',
        message: `NFT #${nft.id} 已托管至 NFTMarket，售价 ${formatToken(price, true)} DGY。`,
      };
    });
  };

  const handleCancel = (nft: NftItem) => {
    if (isBusy) return;
    void run(`cancel-${nft.id}`, `下架 NFT #${nft.id}`, async (toastId) => {
      toast.update(toastId, { message: '请在 MetaMask 中确认 cancelListing 交易…' });
      const hash = await writeContractAsync({
        address: CONTRACTS.nftMarket,
        abi: NFT_MARKET_ABI,
        functionName: 'cancelListing',
        args: [nft.id],
      });
      toast.update(toastId, { message: '下架交易已提交，等待链上确认…', txHash: hash });
      await waitForSuccess(hash);
      return { title: '已下架', message: `NFT #${nft.id} 已从市场托管转回你的钱包。` };
    });
  };

  const whitelistLabel = !active
    ? '连接钱包后检查白名单资格'
    : whitelistQuery.isLoading
      ? '正在查询白名单资格…'
      : whitelistQuery.isError
        ? '白名单服务暂不可用，请确认索引器已启动'
        : whitelistQuery.data?.whitelisted
          ? '当前地址已在项目方白名单，可申请 Permit 购买签名'
          : '当前地址不在白名单，Permit 购买会被合约拒绝';

  return (
    <section className="panel nft-panel" id="market" aria-labelledby="nft-title">
      <div className="panel-head">
        <div className="panel-title-wrap">
          <span className="panel-icon panel-icon-lime">
            <Gem size={20} />
          </span>
          <div>
            <h2 id="nft-title">DGY Genesis Pass</h2>
            <p>持有即代表社区身份与权益</p>
          </div>
        </div>
        <span className="meta-pill">{nfts.length > 0 ? `${nfts.length} / ${nfts.length} 枚` : '3 枚 · 预览'}</span>
      </div>

      <div className="nft-grid">
        {loading && nfts.length === 0
          ? [1, 2, 3].map((item) => (
              <div className="nft-card nft-skeleton" key={item}>
                <div className="skeleton-art" />
                <div className="skeleton-line" />
                <div className="skeleton-line short" />
                <div className="skeleton-button" />
              </div>
            ))
          : !active && nfts.length === 0
            ? PREVIEW_PASSES.map((preview) => (
                <article className="nft-card nft-preview" key={preview.id.toString()}>
                  <div className="nft-art">
                    <img src={`/nft/${preview.id}.svg`} alt={`DGY Genesis Pass #${preview.id}`} loading="lazy" />
                    <div className="nft-art-shade" />
                    <div className="nft-badges">
                      <span className="nft-badge">预览</span>
                    </div>
                  </div>
                  <div className="nft-body">
                    <div className="nft-title-row">
                      <h3>
                        Genesis <span>#{preview.id.toString()}</span>
                      </h3>
                      <span className="nft-tier">{preview.tier}</span>
                    </div>
                    <p className="nft-owner-line">DGY Genesis Pass · 共 3 枚</p>
                    <div className="nft-actions">
                      <button type="button" className="nft-btn nft-btn-outline" disabled>
                        <Lock size={14} />
                        {isConnected ? '切换网络后查看' : '连接后查看'}
                      </button>
                    </div>
                  </div>
                </article>
              ))
            : nfts.map((nft) => {
              const isOwner = Boolean(address && nft.owner.toLowerCase() === address.toLowerCase());
              const isSeller = Boolean(address && nft.seller.toLowerCase() === address.toLowerCase());
              const ownedUnlisted = !nft.active && isOwner;
              const permitBusy = busyKey === `permit-${nft.id}`;
              const listBusy = busyKey === `list-${nft.id}`;
              const cancelBusy = busyKey === `cancel-${nft.id}`;
              const publicBusy = busyKey === `public-${nft.id}`;

              return (
                <article className={`nft-card ${nft.active ? 'is-live' : ''}`} key={nft.id.toString()}>
                  <div className="nft-art">
                    <img src={nft.image} alt={`DGY Genesis Pass #${nft.id}`} loading="lazy" />
                    <div className="nft-art-shade" />
                    <div className="nft-badges">
                      <span className={`nft-badge ${nft.active ? 'nft-badge-whitelist' : ''}`}>
                        {nft.active ? (
                          <>
                            <Star size={11} fill="currentColor" /> 白名单
                          </>
                        ) : isOwner ? (
                          <>
                            <Check size={11} /> 已持有
                          </>
                        ) : (
                          '未上架'
                        )}
                      </span>
                    </div>
                    {nft.active && <span className="nft-price-tag">{formatToken(nft.price)} DGY</span>}
                  </div>

                  <div className="nft-body">
                    <div className="nft-title-row">
                      <h3>
                        Genesis <span>#{nft.id.toString()}</span>
                      </h3>
                      <span className="nft-tier">{nft.tier}</span>
                    </div>
                    <p className="nft-owner-line">
                      {nft.active
                        ? isSeller
                          ? '你正在出售此 NFT'
                          : `卖家 ${shortAddress(nft.seller)}`
                        : isOwner
                          ? '当前由你持有'
                          : `持有人 ${shortAddress(nft.owner)}`}
                    </p>

                    <div className="nft-actions">
                      {nft.active ? (
                        isSeller ? (
                          <button
                            type="button"
                            className="nft-btn nft-btn-outline"
                            onClick={() => handleCancel(nft)}
                            disabled={isBusy}
                          >
                            {cancelBusy ? <LoaderCircle size={14} className="spin" /> : <Tag size={14} />}
                            {cancelBusy ? '下架中…' : '下架'}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="nft-btn nft-btn-primary"
                              onClick={() => handlePermitBuy(nft)}
                              disabled={isBusy}
                              title="项目方离线签名 + permitBuy 合约校验"
                            >
                              {permitBusy ? <LoaderCircle size={14} className="spin" /> : <KeyRound size={14} />}
                              {permitBusy ? '处理中…' : 'Permit 购买'}
                            </button>
                            <button
                              type="button"
                              className="nft-public-link"
                              onClick={() => handlePublicBuy(nft)}
                              disabled={isBusy}
                              title="公开购买：无需白名单签名，调用 buyNFT 并支付 DGY"
                            >
                              {publicBusy ? <LoaderCircle size={11} className="spin" /> : <Lock size={11} />}
                              {publicBusy ? '购买中…' : '公开购买'}
                            </button>
                          </>
                        )
                      ) : ownedUnlisted ? (
                        listingId === nft.id ? (
                          <div className="list-form">
                            <div className="list-input-wrap">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={listingPrice}
                                onChange={(event) => setListingPrice(event.target.value.slice(0, 16))}
                                aria-label={`NFT #${nft.id} 上架价格`}
                                disabled={isBusy}
                              />
                              <span>DGY</span>
                            </div>
                            <button
                              type="button"
                              className="nft-btn nft-btn-primary nft-btn-compact"
                              onClick={() => handleList(nft)}
                              disabled={isBusy}
                            >
                              {listBusy ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
                              {listBusy ? '上架中…' : '确认'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="nft-btn nft-btn-outline"
                            onClick={() => {
                              setListingId(nft.id);
                              setListingPrice('150');
                            }}
                            disabled={isBusy}
                          >
                            <Tag size={14} />
                            上架出售
                          </button>
                        )
                      ) : (
                        <button type="button" className="nft-btn nft-btn-outline" disabled>
                          <Lock size={14} />
                          暂未上架
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
      </div>

      {isError && nfts.length === 0 && (
        <div className="market-error">
          <span>读取 NFT 列表失败，请确认 Anvil 节点正在运行。</span>
          <button type="button" className="text-btn" onClick={() => void onRefresh()}>
            <RefreshCw size={13} />
            重试
          </button>
        </div>
      )}

      <div
        className={`market-status-bar ${
          active && whitelistQuery.data?.whitelisted
            ? 'is-ok'
            : active && whitelistQuery.data && !whitelistQuery.data.whitelisted
              ? 'is-warn'
              : ''
        }`}
      >
        {active && whitelistQuery.data?.whitelisted ? (
          <BadgeCheck size={15} />
        ) : active && whitelistQuery.data ? (
          <ShieldAlert size={15} />
        ) : (
          <KeyRound size={15} />
        )}
        <span>{whitelistLabel}</span>
      </div>

      {lastVoucher && (
        <div className="voucher-card">
          <div className="voucher-head">
            <span>
              <KeyRound size={13} />
              最近一次白名单离线签名
            </span>
            <span className="voucher-signer">signer {shortAddress(lastVoucher.signer)}</span>
          </div>
          <div className="voucher-grid">
            <span>
              买家 <code>{shortAddress(lastVoucher.buyer)}</code>
            </span>
            <span>
              Token <code>#{lastVoucher.tokenId}</code>
            </span>
            <span>
              Nonce <code>{lastVoucher.nonce}</code>
            </span>
            <span>
              有效至 <code>{formatDeadline(lastVoucher.deadline)}</code>
            </span>
          </div>
          <code className="voucher-signature">{shortHash(lastVoucher.signature)}</code>
        </div>
      )}

      <p className="market-footnote">
        本地演示：Anvil #1 是白名单地址；Anvil #2 不在白名单中，调用 <code>permitBuy()</code> 会被合约 revert。
      </p>
    </section>
  );
}