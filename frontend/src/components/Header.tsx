import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, Copy, LogOut, Wallet } from 'lucide-react';
import type { Address } from 'viem';
import { CHAIN_ID } from '../config/contracts';
import { copyText, shortAddress } from '../lib/format';
import { LogoMark } from './LogoMark';
import { useToast } from './ToastProvider';

interface HeaderProps {
  address?: Address;
  isConnected: boolean;
  active: boolean;
  chainId?: number;
  connecting: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onSwitch: () => void;
}

export function Header({
  address,
  isConnected,
  active,
  chainId,
  connecting,
  onConnect,
  onDisconnect,
  onSwitch,
}: HeaderProps) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  return (
    <header className="site-header" id="top">
      <a className="brand" href="#top" aria-label="DGY Vault 首页">
        <LogoMark size={40} />
        <span className="brand-word">
          DGY <em>VAULT</em>
        </span>
      </a>

      <nav className="main-nav" aria-label="主导航">
        <a href="#bank" className="is-current">
          资产台
        </a>
        <a href="#market">NFT 市场</a>
        <a href="#records">记录</a>
      </nav>

      <div className="header-actions">
        <span className={`network-pill ${active ? '' : isConnected ? 'is-warn' : ''}`}>
          <span className="network-dot" />
          {active || !isConnected ? `ANVIL · ${CHAIN_ID}` : `CHAIN · ${chainId ?? '—'}`}
        </span>

        {!isConnected ? (
          <button type="button" className="connect-btn" onClick={onConnect} disabled={connecting}>
            {connecting ? (
              <>
                <span className="btn-spinner" /> 连接中…
              </>
            ) : (
              <>
                <Wallet size={17} />
                连接 MetaMask
                <ChevronDown size={15} />
              </>
            )}
          </button>
        ) : (
          <div className="wallet-wrap" ref={menuRef}>
            <button type="button" className="wallet-chip" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
              <span className="wallet-avatar">
                <span />
              </span>
              <span className="wallet-chip-text">
                <small>METAMASK</small>
                <strong>{shortAddress(address)}</strong>
              </span>
              <ChevronDown size={15} className={open ? 'is-open' : ''} />
            </button>
            {open && (
              <div className="wallet-menu">
                <div className="wallet-menu-head">
                  <span className="wallet-avatar wallet-avatar-lg">
                    <span />
                  </span>
                  <div>
                    <strong>{shortAddress(address)}</strong>
                    <small>Anvil Local · Chain {CHAIN_ID}</small>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (address && (await copyText(address))) {
                      toast.push({ kind: 'success', title: '地址已复制', message: address });
                    }
                    setOpen(false);
                  }}
                >
                  <Copy size={14} /> 复制地址
                </button>
                {!active && (
                  <button type="button" onClick={() => { onSwitch(); setOpen(false); }}>
                    <AlertTriangle size={14} /> 切换到 Anvil Local
                  </button>
                )}
                <button
                  type="button"
                  className="is-danger"
                  onClick={() => {
                    onDisconnect();
                    setOpen(false);
                  }}
                >
                  <LogOut size={14} /> 断开连接
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}