import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, RefreshCw } from 'lucide-react';
import { ActivityTable } from './components/ActivityTable';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { LogoMark } from './components/LogoMark';
import { NftGallery } from './components/NftGallery';
import { TokenBankPanel } from './components/TokenBankPanel';
import { useToast } from './components/ToastProvider';
import { CHAIN_ID, CONTRACTS } from './config/contracts';
import { useNfts } from './hooks/useNfts';
import { useVaultData } from './hooks/useVaultData';
import { useWalletActions } from './hooks/useWalletActions';
import { describeError } from './lib/errors';
import { shortAddress } from './lib/format';

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-waves" aria-hidden="true">
        <svg viewBox="0 0 1440 190" preserveAspectRatio="none">
          <path d="M0 92 C180 150, 330 40, 540 82 S900 160, 1110 86 S1340 44, 1440 70 L1440 190 L0 190 Z" fill="#dcebc4" opacity="0.7" />
          <path d="M0 118 C210 60, 420 150, 660 112 S1040 54, 1240 108 S1390 140, 1440 118 L1440 190 L0 190 Z" fill="#b7dc7f" opacity="0.75" />
          <path d="M0 142 C260 178, 460 96, 720 132 S1120 182, 1440 128 L1440 190 L0 190 Z" fill="#1d4d36" />
          <path d="M0 164 C300 186, 560 132, 860 158 S1240 182, 1440 150 L1440 190 L0 190 Z" fill="#143626" />
        </svg>
      </div>
      <div className="footer-bar">
        <div className="footer-brand">
          <LogoMark size={34} />
          <div>
            <strong>DGY VAULT</strong>
            <span>EIP-2612 × EIP-712 本地全栈演示</span>
          </div>
        </div>
        <div className="footer-meta">
          <span>Anvil Local · Chain {CHAIN_ID}</span>
          <span>DGY {shortAddress(CONTRACTS.dgyToken)}</span>
          <span>TokenBank {shortAddress(CONTRACTS.tokenBank)}</span>
          <span>NFTMarket {shortAddress(CONTRACTS.nftMarket)}</span>
        </div>
        <div className="footer-copy">Foundry · wagmi · viem · SQLite Indexer · MIT License</div>
      </div>
    </footer>
  );
}

export function App() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const {
    address,
    isConnected,
    chainId,
    active,
    connecting,
    switching,
    connectWallet,
    switchToAnvil,
    disconnectWallet,
  } = useWalletActions();

  const { vault, loading: vaultLoading } = useVaultData({ address, active });
  const { nfts, loading: nftsLoading, isError: nftsError } = useNfts(active);
  const [switchingUi, setSwitchingUi] = useState(false);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vault'] }),
      queryClient.invalidateQueries({ queryKey: ['nfts'] }),
      queryClient.invalidateQueries({ queryKey: ['indexer'] }),
    ]);
  }, [queryClient]);

  const handleConnect = useCallback(async () => {
    try {
      await connectWallet();
    } catch (error) {
      toast.push({ kind: 'error', title: '连接钱包失败', message: describeError(error) });
    }
  }, [connectWallet, toast]);

  const handleSwitch = useCallback(async () => {
    setSwitchingUi(true);
    try {
      await switchToAnvil();
      toast.push({ kind: 'success', title: '网络已切换', message: `当前网络：Anvil Local（Chain ID ${CHAIN_ID}）` });
    } catch (error) {
      toast.push({ kind: 'error', title: '切换网络失败', message: describeError(error) });
    } finally {
      setSwitchingUi(false);
    }
  }, [switchToAnvil, toast]);

  const handleDisconnect = useCallback(() => {
    disconnectWallet();
    toast.push({ kind: 'info', title: '已断开连接', message: '你可以在任意时刻重新连接 MetaMask。' });
  }, [disconnectWallet, toast]);

  const busyConnect = connecting || switching || switchingUi;

  return (
    <div className="app-shell">
      <div className="bg-glow bg-glow-left" aria-hidden="true" />
      <div className="bg-glow bg-glow-right" aria-hidden="true" />
      <svg className="bg-leaf bg-leaf-left" viewBox="0 0 220 420" aria-hidden="true">
        <g fill="none" stroke="#2f7d4d" strokeWidth="1.4" opacity="0.22">
          <path d="M30 420 C50 300, 80 200, 150 90" />
          <path d="M70 300 C40 280, 24 246, 26 210 C62 226, 78 258, 70 300 Z" />
          <path d="M92 240 C124 232, 148 210, 160 176 C124 180, 100 204, 92 240 Z" />
          <path d="M122 170 C100 146, 94 118, 104 86 C130 108, 136 138, 122 170 Z" />
          <path d="M146 110 C170 102, 190 82, 198 54 C170 60, 150 80, 146 110 Z" />
        </g>
      </svg>
      <svg className="bg-leaf bg-leaf-right" viewBox="0 0 220 420" aria-hidden="true">
        <g fill="none" stroke="#7fae3a" strokeWidth="1.4" opacity="0.22">
          <path d="M190 420 C170 300, 140 200, 70 90" />
          <path d="M150 300 C180 280, 196 246, 194 210 C158 226, 142 258, 150 300 Z" />
          <path d="M128 240 C96 232, 72 210, 60 176 C96 180, 120 204, 128 240 Z" />
          <path d="M98 170 C120 146, 126 118, 116 86 C90 108, 84 138, 98 170 Z" />
          <path d="M74 110 C50 102, 30 82, 22 54 C50 60, 70 80, 74 110 Z" />
        </g>
      </svg>

      <div className="page">
        <Header
          address={address}
          isConnected={isConnected}
          active={active}
          chainId={chainId}
          connecting={busyConnect}
          onConnect={() => void handleConnect()}
          onDisconnect={handleDisconnect}
          onSwitch={() => void handleSwitch()}
        />

        <main>
          <Hero vault={vault} loading={vaultLoading} isConnected={isConnected} active={active} />

          {isConnected && !active && (
            <div className="chain-banner" role="alert">
              <div className="chain-banner-text">
                <AlertTriangle size={18} />
                <div>
                  <strong>当前网络不在 Anvil Local（Chain ID {CHAIN_ID}）</strong>
                  <p>MetaMask 当前连接到 Chain ID {chainId ?? '未知'}，请切换网络后查看余额与发起交易。</p>
                </div>
              </div>
              <button type="button" className="chain-banner-btn" onClick={() => void handleSwitch()} disabled={busyConnect}>
                {busyConnect ? <RefreshCw size={15} className="spin" /> : <ArrowRight size={15} />}
                立即切换网络
              </button>
            </div>
          )}

          <div className="workspace-grid">
            <TokenBankPanel
              address={address}
              isConnected={isConnected}
              active={active}
              vault={vault}
              loading={vaultLoading}
              onConnect={() => void handleConnect()}
              onSwitch={() => void handleSwitch()}
              onRefresh={refreshAll}
            />
            <NftGallery
              address={address}
              isConnected={isConnected}
              active={active}
              nfts={nfts}
              loading={nftsLoading}
              isError={nftsError}
              onConnect={() => void handleConnect()}
              onSwitch={() => void handleSwitch()}
              onRefresh={refreshAll}
            />
          </div>

          <ActivityTable address={address} active={active} />
        </main>
      </div>

      <SiteFooter />
    </div>
  );
}