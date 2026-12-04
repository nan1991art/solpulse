import type { RawCategory, RawCoinMarket, RawOnchainPool } from './coingecko';

export type SurvivalVerdict = 'THRIVING' | 'DEVELOPING' | 'FRAGILE' | 'HIGH_RISK';

export interface AnalyzedPool {
  id: string;
  address: string;
  name: string;
  baseTokenAddress: string;
  dex: string;
  dexLabel: string;
  source: 'trending' | 'new';
  createdAt: string | null;
  ageHours: number | null;
  priceUsd: number;
  fdvUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
  volume24hUsd: number;
  priceChange1h: number;
  priceChange6h: number;
  priceChange24h: number;
  buys24h: number;
  sells24h: number;
  buyPressurePct: number;
  uniqueTraders24h: number;
  liquidityToFdvPct: number;
  turnoverRatio: number;
  survivalScore: number;
  verdict: SurvivalVerdict;
  riskFlags: string[];
  signalNote: string;
}

export interface DexSurvivalStat {
  dex: string;
  dexLabel: string;
  poolCount: number;
  survivingCount: number;
  survivalRatePct: number;
  avgSurvivalScore: number;
  totalLiquidityUsd: number;
  totalVolume24hUsd: number;
}

export interface SurvivalFunnelStep {
  label: string;
  sublabel: string;
  count: number;
  pct: number;
}

export interface NarrativeSector {
  id: string;
  name: string;
  shortLabel: string;
  marketCapUsd: number;
  marketCapChange24h: number;
  volume24hUsd: number;
  volumeIntensityPct: number;
  momentumLabel: 'INFLOW' | 'STEADY' | 'ROTATING_OUT';
  topCoins: string[];
}

export interface SolPulseBrief {
  generatedAt: string;
  headline: string;
  xThread: string[];
  markdownReport: string;
}

export interface PulsePayload {
  updatedAt: string;
  apiMode: 'pro' | 'demo' | 'public';
  endpointsUsed: string[];
  solBenchmark: {
    priceUsd: number;
    change24h: number;
    marketCapUsd: number;
    volume24hUsd: number;
  };
  summary: {
    totalPoolsAnalyzed: number;
    survivingPoolsCount: number;
    survivalRatePct: number;
    totalLiquidityUsd: number;
    totalVolume24hUsd: number;
    medianSurvivalScore: number;
    topDexBySurvival: string;
    leadingNarrative: string;
  };
  funnel: SurvivalFunnelStep[];
  dexStats: DexSurvivalStat[];
  pools: AnalyzedPool[];
  narratives: NarrativeSector[];
  solanaLeaders: {
    id: string;
    symbol: string;
    name: string;
    priceUsd: number;
    change24h: number;
    marketCapUsd: number;
    volume24hUsd: number;
  }[];
  brief: SolPulseBrief;
}

const DEX_LABELS: Record<string, string> = {
  raydium: 'Raydium',
  'raydium-clmm': 'Raydium CLMM',
  'raydium-cp': 'Raydium CP',
  pumpswap: 'PumpSwap',
  'pump-fun': 'Pump.fun',
  meteora: 'Meteora',
  'meteora-damm-v2': 'Meteora DAMM v2',
  orca: 'Orca',
  'orca-whirlpool': 'Orca Whirlpool',
  phoenix: 'Phoenix',
  lifinity: 'Lifinity',
  'humidifi': 'HumidiFi',
  launchlab: 'Raydium LaunchLab',
};

function num(val: string | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  const parsed = typeof val === 'number' ? val : Number.parseFloat(val);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDexLabel(dexId: string): string {
  const lower = dexId.toLowerCase();
  if (DEX_LABELS[lower]) return DEX_LABELS[lower];
  return lower
    .split(/[-_]/)
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

function stripNetworkPrefix(id: string | undefined): string {
  if (!id) return '';
  return id.startsWith('solana_') ? id.slice('solana_'.length) : id;
}

export function analyzePool(raw: RawOnchainPool, source: 'trending' | 'new'): AnalyzedPool | null {
  const attr = raw.attributes;
  if (!attr || !attr.name || !attr.address) {
    return null;
  }

  const dex = raw.relationships?.dex?.data?.id || 'unknown';
  const baseTokenAddress = stripNetworkPrefix(raw.relationships?.base_token?.data?.id);
  const priceUsd = num(attr.base_token_price_usd);
  const fdvUsd = num(attr.fdv_usd);
  const marketCapUsd = num(attr.market_cap_usd) || fdvUsd;
  const liquidityUsd = num(attr.reserve_in_usd);
  const volume24hUsd = num(attr.volume_usd?.h24);
  const priceChange1h = num(attr.price_change_percentage?.h1);
  const priceChange6h = num(attr.price_change_percentage?.h6);
  const priceChange24h = num(attr.price_change_percentage?.h24);

  const tx24 = attr.transactions?.h24;
  const buys24h = tx24?.buys ?? 0;
  const sells24h = tx24?.sells ?? 0;
  const totalTx = buys24h + sells24h;
  const buyPressurePct = totalTx > 0 ? Math.round((buys24h / totalTx) * 1000) / 10 : 50;
  const uniqueTraders24h = tx24?.unique_traders ?? (tx24?.buyers ?? 0) + (tx24?.sellers ?? 0);

  const createdAt = attr.pool_created_at ?? null;
  const ageHours = createdAt
    ? Math.max(0, (Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60))
    : null;

  const liquidityToFdvPct = fdvUsd > 0 ? Math.min(100, (liquidityUsd / fdvUsd) * 100) : 0;
  const turnoverRatio = liquidityUsd > 0 ? volume24hUsd / liquidityUsd : 0;

  // Transparent 5-factor Survival Score (0-100)
  let score = 0;

  // 1. Liquidity Depth (up to 30 pts)
  if (liquidityUsd >= 500_000) score += 30;
  else if (liquidityUsd >= 150_000) score += 24;
  else if (liquidityUsd >= 50_000) score += 18;
  else if (liquidityUsd >= 15_000) score += 10;
  else if (liquidityUsd >= 5_000) score += 5;

  // 2. Organic Orderflow & Trader Breadth (up to 25 pts)
  if (uniqueTraders24h >= 500) score += 15;
  else if (uniqueTraders24h >= 150) score += 11;
  else if (uniqueTraders24h >= 40) score += 7;
  else if (uniqueTraders24h >= 10) score += 3;

  if (buyPressurePct >= 42 && buyPressurePct <= 68 && totalTx >= 20) score += 10;
  else if (buyPressurePct >= 35 && buyPressurePct <= 75 && totalTx >= 10) score += 6;
  else if (totalTx >= 5) score += 2;

  // 3. Longevity / Survival Age (up to 20 pts)
  if (ageHours !== null) {
    if (ageHours >= 720) score += 20; // > 30 days
    else if (ageHours >= 168) score += 15; // > 7 days
    else if (ageHours >= 48) score += 10; // > 2 days
    else if (ageHours >= 12) score += 5;
    else score += 2;
  } else {
    score += 5;
  }

  // 4. Liquidity-to-FDV Backing (up to 15 pts)
  if (liquidityToFdvPct >= 10) score += 15;
  else if (liquidityToFdvPct >= 4) score += 11;
  else if (liquidityToFdvPct >= 1.5) score += 6;
  else if (liquidityToFdvPct >= 0.5) score += 3;

  // 5. Healthy Turnover without Extreme Blow-Off (up to 10 pts)
  if (turnoverRatio >= 0.3 && turnoverRatio <= 12) score += 10;
  else if (turnoverRatio > 12 && turnoverRatio <= 30) score += 6;
  else if (turnoverRatio > 0.05) score += 4;

  const survivalScore = Math.max(0, Math.min(100, Math.round(score)));

  const riskFlags: string[] = [];
  if (liquidityUsd < 25_000) riskFlags.push('Thin liquidity (<$25k)');
  if (fdvUsd > 0 && liquidityToFdvPct < 1.0) riskFlags.push('Low liq/FDV backing (<1%)');
  if (totalTx >= 10 && buyPressurePct < 35) riskFlags.push('Heavy sell imbalance');
  if (ageHours !== null && ageHours < 24) riskFlags.push('Fresh launch (<24h)');
  if (turnoverRatio > 25) riskFlags.push('Hyper-speculative churn');
  if (priceChange24h < -35) riskFlags.push('Sharp 24h drawdown');

  let verdict: SurvivalVerdict = 'HIGH_RISK';
  if (survivalScore >= 72) verdict = 'THRIVING';
  else if (survivalScore >= 52) verdict = 'DEVELOPING';
  else if (survivalScore >= 32) verdict = 'FRAGILE';

  let signalNote = 'Balanced onchain liquidity and active participation.';
  if (verdict === 'THRIVING' && priceChange24h > 10) {
    signalNote = 'Strong liquidity depth with sustained upside momentum.';
  } else if (verdict === 'THRIVING') {
    signalNote = 'Established Solana pool retaining deep liquidity.';
  } else if (riskFlags.includes('Thin liquidity (<$25k)')) {
    signalNote = 'High slippage risk; pool has not yet established durable depth.';
  } else if (riskFlags.includes('Heavy sell imbalance')) {
    signalNote = 'Distribution pressure exceeds organic buy demand over 24h.';
  } else if (riskFlags.includes('Fresh launch (<24h)')) {
    signalNote = 'Early discovery phase — monitor 72h liquidity retention.';
  }

  return {
    id: raw.id,
    address: attr.address,
    name: attr.name,
    baseTokenAddress,
    dex,
    dexLabel: formatDexLabel(dex),
    source,
    createdAt,
    ageHours: ageHours !== null ? Math.round(ageHours * 10) / 10 : null,
    priceUsd,
    fdvUsd,
    marketCapUsd,
    liquidityUsd,
    volume24hUsd,
    priceChange1h,
    priceChange6h,
    priceChange24h,
    buys24h,
    sells24h,
    buyPressurePct,
    uniqueTraders24h,
    liquidityToFdvPct: Math.round(liquidityToFdvPct * 100) / 100,
    turnoverRatio: Math.round(turnoverRatio * 100) / 100,
    survivalScore,
    verdict,
    riskFlags,
    signalNote,
  };
}

export function buildDexStats(pools: AnalyzedPool[]): DexSurvivalStat[] {
  const byDex = new Map<string, AnalyzedPool[]>();
  for (const pool of pools) {
    const existing = byDex.get(pool.dex) || [];
    existing.push(pool);
    byDex.set(pool.dex, existing);
  }

  const stats: DexSurvivalStat[] = [];
  for (const [dex, list] of byDex.entries()) {
    const survivingCount = list.filter((p) => p.liquidityUsd >= 50_000 && p.survivalScore >= 52).length;
    const totalLiquidityUsd = list.reduce((sum, p) => sum + p.liquidityUsd, 0);
    const totalVolume24hUsd = list.reduce((sum, p) => sum + p.volume24hUsd, 0);
    const avgSurvivalScore = Math.round(list.reduce((sum, p) => sum + p.survivalScore, 0) / list.length);

    stats.push({
      dex,
      dexLabel: list[0].dexLabel,
      poolCount: list.length,
      survivingCount,
      survivalRatePct: Math.round((survivingCount / list.length) * 100),
      avgSurvivalScore,
      totalLiquidityUsd,
      totalVolume24hUsd,
    });
  }

  return stats.sort((a, b) => b.totalLiquidityUsd - a.totalLiquidityUsd);
}

export function buildSurvivalFunnel(pools: AnalyzedPool[]): SurvivalFunnelStep[] {
  const total = Math.max(1, pools.length);
  const activeTrading = pools.filter((p) => p.volume24hUsd >= 10_000).length;
  const liquid = pools.filter((p) => p.liquidityUsd >= 50_000).length;
  const durable = pools.filter((p) => p.liquidityUsd >= 50_000 && p.survivalScore >= 52).length;
  const thriving = pools.filter((p) => p.verdict === 'THRIVING').length;

  return [
    {
      label: 'Tracked Solana Pools',
      sublabel: 'Trending + new pools indexed via CoinGecko Onchain',
      count: pools.length,
      pct: 100,
    },
    {
      label: 'Active Volume (≥$10k/24h)',
      sublabel: 'Sustained two-sided onchain orderflow',
      count: activeTrading,
      pct: Math.round((activeTrading / total) * 100),
    },
    {
      label: 'Real Liquidity (≥$50k)',
      sublabel: 'Sufficient depth to avoid severe slippage',
      count: liquid,
      pct: Math.round((liquid / total) * 100),
    },
    {
      label: 'Durable Survivors (Score ≥52)',
      sublabel: 'Healthy depth, trader breadth & backing',
      count: durable,
      pct: Math.round((durable / total) * 100),
    },
    {
      label: 'Institutional Grade (Score ≥72)',
      sublabel: 'Deep, proven long-tail leaders',
      count: thriving,
      pct: Math.round((thriving / total) * 100),
    },
  ];
}

const TARGET_NARRATIVES: { match: (c: RawCategory) => boolean; shortLabel: string }[] = [
  { match: (c) => c.id === 'solana-ecosystem', shortLabel: 'Solana Core' },
  { match: (c) => c.id === 'artificial-intelligence' || c.id === 'ai-agents', shortLabel: 'AI & Agents' },
  { match: (c) => c.id === 'depin', shortLabel: 'DePIN' },
  { match: (c) => c.id === 'real-world-assets-rwa' || c.id === 'tokenized-stock', shortLabel: 'RWA & Stocks' },
  { match: (c) => c.id === 'solana-meme-coins' || c.id === 'meme-token', shortLabel: 'Solana Memes' },
  { match: (c) => c.id === 'decentralized-finance-defi', shortLabel: 'DeFi' },
];

export function buildNarratives(categories: RawCategory[]): NarrativeSector[] {
  const picked: NarrativeSector[] = [];
  const usedIds = new Set<string>();

  for (const target of TARGET_NARRATIVES) {
    const found = categories.find((c) => !usedIds.has(c.id) && target.match(c) && (c.market_cap ?? 0) > 0);
    if (found) {
      usedIds.add(found.id);
      const mcap = found.market_cap ?? 0;
      const vol = found.volume_24h ?? 0;
      const chg = found.market_cap_change_24h ?? 0;
      const intensity = mcap > 0 ? Math.round((vol / mcap) * 1000) / 10 : 0;

      picked.push({
        id: found.id,
        name: found.name,
        shortLabel: target.shortLabel,
        marketCapUsd: mcap,
        marketCapChange24h: Math.round(chg * 100) / 100,
        volume24hUsd: vol,
        volumeIntensityPct: intensity,
        momentumLabel: chg >= 1.5 ? 'INFLOW' : chg <= -1.5 ? 'ROTATING_OUT' : 'STEADY',
        topCoins: found.top_3_coins || [],
      });
    }
  }

  return picked.sort((a, b) => b.marketCapChange24h - a.marketCapChange24h);
}

export function formatCompactUsd(value: number): string {
  if (!Number.isFinite(value)) return '$0';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

export function buildDailyBrief(
  solBenchmark: PulsePayload['solBenchmark'],
  summary: PulsePayload['summary'],
  pools: AnalyzedPool[],
  narratives: NarrativeSector[],
  dexStats: DexSurvivalStat[]
): SolPulseBrief {
  const generatedAt = new Date().toISOString();
  const topSurviving = [...pools].sort((a, b) => b.survivalScore - a.survivalScore).slice(0, 3);
  const topFragile = pools.filter((p) => p.verdict === 'HIGH_RISK' || p.verdict === 'FRAGILE').slice(0, 2);
  const topNarrative = narratives[0];
  const laggingNarrative = narratives[narratives.length - 1];
  const topDex = dexStats[0];

  const solDir = solBenchmark.change24h >= 0 ? `+${solBenchmark.change24h.toFixed(2)}%` : `${solBenchmark.change24h.toFixed(2)}%`;
  const headline = `Solana Long-Tail Pulse: ${summary.survivalRatePct}% Pool Survival Rate as ${topNarrative?.shortLabel || 'Solana Core'} Leads Rotation`;

  const xThread = [
    `1/ ${headline}\n\nSOL is trading at $${solBenchmark.priceUsd.toFixed(2)} (${solDir} 24h). Across ${summary.totalPoolsAnalyzed} live Solana pools tracked via @coingecko API, only ${summary.survivingPoolsCount} (${summary.survivalRatePct}%) maintain ≥$50K liquidity and healthy orderflow.\n\nData by Coingecko API`,
    `2/ Highest-Conviction Surviving Pools on Solana right now:\n${topSurviving
      .map(
        (p, i) =>
          `${i + 1}. ${p.name} (${p.dexLabel}) — Score ${p.survivalScore}/100 | Liq ${formatCompactUsd(p.liquidityUsd)} | 24h Vol ${formatCompactUsd(p.volume24hUsd)}`
      )
      .join('\n')}`,
    `3/ DEX Liquidity Concentration:\n${topDex ? `${topDex.dexLabel} leads tracked depth with ${formatCompactUsd(topDex.totalLiquidityUsd)} across ${topDex.poolCount} pools (${topDex.survivalRatePct}% survival rate).` : 'Liquidity remains distributed across Solana AMMs.'}\n\nMedian Survival Score across active pools: ${summary.medianSurvivalScore}/100.`,
    `4/ Narrative Rotation Radar:\n• Leading: ${topNarrative ? `${topNarrative.shortLabel} (${topNarrative.marketCapChange24h >= 0 ? '+' : ''}${topNarrative.marketCapChange24h.toFixed(2)}% 24h)` : 'N/A'}\n• Lagging: ${laggingNarrative ? `${laggingNarrative.shortLabel} (${laggingNarrative.marketCapChange24h >= 0 ? '+' : ''}${laggingNarrative.marketCapChange24h.toFixed(2)}% 24h)` : 'N/A'}\n\nFull live terminal & Solana wallet X-Ray on SolPulse.`,
  ];

  const markdownReport = `# ${headline}

> Generated ${new Date(generatedAt).toUTCString()} · **Data by Coingecko API**

## Executive Snapshot
- **SOL Benchmark**: $${solBenchmark.priceUsd.toFixed(2)} (${solDir} 24h) · 24h Volume ${formatCompactUsd(solBenchmark.volume24hUsd)}
- **Long-Tail Survival Rate**: **${summary.survivalRatePct}%** (${summary.survivingPoolsCount}/${summary.totalPoolsAnalyzed} pools ≥ $50K liquidity & score ≥ 52)
- **Tracked Pool Liquidity**: ${formatCompactUsd(summary.totalLiquidityUsd)}
- **Leading Narrative**: ${topNarrative ? `${topNarrative.name} (${topNarrative.marketCapChange24h >= 0 ? '+' : ''}${topNarrative.marketCapChange24h.toFixed(2)}%)` : 'N/A'}

## Top Surviving Solana Pools
| Pool | DEX | Survival Score | Liquidity | 24h Volume | Buy Pressure |
| --- | --- | --- | --- | --- | --- |
${topSurviving
  .map(
    (p) =>
      `| ${p.name} | ${p.dexLabel} | **${p.survivalScore}/100** (${p.verdict}) | ${formatCompactUsd(p.liquidityUsd)} | ${formatCompactUsd(p.volume24hUsd)} | ${p.buyPressurePct}% |`
  )
  .join('\n')}

## Fragility Watchlist
${
  topFragile.length > 0
    ? topFragile
        .map(
          (p) =>
            `- **${p.name}** (${p.dexLabel}): Score ${p.survivalScore}/100 — ${p.riskFlags.join(', ') || p.signalNote}`
        )
        .join('\n')
    : '- No severe fragility anomalies detected in the current sample.'
}

---
*Data by Coingecko API · Built with SolPulse for the Superteam × CoinGecko Long Tail Hackathon*
`;

  return {
    generatedAt,
    headline,
    xThread,
    markdownReport,
  };
}

export function mapSolanaLeaders(markets: RawCoinMarket[]) {
  return markets.slice(0, 10).map((m) => ({
    id: m.id,
    symbol: m.symbol.toUpperCase(),
    name: m.name,
    priceUsd: m.current_price ?? 0,
    change24h: m.price_change_percentage_24h ?? 0,
    marketCapUsd: m.market_cap ?? 0,
    volume24hUsd: m.total_volume ?? 0,
  }));
}
