import { useCallback } from 'react';
import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi';
import { CHAIN_ID } from '../config/contracts';

export function useWalletActions() {
  const { address, isConnected, chainId } = useAccount();
  const { connectors, connectAsync, isPending: connecting } = useConnect();
  const { switchChainAsync, isPending: switching } = useSwitchChain();
  const { disconnect } = useDisconnect();

  const active = isConnected && chainId === CHAIN_ID;

  const switchToAnvil = useCallback(async () => {
    await switchChainAsync({ chainId: CHAIN_ID });
  }, [switchChainAsync]);

  const connectWallet = useCallback(async () => {
    const connector = connectors.find((item) => /metamask/i.test(item.name)) ?? connectors[0];
    if (!connector) throw new Error('未检测到 MetaMask，请先安装 MetaMask 浏览器扩展。');
    await connectAsync({ connector });
    try {
      await switchChainAsync({ chainId: CHAIN_ID });
    } catch {
      // 网络切换失败时由 App 的错误横幅引导用户手动切换
    }
  }, [connectAsync, connectors, switchChainAsync]);

  return {
    address,
    isConnected,
    chainId,
    active,
    connectors,
    connecting,
    switching,
    connectWallet,
    switchToAnvil,
    disconnectWallet: () => disconnect(),
  };
}