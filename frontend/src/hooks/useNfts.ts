import { useQuery } from '@tanstack/react-query';
import { usePublicClient } from 'wagmi';
import { DGY_NFT_ABI } from '../abis/DgyNFT';
import { NFT_MARKET_ABI } from '../abis/NFTMarket';
import { CHAIN_ID, CONTRACTS } from '../config/contracts';
import { api, resolveNftImage } from '../lib/api';
import type { NftItem } from '../types';

const TIERS = ['Emerald', 'Aurora', 'Verdant'];

export function useNfts(active: boolean) {
  const publicClient = usePublicClient({ chainId: CHAIN_ID });

  const query = useQuery<NftItem[]>({
    queryKey: ['nfts', active],
    enabled: Boolean(active && publicClient),
    refetchInterval: 4_000,
    queryFn: async () => {
      if (!publicClient) return [];
      const total = (await publicClient.readContract({
        address: CONTRACTS.dgyNFT,
        abi: DGY_NFT_ABI,
        functionName: 'totalSupply',
      })) as bigint;

      const count = Number(total);
      const ids = Array.from({ length: count }, (_, index) => BigInt(index + 1));

      return Promise.all(
        ids.map(async (id): Promise<NftItem> => {
          const [owner, listing, tokenURI, metadata] = await Promise.all([
            publicClient.readContract({
              address: CONTRACTS.dgyNFT,
              abi: DGY_NFT_ABI,
              functionName: 'ownerOf',
              args: [id],
            }) as Promise<`0x${string}`>,
            publicClient.readContract({
              address: CONTRACTS.nftMarket,
              abi: NFT_MARKET_ABI,
              functionName: 'listings',
              args: [id],
            }) as Promise<readonly [`0x${string}`, bigint, boolean]>,
            publicClient.readContract({
              address: CONTRACTS.dgyNFT,
              abi: DGY_NFT_ABI,
              functionName: 'tokenURI',
              args: [id],
            }) as Promise<string>,
            api.nftMetadata(id).catch(() => null),
          ]);

          const [seller, price, isActive] = listing;
          const tier =
            metadata?.attributes?.find((attribute) => attribute.trait_type === 'Tier')?.value?.toString() ||
            TIERS[(Number(id) - 1) % TIERS.length];

          return {
            id,
            owner,
            seller,
            price,
            active: isActive,
            tokenURI,
            metadata: metadata || {},
            image: resolveNftImage(metadata, id),
            tier,
          };
        }),
      );
    },
  });

  return {
    nfts: query.data ?? [],
    loading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}