import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Copy,
  Gem,
  KeyRound,
  ListFilter,
  LoaderCircle,
  RefreshCw,
  Server,
  UserCheck,
} from 'lucide-react';
import type { Address } from 'viem';
import { useActivity, useHealth } from '../hooks/useIndexer';
import { copyText, formatSignedToken, formatTimestamp, formatTimeAgo, shortAddress, shortHash } from '../lib/format';
import type { ActivityItem, ActivityType } from '../types';
import { useToast } from './ToastProvider';

const FILTERS: Array<{ value: '' | ActivityType; label: string }> = [
  { value: '', label: '全部' },
  { value: 'deposit', label: '存款' },
  { value: 'permit_deposit', label: 'Permit 存款' },
  { value: 'withdraw', label: '取款' },
  { value: 'nft_purchase', label: 'NFT 购买' },
];

const TYPE_META: Record<ActivityType, { label: string; icon: typeof ArrowDownToLine; tone: string }> = {
  deposit: { label: '存款', icon: ArrowDownToLine, tone: 'deposit' },
  permit_deposit: { label: 'Permit 存款', icon: KeyRound, tone: 'permit' },
  withdraw: { label: '取款', icon: ArrowUpFromLine, tone: 'withdraw' },
  nft_purchase: { label: 'NFT 购买', icon: Gem, tone: 'nft' },
};

interface ActivityTableProps {
  address?: Address;
  active: boolean;
}

function signedAmount(item: ActivityItem): string {
  const value = BigInt(item.amount);
  if (item.type === 'withdraw' || item.type === 'nft_purchase') {
    return `−${formatSignedToken(value).replace(/^−/, '')} DGY`;
  }
  return `+${formatSignedToken(value).replace(/^\+/, '')} DGY`;
}

function counterpartyLabel(item: ActivityItem): string {
  if (item.type === 'deposit') return '→ TokenBank 合约';
  if (item.type === 'permit_deposit') return '→ TokenBank · EIP-2612 Permit';
  if (item.type === 'withdraw') return '← TokenBank 合约';
  return item.viaPermit ? `Permit 白名单 · NFT #${item.tokenId}` : `公开购买 · NFT #${item.tokenId}`;
}

export function ActivityTable({ address, active }: ActivityTableProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'' | ActivityType>('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [limit, setLimit] = useState(10);
  const [copied, setCopied] = useState<string | null>(null);

  const user = onlyMine && address ? address : undefined;
  const health = useHealth();
  const query = useActivity({ limit, offset: 0, type: filter || undefined, user });

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const indexer = health.data?.indexer;
  const online = Boolean(health.data?.ok) && !health.isError;

  const summary = useMemo(() => {
    if (!query.data) return '';
    if (query.isFetching && items.length === 0) return '正在加载链上记录…';
    return `共 ${total} 条链上记录`;
  }, [items.length, query.data, query.isFetching, total]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['indexer'] });
    await queryClient.invalidateQueries({ queryKey: ['vault'] });
    await queryClient.invalidateQueries({ queryKey: ['nfts'] });
  };

  const copy = async (hash: string) => {
    if (await copyText(hash)) {
      setCopied(hash);
      window.setTimeout(() => setCopied((current) => (current === hash ? null : current)), 1600);
      toast.push({ kind: 'success', title: '交易哈希已复制', message: hash });
    }
  };

  return (
    <section className="panel activity-panel" id="records" aria-labelledby="activity-title">
      <div className="activity-head">
        <div className="panel-title-wrap">
          <span className="panel-icon panel-icon-green">
            <ListFilter size={20} />
          </span>
          <div>
            <h2 id="activity-title">链上转账记录</h2>
            <p>后端索引器自动监听 TokenBank 与 NFTMarket 事件并写入 SQLite，前端通过 API 实时查询</p>
          </div>
        </div>

        <div className="activity-live">
          <span className={`live-badge ${online ? 'is-online' : 'is-offline'}`}>
            <span className="live-dot" />
            {online ? 'LIVE 索引器运行中' : health.isLoading ? '连接索引器…' : '索引器离线'}
          </span>
          {indexer && <span className="block-chip">#{indexer.lastIndexedBlock}</span>}
          <button type="button" className="icon-btn" onClick={() => void refresh()} aria-label="刷新链上数据" title="刷新链上数据">
            <RefreshCw size={15} className={query.isFetching || health.isFetching ? 'spin' : ''} />
          </button>
        </div>
      </div>

      <div className="activity-toolbar">
        <div className="filter-tabs" role="tablist" aria-label="按类型筛选">
          {FILTERS.map((item) => (
            <button
              key={item.label}
              type="button"
              role="tab"
              aria-selected={filter === item.value}
              className={filter === item.value ? 'is-active' : ''}
              onClick={() => {
                setFilter(item.value);
                setLimit(10);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <label className={`mine-toggle ${!address ? 'is-disabled' : ''}`} title={address ? '仅显示与当前钱包相关的记录' : '连接钱包后可用'}>
          <input
            type="checkbox"
            checked={onlyMine}
            disabled={!address}
            onChange={(event) => {
              setOnlyMine(event.target.checked);
              setLimit(10);
            }}
          />
          <span className="mine-track">
            <span />
          </span>
          <UserCheck size={13} />
          仅看我
        </label>
      </div>

      <div className="activity-table-wrap">
        <table className="activity-table">
          <thead>
            <tr>
              <th>类型</th>
              <th>地址 / 对手方</th>
              <th>金额</th>
              <th>交易哈希</th>
              <th>时间 / 区块</th>
            </tr>
          </thead>
          <tbody>
            {query.isLoading && items.length === 0 ? (
              Array.from({ length: 4 }).map((_, index) => (
                <tr className="skeleton-row" key={index}>
                  <td colSpan={5}>
                    <div className="skeleton-row-inner">
                      <span className="skeleton-line" />
                      <span className="skeleton-line" />
                      <span className="skeleton-line short" />
                    </div>
                  </td>
                </tr>
              ))
            ) : query.isError && items.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <div className="table-state table-error">
                    <Server size={22} />
                    <strong>无法读取链上记录</strong>
                    <p>请确认索引器 API（http://127.0.0.1:8787）正在运行。</p>
                    <button type="button" className="text-btn" onClick={() => void refresh()}>
                      <RefreshCw size={13} /> 重试
                    </button>
                  </div>
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <div className="table-state">
                    <ListFilter size={22} />
                    <strong>暂无符合条件的记录</strong>
                    <p>完成一笔存款、Permit 存款、取款或 NFT 购买后，索引器会在几秒内自动写入 SQLite 并展示在这里。</p>
                  </div>
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const meta = TYPE_META[item.type];
                const Icon = meta.icon;
                const isCopied = copied === item.txHash;
                return (
                  <tr key={item.id}>
                    <td data-label="类型">
                      <span className={`type-pill type-${meta.tone}`}>
                        <Icon size={13} />
                        {meta.label}
                      </span>
                    </td>
                    <td data-label="地址 / 对手方">
                      <div className="party-cell">
                        <span className={`party-token party-${meta.tone}`}>
                          {item.type === 'nft_purchase' ? <Gem size={13} /> : item.type === 'withdraw' ? <ArrowUpFromLine size={13} /> : <ArrowDownToLine size={13} />}
                        </span>
                        <div>
                          <strong>{shortAddress(item.user)}</strong>
                          <small>{counterpartyLabel(item)}</small>
                        </div>
                      </div>
                    </td>
                    <td data-label="金额">
                      <strong className={`amount-cell amount-${meta.tone}`}>{signedAmount(item)}</strong>
                      {item.type === 'permit_deposit' && <small className="amount-sub">链上零授权 · 单笔交易</small>}
                      {item.type === 'nft_purchase' && item.viaPermit && <small className="amount-sub">离线白名单签名</small>}
                    </td>
                    <td data-label="交易哈希">
                      <button type="button" className="hash-btn" onClick={() => void copy(item.txHash)} title={item.txHash}>
                        <code>{shortHash(item.txHash)}</code>
                        {isCopied ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </td>
                    <td data-label="时间 / 区块">
                      <div className="time-cell">
                        <strong>{formatTimestamp(item.blockTimestamp)}</strong>
                        <small>区块 #{item.blockNumber}</small>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {items.length > 0 && (
        <div className="activity-foot">
          <span>{summary}</span>
          <div className="activity-foot-right">
            {query.isFetching && (
              <span className="fetching">
                <LoaderCircle size={13} className="spin" /> 同步中
              </span>
            )}
            {items.length < total && limit < 100 && (
              <button type="button" className="text-btn" onClick={() => setLimit((value) => Math.min(100, value + 10))}>
                加载更多
              </button>
            )}
            {limit >= 100 && items.length < total && <span className="foot-note">已展示最近 100 条</span>}
          </div>
        </div>
      )}

      <div className="activity-status-line">
        <span className={`live-dot ${online ? 'is-online' : 'is-offline'}`} />
        {online
          ? `索引器在线 · 链 ID ${health.data?.chainId} · 已索引 ${health.data?.database.activities ?? 0} 条业务记录 / ${health.data?.database.tokenTransfers ?? 0} 笔 DGY 转移 / ${health.data?.database.nftTransfers ?? 0} 笔 NFT 转移`
          : '等待索引器启动（默认 http://127.0.0.1:8787，轮询间隔 1.5 秒）'}
        {indexer?.lastSyncAt && online && <span className="foot-note"> · 最后同步 {formatTimeAgo(indexer.lastSyncAt)}</span>}
      </div>
    </section>
  );
}