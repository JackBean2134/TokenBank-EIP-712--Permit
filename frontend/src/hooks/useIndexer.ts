import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { ActivityItem, IndexerHealth, IndexerStats, Paginated, WhitelistStatus } from '../types';

export function useHealth() {
  return useQuery<IndexerHealth>({
    queryKey: ['indexer', 'health'],
    queryFn: api.health,
    refetchInterval: 3_000,
    retry: 1,
  });
}

export function useStats() {
  return useQuery<IndexerStats>({
    queryKey: ['indexer', 'stats'],
    queryFn: api.stats,
    refetchInterval: 5_000,
    retry: 1,
  });
}

export function useActivity(params: {
  limit: number;
  offset: number;
  type?: string;
  user?: string;
}) {
  return useQuery<Paginated<ActivityItem>>({
    queryKey: ['indexer', 'activity', params.limit, params.offset, params.type || '', params.user || ''],
    queryFn: () =>
      api.activity({
        limit: params.limit,
        offset: params.offset,
        type: params.type || undefined,
        user: params.user || undefined,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 2_500,
    retry: 1,
  });
}

export function useWhitelistStatus(buyer?: string) {
  return useQuery<WhitelistStatus>({
    queryKey: ['indexer', 'whitelist', buyer],
    enabled: Boolean(buyer),
    queryFn: () => api.whitelistStatus(buyer as string),
    refetchInterval: 12_000,
    retry: 1,
  });
}