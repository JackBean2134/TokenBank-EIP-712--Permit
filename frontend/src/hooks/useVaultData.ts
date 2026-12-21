import { useQuery } from '@tanstack/react-query';
import { usePublicClient } from 'wagmi';
import type { Address } from 'viem';
import { DGY_ABI } from '../abis/Dgy';
import { TOKEN_BANK_ABI } from '../abis/TokenBank';
import { CHAIN_ID, CONTRACTS } from '../config/contracts';
import { EMPTY_VAULT, type VaultData } from '../types';

interface UseVaultDataOptions {
  address?: Address;
  active: boolean;
}

export function useVaultData({ address, active }: UseVaultDataOptions) {
  const publicClient = usePublicClient({ chainId: CHAIN_ID });

  const query = useQuery<VaultData>({
    queryKey: ['vault', address, active],
    enabled: Boolean(address && active && publicClient),
    refetchInterval: 5_000,
    queryFn: async () => {
      if (!address || !publicClient) return EMPTY_VAULT;
      const [walletDgy, bankDgy, allowance, nonce, ethBalance, totalDeposits] = await Promise.all([
        publicClient.readContract({
          address: CONTRACTS.dgyToken,
          abi: DGY_ABI,
          functionName: 'balanceOf',
          args: [address],
        }),
        publicClient.readContract({
          address: CONTRACTS.tokenBank,
          abi: TOKEN_BANK_ABI,
          functionName: 'balances',
          args: [address],
        }),
        publicClient.readContract({
          address: CONTRACTS.dgyToken,
          abi: DGY_ABI,
          functionName: 'allowance',
          args: [address, CONTRACTS.tokenBank],
        }),
        publicClient.readContract({
          address: CONTRACTS.dgyToken,
          abi: DGY_ABI,
          functionName: 'nonces',
          args: [address],
        }),
        publicClient.getBalance({ address }),
        publicClient.readContract({
          address: CONTRACTS.tokenBank,
          abi: TOKEN_BANK_ABI,
          functionName: 'totalDeposits',
        }),
      ]);
      return {
        walletDgy: walletDgy as bigint,
        bankDgy: bankDgy as bigint,
        allowance: allowance as bigint,
        nonce: nonce as bigint,
        ethBalance,
        totalDeposits: totalDeposits as bigint,
      };
    },
  });

  return {
    vault: query.data ?? EMPTY_VAULT,
    loading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}