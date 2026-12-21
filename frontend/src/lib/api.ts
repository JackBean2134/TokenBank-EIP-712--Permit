import { API_URL } from '../config/contracts';
import type {
  ActivityItem,
  IndexerHealth,
  IndexerStats,
  NftMetadata,
  Paginated,
  TokenTransferItem,
  NftTransferItem,
  WhitelistStatus,
  WhitelistVoucher,
} from '../types';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 0, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10_000);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
      signal: controller.signal,
    });
  } catch {
    window.clearTimeout(timer);
    throw new ApiError('无法连接索引器 API，请确认后端服务（端口 8787）已启动', 0, 'NETWORK_ERROR');
  }
  window.clearTimeout(timer);

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const record = (payload || {}) as { error?: string; message?: string };
    throw new ApiError(record.message || `索引器请求失败（HTTP ${response.status}）`, response.status, record.error || 'API_ERROR');
  }
  return payload as T;
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const api = {
  health(): Promise<IndexerHealth> {
    return request<IndexerHealth>('/api/health');
  },
  stats(): Promise<IndexerStats> {
    return request<IndexerStats>('/api/stats');
  },
  activity(params: { limit?: number; offset?: number; type?: string; user?: string } = {}): Promise<Paginated<ActivityItem>> {
    return request<Paginated<ActivityItem>>(`/api/activity${query(params)}`);
  },
  tokenTransfers(params: { limit?: number; offset?: number; context?: string; address?: string } = {}): Promise<Paginated<TokenTransferItem>> {
    return request<Paginated<TokenTransferItem>>(`/api/token-transfers${query(params)}`);
  },
  nftTransfers(params: { limit?: number; offset?: number; context?: string; address?: string } = {}): Promise<Paginated<NftTransferItem>> {
    return request<Paginated<NftTransferItem>>(`/api/nft-transfers${query(params)}`);
  },
  whitelistStatus(buyer: string): Promise<WhitelistStatus> {
    return request<WhitelistStatus>(`/api/whitelist/status${query({ buyer })}`);
  },
  signWhitelist(buyer: string, tokenId: string): Promise<WhitelistVoucher> {
    return request<WhitelistVoucher>('/api/whitelist/sign', {
      method: 'POST',
      body: JSON.stringify({ buyer, tokenId }),
    });
  },
  nftMetadata(id: bigint | number | string): Promise<NftMetadata> {
    return request<NftMetadata>(`/api/nft/metadata/${id.toString()}`);
  },
};

export function resolveNftImage(metadata: NftMetadata | null | undefined, id: bigint): string {
  const fallback = `/nft/${id.toString()}.svg`;
  const image = metadata?.image;
  if (!image) return fallback;
  if (image.startsWith('/')) return image;
  try {
    const url = new URL(image);
    if ((url.hostname === '127.0.0.1' || url.hostname === 'localhost') && url.pathname.startsWith('/nft/')) {
      return url.pathname;
    }
    return image;
  } catch {
    return fallback;
  }
}