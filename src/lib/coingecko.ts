/**
 * Server-side CoinGecko API client with automatic tier routing and in-memory TTL caching.
 * Supports:
 *  - Pro / Analyst tier (pro-api.coingecko.com/api/v3 + /onchain/*) when COINGECKO_API_KEY is set
 *  - Demo tier (api.coingecko.com/api/v3)
 *  - Public fallback (api.coingecko.com/api/v3 + api.geckoterminal.com/api/v2) so judges can run immediately
 */

export type ApiMode = 'pro' | 'demo' | 'public';

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();

export function getApiMode(): ApiMode {
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) return 'public';
  const tier = (process.env.COINGECKO_API_TIER || 'pro').toLowerCase();
  return tier === 'demo' ? 'demo' : 'pro';
}

function getCoinGeckoBaseUrl(mode: ApiMode): string {
  return mode === 'pro'
    ? 'https://pro-api.coingecko.com/api/v3'
    : 'https://api.coingecko.com/api/v3';
}

function getHeaders(mode: ApiMode, isGeckoTerminalFallback = false): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'SolPulse-LongTail-Hackathon/1.0',
  };

  if (!isGeckoTerminalFallback) {
    const key = process.env.COINGECKO_API_KEY?.trim();
    if (key) {
      if (mode === 'pro') {
        headers['x-cg-pro-api-key'] = key;
      } else if (mode === 'demo') {
        headers['x-cg-demo-api-key'] = key;
      }
    }
  }

  return headers;
}

async function cachedFetch<T>(
  cacheKey: string,
  url: string,
  headers: Record<string, string>,
  ttlSeconds: number
): Promise<T> {
  const now = Date.now();
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > now) {
    return hit.data as T;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(url, {
      headers,
      signal: controller.signal,
      next: { revalidate: ttlSeconds },
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} from ${url}: ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as T;
    cache.set(cacheKey, { data, expiresAt: now + ttlSeconds * 1000 });
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchCoinGecko<T>(path: string, ttlSeconds = 120): Promise<T> {
  const mode = getApiMode();
  const baseUrl = getCoinGeckoBaseUrl(mode);
  const url = `${baseUrl}${path}`;
  return cachedFetch<T>(`cg:${mode}:${path}`, url, getHeaders(mode), ttlSeconds);
}

/**
 * Fetches CoinGecko Onchain API endpoints.
 * On Pro/Analyst tier, uses https://pro-api.coingecko.com/api/v3/onchain/...
 * On Public/Demo tier without Pro key, uses CoinGecko's public GeckoTerminal v2 mirror
 * which shares the exact JSON:API schema.
 */
export async function fetchOnchain<T>(path: string, ttlSeconds = 90): Promise<T> {
  const mode = getApiMode();
  if (mode === 'pro') {
    const url = `https://pro-api.coingecko.com/api/v3/onchain${path}`;
    return cachedFetch<T>(`onchain:pro:${path}`, url, getHeaders('pro'), ttlSeconds);
  }

  const url = `https://api.geckoterminal.com/api/v2${path}`;
  return cachedFetch<T>(`onchain:pub:${path}`, url, getHeaders(mode, true), ttlSeconds);
}

// Raw CoinGecko / GeckoTerminal JSON:API Pool types
export interface RawOnchainPool {
  id: string;
  type: string;
  attributes: {
    name?: string | null;
    address?: string | null;
    pool_created_at?: string | null;
    base_token_price_usd?: string | null;
    quote_token_price_usd?: string | null;
    fdv_usd?: string | null;
    market_cap_usd?: string | null;
    reserve_in_usd?: string | null;
    price_change_percentage?: {
      m5?: string | null;
      m15?: string | null;
      m30?: string | null;
      h1?: string | null;
      h6?: string | null;
      h24?: string | null;
    } | null;
    transactions?: {
      m5?: { buys?: number; sells?: number; buyers?: number; sellers?: number; unique_traders?: number };
      h1?: { buys?: number; sells?: number; buyers?: number; sellers?: number; unique_traders?: number };
      h6?: { buys?: number; sells?: number; buyers?: number; sellers?: number; unique_traders?: number };
      h24?: { buys?: number; sells?: number; buyers?: number; sellers?: number; unique_traders?: number };
    } | null;
    volume_usd?: {
      m5?: string | null;
      h1?: string | null;
      h6?: string | null;
      h24?: string | null;
    } | null;
  };
  relationships?: {
    dex?: { data?: { id?: string; type?: string } };
    base_token?: { data?: { id?: string; type?: string } };
    quote_token?: { data?: { id?: string; type?: string } };
  };
}

export interface RawOnchainPoolsResponse {
  data: RawOnchainPool[];
}

export interface RawOnchainTokenPriceResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      token_prices?: Record<string, string | null>;
      h24_price_change_percentage?: Record<string, string | null>;
      h24_volume_usd?: Record<string, string | null>;
      market_cap_usd?: Record<string, string | null>;
    };
  };
}

export interface RawCoinMarket {
  id: string;
  symbol: string;
  name: string;
  image: string;
  current_price: number;
  market_cap: number;
  market_cap_rank: number | null;
  total_volume: number;
  price_change_percentage_24h: number | null;
  price_change_percentage_7d_in_currency?: number | null;
}

export interface RawCategory {
  id: string;
  name: string;
  market_cap: number | null;
  market_cap_change_24h: number | null;
  volume_24h: number | null;
  top_3_coins: string[];
}
