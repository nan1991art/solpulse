import { NextResponse } from 'next/server';
import {
  fetchCoinGecko,
  fetchOnchain,
  getApiMode,
  type RawCategory,
  type RawCoinMarket,
  type RawOnchainPoolsResponse,
} from '@/lib/coingecko';
import {
  analyzePool,
  buildDailyBrief,
  buildDexStats,
  buildNarratives,
  buildSurvivalFunnel,
  mapSolanaLeaders,
  type AnalyzedPool,
  type PulsePayload,
} from '@/lib/analytics';


export async function GET() {
  const apiMode = getApiMode();
  const endpointsUsed = [
    '/onchain/networks/solana/trending_pools',
    '/onchain/networks/solana/new_pools',
    ...(apiMode === 'pro' ? ['/onchain/pools/megafilter?networks=solana&sort=h24_volume_usd_desc'] : []),
    '/coins/categories',
    '/coins/markets?vs_currency=usd&category=solana-ecosystem',
  ];

  const [trendingRes, newPoolsRes, megafilterRes, categoriesRes, marketsRes] = await Promise.allSettled([
    fetchOnchain<RawOnchainPoolsResponse>('/networks/solana/trending_pools?page=1', 90),
    fetchOnchain<RawOnchainPoolsResponse>('/networks/solana/new_pools?page=1', 90),
    apiMode === 'pro'
      ? fetchOnchain<RawOnchainPoolsResponse>('/pools/megafilter?networks=solana&sort=h24_volume_usd_desc&page=1', 90)
      : Promise.resolve({ data: [] } as RawOnchainPoolsResponse),
    fetchCoinGecko<RawCategory[]>('/coins/categories?order=market_cap_desc', 180),
    fetchCoinGecko<RawCoinMarket[]>(
      '/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=15&page=1',
      120
    ),
  ]);

  const seenAddresses = new Set<string>();
  const pools: AnalyzedPool[] = [];

  if (megafilterRes.status === 'fulfilled' && Array.isArray(megafilterRes.value?.data)) {
    for (const raw of megafilterRes.value.data) {
      const analyzed = analyzePool(raw, 'trending');
      if (analyzed && !seenAddresses.has(analyzed.address)) {
        seenAddresses.add(analyzed.address);
        pools.push(analyzed);
      }
    }
  }

  if (trendingRes.status === 'fulfilled' && Array.isArray(trendingRes.value?.data)) {
    for (const raw of trendingRes.value.data) {
      const analyzed = analyzePool(raw, 'trending');
      if (analyzed && !seenAddresses.has(analyzed.address)) {
        seenAddresses.add(analyzed.address);
        pools.push(analyzed);
      }
    }
  }

  if (newPoolsRes.status === 'fulfilled' && Array.isArray(newPoolsRes.value?.data)) {
    for (const raw of newPoolsRes.value.data) {
      const analyzed = analyzePool(raw, 'new');
      if (analyzed && !seenAddresses.has(analyzed.address)) {
        seenAddresses.add(analyzed.address);
        pools.push(analyzed);
      }
    }
  }

  pools.sort((a, b) => b.survivalScore - a.survivalScore || b.liquidityUsd - a.liquidityUsd);

  const categories =
    categoriesRes.status === 'fulfilled' && Array.isArray(categoriesRes.value)
      ? categoriesRes.value
      : [];
  const narratives = buildNarratives(categories);

  const markets =
    marketsRes.status === 'fulfilled' && Array.isArray(marketsRes.value)
      ? marketsRes.value
      : [];
  const solanaLeaders = mapSolanaLeaders(markets);

  const solCoin = markets.find((m) => m.id === 'solana' || m.symbol.toLowerCase() === 'sol');
  const solBenchmark = {
    priceUsd: solCoin?.current_price ?? 0,
    change24h: solCoin?.price_change_percentage_24h ?? 0,
    marketCapUsd: solCoin?.market_cap ?? 0,
    volume24hUsd: solCoin?.total_volume ?? 0,
  };

  // If SOL market endpoint was temporarily rate-limited, infer SOL price from quote_token_price_usd
  if (solBenchmark.priceUsd === 0 && trendingRes.status === 'fulfilled') {
    const sampleWithQuote = trendingRes.value.data.find((p) => p.attributes?.quote_token_price_usd);
    if (sampleWithQuote?.attributes?.quote_token_price_usd) {
      solBenchmark.priceUsd = Number.parseFloat(sampleWithQuote.attributes.quote_token_price_usd) || 0;
    }
  }

  const dexStats = buildDexStats(pools);
  const funnel = buildSurvivalFunnel(pools);

  const survivingPoolsCount = pools.filter(
    (p) => p.liquidityUsd >= 50_000 && p.survivalScore >= 52
  ).length;
  const survivalRatePct =
    pools.length > 0 ? Math.round((survivingPoolsCount / pools.length) * 100) : 0;
  const totalLiquidityUsd = pools.reduce((sum, p) => sum + p.liquidityUsd, 0);
  const totalVolume24hUsd = pools.reduce((sum, p) => sum + p.volume24hUsd, 0);

  const sortedScores = pools.map((p) => p.survivalScore).sort((a, b) => a - b);
  const medianSurvivalScore =
    sortedScores.length > 0
      ? sortedScores[Math.floor(sortedScores.length / 2)]
      : 0;

  const summary: PulsePayload['summary'] = {
    totalPoolsAnalyzed: pools.length,
    survivingPoolsCount,
    survivalRatePct,
    totalLiquidityUsd,
    totalVolume24hUsd,
    medianSurvivalScore,
    topDexBySurvival: dexStats[0]?.dexLabel || 'N/A',
    leadingNarrative: narratives[0]?.shortLabel || 'Solana Core',
  };

  const brief = buildDailyBrief(solBenchmark, summary, pools, narratives, dexStats);

  const payload: PulsePayload = {
    updatedAt: new Date().toISOString(),
    apiMode,
    endpointsUsed,
    solBenchmark,
    summary,
    funnel,
    dexStats,
    pools,
    narratives,
    solanaLeaders,
    brief,
  };

  return NextResponse.json(payload);
}
