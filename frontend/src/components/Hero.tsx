import { Landmark, Sparkles, Wallet } from 'lucide-react';
import { formatEth, formatToken } from '../lib/format';
import type { VaultData } from '../types';

interface HeroProps {
  vault: VaultData;
  loading: boolean;
  isConnected: boolean;
  active: boolean;
}

export function Hero({ vault, loading, isConnected, active }: HeroProps) {
  const total = vault.walletDgy + vault.bankDgy;
  const bankShare = total > 0n ? Number((vault.bankDgy * 100n) / total) : 0;

  return (
    <section className="hero" aria-label="资产概览">
      <div className="hero-copy">
        <span className="eyebrow">
          <Sparkles size={13} />
          LOCAL DEMO · EIP-2612 × EIP-712
        </span>
        <h1>
          你的 DGY，
          <br />
          <span className="hero-highlight">一站管理</span>
        </h1>
        <p className="hero-lede">
          授权并管理你的 DGY 资产。离线签名完成 Permit 存款，白名单凭证直达 NFT 市场，每一笔流转都被索引器实时记录。
        </p>
        <div className="hero-tags">
          <span>EIP-2612 Permit</span>
          <span>TokenBank 存款</span>
          <span>白名单 NFT</span>
        </div>
      </div>

      <div className="kpi-stack">
        <article className="kpi-card kpi-wallet">
          <div className="kpi-head">
            <span className="kpi-icon kpi-icon-dark">
              <Wallet size={18} />
            </span>
            <span className="kpi-label">钱包余额</span>
            <span className="kpi-unit">DGY</span>
          </div>
          <div className={`kpi-value ${loading ? 'is-loading' : ''}`}>
            {active ? formatToken(vault.walletDgy, true) : '—'}
            <span>DGY</span>
          </div>
          <p className="kpi-caption">
            {active
              ? `ETH ${formatEth(vault.ethBalance)} · 可存入或购买 NFT`
              : isConnected
                ? '请切换到 Anvil Local 网络'
                : '连接 MetaMask 后查看余额'}
          </p>
          <svg className="sparkline sparkline-green" viewBox="0 0 320 70" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="spark-green" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2f7d4d" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#2f7d4d" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d="M2 58 C34 50, 48 44, 72 50 S118 60, 142 48 S178 28, 204 34 S238 44, 262 28 S296 10, 314 12 L314 70 L2 70 Z" fill="url(#spark-green)" />
            <path d="M2 58 C34 50, 48 44, 72 50 S118 60, 142 48 S178 28, 204 34 S238 44, 262 28 S296 10, 314 12" fill="none" stroke="#1f6a3f" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="314" cy="12" r="4" fill="#1f6a3f" />
          </svg>
        </article>

        <article className="kpi-card kpi-bank">
          <div className="kpi-head">
            <span className="kpi-icon kpi-icon-lime">
              <Landmark size={18} />
            </span>
            <span className="kpi-label">银行存款</span>
            <span className="kpi-unit">DGY</span>
          </div>
          <div className={`kpi-value ${loading ? 'is-loading' : ''}`}>
            {active ? formatToken(vault.bankDgy, true) : '—'}
            <span>DGY</span>
          </div>
          <p className="kpi-caption">
            {active
              ? `占 DGY 总资产 ${bankShare}% · 合约托管`
              : isConnected
                ? '请切换到 Anvil Local 网络'
                : '存款后由 TokenBank 合约托管'}
          </p>
          <svg className="sparkline sparkline-lime" viewBox="0 0 320 70" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="spark-lime" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a9df46" stopOpacity="0.42" />
                <stop offset="100%" stopColor="#a9df46" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d="M2 58 C28 48, 44 44, 66 50 S104 62, 128 42 S158 22, 184 36 S218 52, 242 30 S280 12, 314 16 L314 70 L2 70 Z" fill="url(#spark-lime)" />
            <path d="M2 58 C28 48, 44 44, 66 50 S104 62, 128 42 S158 22, 184 36 S218 52, 242 30 S280 12, 314 16" fill="none" stroke="#9bd235" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="314" cy="16" r="4" fill="#9bd235" />
          </svg>
        </article>
      </div>
    </section>
  );
}