'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  RefreshCw,
  Search,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import type { AnalyzedPool, PulsePayload, SurvivalVerdict } from '@/lib/analytics';
import type { WalletXRayPayload } from '@/app/api/wallet/route';

type TabKey = 'survival' | 'narratives' | 'wallet' | 'brief';

interface PhantomProvider {
  isPhantom?: boolean;
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
}

declare global {
  interface Window {
    solana?: PhantomProvider;
  }
}

const SAMPLE_WALLETS = [
  { label: 'Major Solana Vault', address: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM' },
  { label: 'Active DeFi Wallet', address: 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg' },
];

function fmtUsd(value: number): string {
  if (!Number.isFinite(value)) return '$0.00';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `$${value.toFixed(2)}`;
  if (abs >= 0.0001) return `$${value.toFixed(4)}`;
  if (abs === 0) return '$0.00';
  return `$${value.toExponential(2)}`;
}

function fmtPct(value: number): string {
  if (!Number.isFinite(value)) return '0.0%';
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(1)}%`;
}

function fmtAge(hours: number | null): string {
  if (hours === null) return '—';
  if (hours < 24) return `${Math.max(1, Math.round(hours))}h`;
  const days = Math.round(hours / 24);
  if (days < 60) return `${days}d`;
  return `${Math.round(days / 30)}mo`;
}

function verdictClass(verdict: SurvivalVerdict): string {
  switch (verdict) {
    case 'THRIVING':
      return 'badge badge-thriving';
    case 'DEVELOPING':
      return 'badge badge-developing';
    case 'FRAGILE':
      return 'badge badge-fragile';
    default:
      return 'badge badge-risk';
  }
}

export default function SolPulseTerminal() {
  const [activeTab, setActiveTab] = useState<TabKey>('survival');
  const [pulse, setPulse] = useState<PulsePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Pool table state
  const [searchQuery, setSearchQuery] = useState('');
  const [verdictFilter, setVerdictFilter] = useState<'ALL' | SurvivalVerdict>('ALL');
  const [dexFilter, setDexFilter] = useState<string>('ALL');
  const [selectedPool, setSelectedPool] = useState<AnalyzedPool | null>(null);

  // Wallet X-Ray state
  const [walletInput, setWalletInput] = useState('');
  const [walletData, setWalletData] = useState<WalletXRayPayload | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);

  // Copy feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadPulse = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/pulse', { cache: 'no-store' });
      if (!res.ok) throw new Error(`API returned ${res.status}`);
      const data = (await res.json()) as PulsePayload;
      setPulse(data);
      if (data.pools.length > 0) {
        setSelectedPool((prev) => prev ?? data.pools[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Solana market pulse');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPulse();
  }, [loadPulse]);

  const inspectWallet = useCallback(async (address: string) => {
    const clean = address.trim();
    if (!clean) return;
    setWalletInput(clean);
    setWalletLoading(true);
    setWalletError(null);
    try {
      const res = await fetch(`/api/wallet?address=${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Wallet lookup failed (${res.status})`);
      setWalletData(data as WalletXRayPayload);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Wallet lookup failed');
      setWalletData(null);
    } finally {
      setWalletLoading(false);
    }
  }, []);

  const connectPhantom = useCallback(async () => {
    if (typeof window === 'undefined' || !window.solana) {
      setWalletError('No Solana browser wallet detected (Phantom/Solflare). Paste any Solana address below instead.');
      return;
    }
    try {
      const resp = await window.solana.connect();
      const addr = resp.publicKey.toString();
      await inspectWallet(addr);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Wallet connection cancelled');
    }
  }, [inspectWallet]);

  const copyText = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }, []);

  const downloadMarkdown = useCallback(() => {
    if (!pulse) return;
    const blob = new Blob([pulse.brief.markdownReport], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solpulse-brief-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [pulse]);

  const filteredPools = useMemo(() => {
    if (!pulse) return [];
    const q = searchQuery.trim().toLowerCase();
    return pulse.pools.filter((p) => {
      if (verdictFilter !== 'ALL' && p.verdict !== verdictFilter) return false;
      if (dexFilter !== 'ALL' && p.dex !== dexFilter) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.dexLabel.toLowerCase().includes(q) && !p.address.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [pulse, searchQuery, verdictFilter, dexFilter]);

  const maxDexLiq = useMemo(() => {
    if (!pulse || pulse.dexStats.length === 0) return 1;
    return Math.max(1, ...pulse.dexStats.map((d) => d.totalLiquidityUsd));
  }, [pulse]);

  return (
    <>
      <header className="masthead">
        <div className="masthead-inner">
          <div className="brand">
            <span className="brand-mark">SolPulse</span>
            <span className="brand-tagline">Solana Long-Tail Survival &amp; Narrative Intelligence</span>
          </div>

          <div className="masthead-right">
            {pulse && pulse.solBenchmark.priceUsd > 0 && (
              <div className="sol-ticker mono">
                <span className="sol-ticker-label">SOL</span>
                <span>{fmtUsd(pulse.solBenchmark.priceUsd)}</span>
                <span className={pulse.solBenchmark.change24h >= 0 ? 'pos' : 'neg'}>
                  {fmtPct(pulse.solBenchmark.change24h)}
                </span>
              </div>
            )}

            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noopener noreferrer"
              className="attribution-link"
              id="coingecko-attribution-header"
            >
              Data by Coingecko API
              <ExternalLink size={12} />
            </a>

            <button
              type="button"
              className="btn"
              onClick={loadPulse}
              disabled={loading}
              id="refresh-pulse-btn"
            >
              <RefreshCw size={14} />
              {loading ? 'Syncing…' : 'Refresh'}
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        <section className="hero-header">
          <div>
            <h1 className="hero-title">Solana Long-Tail Market Intelligence</h1>
            <p className="hero-subtitle">
              Measuring which newly launched and trending Solana pools retain real liquidity, where
              ecosystem narratives rotate, and how any Solana wallet is exposed to the long tail.
            </p>
          </div>
          {pulse && (
            <div className="meta-stamp mono">
              <div>Mode: {pulse.apiMode.toUpperCase()} API</div>
              <div>Updated: {new Date(pulse.updatedAt).toLocaleTimeString()}</div>
            </div>
          )}
        </section>

        <nav className="nav-tabs" aria-label="SolPulse Views">
          <button
            type="button"
            id="tab-survival"
            className={`nav-tab ${activeTab === 'survival' ? 'active' : ''}`}
            onClick={() => setActiveTab('survival')}
          >
            <Activity size={15} />
            Pool Survival Lab
          </button>
          <button
            type="button"
            id="tab-narratives"
            className={`nav-tab ${activeTab === 'narratives' ? 'active' : ''}`}
            onClick={() => setActiveTab('narratives')}
          >
            <BarChart3 size={15} />
            Narrative Rotation
          </button>
          <button
            type="button"
            id="tab-wallet"
            className={`nav-tab ${activeTab === 'wallet' ? 'active' : ''}`}
            onClick={() => setActiveTab('wallet')}
          >
            <Wallet size={15} />
            Solana Wallet X-Ray
          </button>
          <button
            type="button"
            id="tab-brief"
            className={`nav-tab ${activeTab === 'brief' ? 'active' : ''}`}
            onClick={() => setActiveTab('brief')}
          >
            <FileText size={15} />
            Daily Brief Studio
          </button>
        </nav>

        {error && <div className="error-banner">Live sync warning: {error}</div>}

        {loading && !pulse ? (
          <div className="loading-state">
            Querying live Solana onchain pools and ecosystem sectors via CoinGecko API…
          </div>
        ) : null}

        {/* TAB 1: POOL SURVIVAL LAB */}
        {pulse && activeTab === 'survival' && (
          <>
            <section className="kpi-grid" aria-label="Key Metrics">
              <div className="kpi-card">
                <div className="kpi-label">Long-Tail Survival Rate</div>
                <div className="kpi-value mono">{pulse.summary.survivalRatePct}%</div>
                <div className="kpi-sub">
                  {pulse.summary.survivingPoolsCount} of {pulse.summary.totalPoolsAnalyzed} pools ≥ $50K liq
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Tracked Pool Liquidity</div>
                <div className="kpi-value mono">{fmtUsd(pulse.summary.totalLiquidityUsd)}</div>
                <div className="kpi-sub">24h Vol: {fmtUsd(pulse.summary.totalVolume24hUsd)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Median Survival Score</div>
                <div className="kpi-value mono">{pulse.summary.medianSurvivalScore} / 100</div>
                <div className="kpi-sub">5-factor liquidity &amp; orderflow model</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Leading DEX by Depth</div>
                <div className="kpi-value">{pulse.summary.topDexBySurvival}</div>
                <div className="kpi-sub">Top narrative: {pulse.summary.leadingNarrative}</div>
              </div>
            </section>

            <section className="two-col">
              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h2 className="panel-title">Solana Pool Survival Funnel</h2>
                    <p className="panel-desc">
                      Attrition from newly indexed &amp; trending Solana pools to institutional-grade depth
                    </p>
                  </div>
                </div>
                <div className="funnel-list">
                  {pulse.funnel.map((step, idx) => (
                    <div key={step.label} className="funnel-row">
                      <div className="funnel-meta">
                        <div>
                          <span className="funnel-label">{step.label}</span>
                          <div className="funnel-sub">{step.sublabel}</div>
                        </div>
                        <span className="mono">
                          <strong>{step.count}</strong> ({step.pct}%)
                        </span>
                      </div>
                      <div className="bar-track">
                        <div
                          className={`bar-fill ${idx >= 3 ? 'emerald' : ''}`}
                          style={{ width: `${Math.max(4, step.pct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h2 className="panel-title">Survival &amp; Depth by Solana DEX</h2>
                    <p className="panel-desc">
                      Comparing liquidity concentration and survival rate across venues
                    </p>
                  </div>
                </div>
                <div className="dex-list">
                  {pulse.dexStats.slice(0, 7).map((dex) => (
                    <div key={dex.dex} className="dex-row">
                      <div className="dex-name" title={dex.dexLabel}>
                        {dex.dexLabel}
                      </div>
                      <div>
                        <div className="dex-metrics mono">
                          <span>{dex.poolCount} pools</span>
                          <span>Score {dex.avgSurvivalScore}</span>
                          <span>{dex.survivalRatePct}% survive</span>
                        </div>
                        <div className="bar-track">
                          <div
                            className="bar-fill emerald"
                            style={{ width: `${Math.max(5, Math.round((dex.totalLiquidityUsd / maxDexLiq) * 100))}%` }}
                          />
                        </div>
                      </div>
                      <div className="mono" style={{ textAlign: 'right', fontWeight: 600 }}>
                        {fmtUsd(dex.totalLiquidityUsd)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Live Solana Pool Intelligence Table</h2>
                  <p className="panel-desc">
                    Click any pool row to inspect its 5-factor breakdown, risk flags, and Solana Explorer links
                  </p>
                </div>
              </div>

              <div className="table-controls">
                <div className="filter-group">
                  <div style={{ position: 'relative' }}>
                    <Search
                      size={14}
                      style={{ position: 'absolute', left: 10, top: 10, color: 'var(--ink-muted)' }}
                    />
                    <input
                      id="pool-search-input"
                      type="text"
                      className="input"
                      style={{ paddingLeft: 30, minWidth: 210 }}
                      placeholder="Filter token, DEX, or address…"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <select
                    id="verdict-filter"
                    className="select"
                    value={verdictFilter}
                    onChange={(e) => setVerdictFilter(e.target.value as 'ALL' | SurvivalVerdict)}
                  >
                    <option value="ALL">All Verdicts</option>
                    <option value="THRIVING">Thriving (≥72)</option>
                    <option value="DEVELOPING">Developing (52–71)</option>
                    <option value="FRAGILE">Fragile (32–51)</option>
                    <option value="HIGH_RISK">High Risk (&lt;32)</option>
                  </select>
                  <select
                    id="dex-filter"
                    className="select"
                    value={dexFilter}
                    onChange={(e) => setDexFilter(e.target.value)}
                  >
                    <option value="ALL">All Solana DEXes</option>
                    {pulse.dexStats.map((d) => (
                      <option key={d.dex} value={d.dex}>
                        {d.dexLabel} ({d.poolCount})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mono" style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  Showing {filteredPools.length} of {pulse.pools.length} pools
                </div>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Pool / Venue</th>
                      <th>Verdict</th>
                      <th className="num">Score</th>
                      <th className="num">Liquidity</th>
                      <th className="num">24h Vol</th>
                      <th className="num">24h Chg</th>
                      <th className="num">Buy Press.</th>
                      <th className="num">Age</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPools.map((pool) => (
                      <tr
                        key={pool.id}
                        onClick={() => setSelectedPool(pool)}
                        style={
                          selectedPool?.id === pool.id
                            ? { backgroundColor: 'var(--bg-subtle)' }
                            : undefined
                        }
                      >
                        <td>
                          <div className="pool-name">{pool.name}</div>
                          <div className="pool-meta">
                            {pool.dexLabel} · {pool.source === 'trending' ? 'Trending' : 'New Launch'}
                          </div>
                        </td>
                        <td>
                          <span className={verdictClass(pool.verdict)}>
                            {pool.verdict.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="num mono">
                          <strong>{pool.survivalScore}</strong>/100
                        </td>
                        <td className="num mono">{fmtUsd(pool.liquidityUsd)}</td>
                        <td className="num mono">{fmtUsd(pool.volume24hUsd)}</td>
                        <td className={`num mono ${pool.priceChange24h >= 0 ? 'pos' : 'neg'}`}>
                          {fmtPct(pool.priceChange24h)}
                        </td>
                        <td className="num mono">{pool.buyPressurePct}%</td>
                        <td className="num mono">{fmtAge(pool.ageHours)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedPool && (
                <div className="inspector-box" id="pool-inspector">
                  <div className="panel-header" style={{ marginBottom: 8 }}>
                    <div>
                      <h3 className="panel-title" style={{ fontSize: '1.05rem' }}>
                        Inspector: {selectedPool.name} ({selectedPool.dexLabel})
                      </h3>
                      <p className="panel-desc">{selectedPool.signalNote}</p>
                    </div>
                    <div className="filter-group">
                      <a
                        className="btn"
                        href={`https://solscan.io/account/${selectedPool.address}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Solscan <ExternalLink size={12} />
                      </a>
                      {selectedPool.baseTokenAddress && (
                        <a
                          className="btn"
                          href={`https://jup.ag/swap/SOL-${selectedPool.baseTokenAddress}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Jupiter <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="inspector-grid mono">
                    <div>
                      <div className="kpi-label">FDV / Liq Backing</div>
                      <div>
                        {fmtUsd(selectedPool.fdvUsd)} ({selectedPool.liquidityToFdvPct}%)
                      </div>
                    </div>
                    <div>
                      <div className="kpi-label">24h Orderflow</div>
                      <div>
                        {selectedPool.buys24h} buys / {selectedPool.sells24h} sells
                      </div>
                    </div>
                    <div>
                      <div className="kpi-label">Unique Traders (24h)</div>
                      <div>{selectedPool.uniqueTraders24h.toLocaleString()}</div>
                    </div>
                    <div>
                      <div className="kpi-label">24h Turnover Ratio</div>
                      <div>{selectedPool.turnoverRatio}x liquidity</div>
                    </div>
                  </div>

                  <div className="flag-list">
                    {selectedPool.riskFlags.length > 0 ? (
                      selectedPool.riskFlags.map((flag) => (
                        <span key={flag} className="badge badge-fragile">
                          <ShieldAlert size={12} style={{ marginRight: 4 }} />
                          {flag}
                        </span>
                      ))
                    ) : (
                      <span className="badge badge-thriving">
                        No structural fragility flags triggered
                      </span>
                    )}
                  </div>
                </div>
              )}
            </section>
          </>
        )}

        {/* TAB 2: NARRATIVE ROTATION */}
        {pulse && activeTab === 'narratives' && (
          <>
            <section className="narrative-grid">
              {pulse.narratives.map((sector) => (
                <article key={sector.id} className="narrative-card">
                  <div className="panel-header" style={{ marginBottom: 4 }}>
                    <h2 className="panel-title" style={{ fontSize: '1.05rem' }}>
                      {sector.shortLabel}
                    </h2>
                    <span
                      className={
                        sector.momentumLabel === 'INFLOW'
                          ? 'badge badge-thriving'
                          : sector.momentumLabel === 'ROTATING_OUT'
                          ? 'badge badge-risk'
                          : 'badge badge-developing'
                      }
                    >
                      {sector.momentumLabel.replace('_', ' ')}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>{sector.name}</div>
                  <div
                    className={`mono ${sector.marketCapChange24h >= 0 ? 'pos' : 'neg'}`}
                    style={{ fontSize: '1.45rem', fontWeight: 700 }}
                  >
                    {fmtPct(sector.marketCapChange24h)}
                  </div>
                  <div className="dex-metrics mono" style={{ marginBottom: 0 }}>
                    <span>MCap {fmtUsd(sector.marketCapUsd)}</span>
                    <span>Vol/MCap {sector.volumeIntensityPct}%</span>
                  </div>
                  <div className="bar-track">
                    <div
                      className={`bar-fill ${
                        sector.marketCapChange24h >= 0 ? 'emerald' : 'crimson'
                      }`}
                      style={{
                        width: `${Math.min(100, Math.max(8, Math.abs(sector.marketCapChange24h) * 8))}%`,
                      }}
                    />
                  </div>
                </article>
              ))}
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Solana Ecosystem Benchmark Leaders</h2>
                  <p className="panel-desc">
                    Live market cap, 24h performance, and liquidity velocity across top Solana assets
                  </p>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Asset</th>
                      <th className="num">Price</th>
                      <th className="num">24h Change</th>
                      <th className="num">Market Cap</th>
                      <th className="num">24h Volume</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pulse.solanaLeaders.map((coin) => (
                      <tr key={coin.id}>
                        <td>
                          <span className="pool-name">{coin.name}</span>{' '}
                          <span className="mono" style={{ color: 'var(--ink-muted)' }}>
                            {coin.symbol}
                          </span>
                        </td>
                        <td className="num mono">{fmtUsd(coin.priceUsd)}</td>
                        <td className={`num mono ${coin.change24h >= 0 ? 'pos' : 'neg'}`}>
                          {fmtPct(coin.change24h)}
                        </td>
                        <td className="num mono">{fmtUsd(coin.marketCapUsd)}</td>
                        <td className="num mono">{fmtUsd(coin.volume24hUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {/* TAB 3: SOLANA WALLET X-RAY */}
        {activeTab === 'wallet' && (
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Solana Wallet Long-Tail X-Ray</h2>
                <p className="panel-desc">
                  Connect Phantom/Solflare or inspect any Solana mainnet address — live SPL balances via
                  Solana RPC priced with CoinGecko Onchain API
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={connectPhantom}
                id="connect-wallet-btn"
              >
                <Wallet size={14} />
                Connect Solana Wallet
              </button>
            </div>

            <form
              className="wallet-search-bar"
              onSubmit={(e) => {
                e.preventDefault();
                inspectWallet(walletInput);
              }}
            >
              <input
                id="wallet-address-input"
                type="text"
                className="wallet-input mono"
                placeholder="Paste any Solana Base58 wallet address…"
                value={walletInput}
                onChange={(e) => setWalletInput(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={walletLoading || !walletInput.trim()}
                id="inspect-wallet-btn"
              >
                {walletLoading ? 'Scanning Mainnet…' : 'Run X-Ray'}
              </button>
            </form>

            <div className="sample-wallets">
              <span>Quick test addresses:</span>
              {SAMPLE_WALLETS.map((w) => (
                <button
                  key={w.address}
                  type="button"
                  className="sample-btn"
                  onClick={() => inspectWallet(w.address)}
                >
                  {w.label}
                </button>
              ))}
            </div>

            {walletError && <div className="error-banner">{walletError}</div>}

            {walletData && (
              <>
                <div className="kpi-grid">
                  <div className="kpi-card">
                    <div className="kpi-label">Priced Portfolio Value</div>
                    <div className="kpi-value mono">{fmtUsd(walletData.totalValueUsd)}</div>
                    <div className="kpi-sub">{walletData.pricedTokenCount} priced assets</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Risk Profile</div>
                    <div className="kpi-value">{walletData.riskProfile.replace(/_/g, ' ')}</div>
                    <div className="kpi-sub">
                      Top asset share: {walletData.topHoldingConcentrationPct}%
                    </div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Long-Tail Exposure</div>
                    <div className="kpi-value mono">{walletData.allocation.longTailPct}%</div>
                    <div className="kpi-sub">
                      Core {walletData.allocation.corePct}% · Stables {walletData.allocation.stablecoinPct}%
                    </div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">SPL Token Accounts</div>
                    <div className="kpi-value mono">{walletData.totalTokenAccounts}</div>
                    <div className="kpi-sub">{walletData.rpcEndpoint}</div>
                  </div>
                </div>

                <div className="inspector-box" style={{ marginBottom: 18 }}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>X-Ray Diagnosis</div>
                  <div style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                    {walletData.insightSummary}
                  </div>
                  <div className="allocation-bar" aria-label="Portfolio Allocation Breakdown">
                    <div
                      style={{ width: `${walletData.allocation.corePct}%`, background: 'var(--slate-accent)' }}
                      title={`Core: ${walletData.allocation.corePct}%`}
                    />
                    <div
                      style={{ width: `${walletData.allocation.stablecoinPct}%`, background: 'var(--emerald)' }}
                      title={`Stablecoins: ${walletData.allocation.stablecoinPct}%`}
                    />
                    <div
                      style={{ width: `${walletData.allocation.rwaPct}%`, background: 'var(--amber)' }}
                      title={`RWA / Tokenized Stocks: ${walletData.allocation.rwaPct}%`}
                    />
                    <div
                      style={{ width: `${walletData.allocation.longTailPct}%`, background: 'var(--crimson)' }}
                      title={`Long-Tail: ${walletData.allocation.longTailPct}%`}
                    />
                  </div>
                  <div className="dex-metrics mono" style={{ marginBottom: 0 }}>
                    <span>Core {walletData.allocation.corePct}%</span>
                    <span>Stables {walletData.allocation.stablecoinPct}%</span>
                    <span>RWA/Stocks {walletData.allocation.rwaPct}%</span>
                    <span>Long-Tail {walletData.allocation.longTailPct}%</span>
                  </div>
                </div>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Token</th>
                        <th>Category</th>
                        <th className="num">Balance</th>
                        <th className="num">Price</th>
                        <th className="num">Value</th>
                        <th className="num">24h</th>
                        <th className="num">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {walletData.holdings.map((h) => (
                        <tr key={h.mint}>
                          <td>
                            <div className="pool-name">{h.symbol}</div>
                            <div className="pool-meta mono">
                              {h.mint.slice(0, 6)}…{h.mint.slice(-4)}
                            </div>
                          </td>
                          <td>
                            <span
                              className={
                                h.bucket === 'core'
                                  ? 'badge badge-developing'
                                  : h.bucket === 'stablecoin'
                                  ? 'badge badge-thriving'
                                  : h.bucket === 'rwa'
                                  ? 'badge badge-fragile'
                                  : 'badge badge-risk'
                              }
                            >
                              {h.bucket.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="num mono">
                            {h.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                          </td>
                          <td className="num mono">{fmtUsd(h.priceUsd)}</td>
                          <td className="num mono">
                            <strong>{fmtUsd(h.valueUsd)}</strong>
                          </td>
                          <td className={`num mono ${h.change24h >= 0 ? 'pos' : 'neg'}`}>
                            {fmtPct(h.change24h)}
                          </td>
                          <td className="num mono">{h.sharePct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        {/* TAB 4: DAILY BRIEF STUDIO */}
        {pulse && activeTab === 'brief' && (
          <section className="two-col">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Publish-Ready X Thread</h2>
                  <p className="panel-desc">
                    Auto-synthesized from live Solana survival &amp; narrative numbers
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => copyText('thread', pulse.brief.xThread.join('\n\n---\n\n'))}
                  id="copy-thread-btn"
                >
                  {copiedKey === 'thread' ? <Check size={14} /> : <Copy size={14} />}
                  {copiedKey === 'thread' ? 'Copied' : 'Copy Full Thread'}
                </button>
              </div>
              <div className="thread-list">
                {pulse.brief.xThread.map((tweet, idx) => (
                  <div key={idx} className="tweet-card">
                    {tweet}
                  </div>
                ))}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Markdown Newsletter Brief</h2>
                  <p className="panel-desc">Ready for Substack, Mirror, GitHub, or Telegram channels</p>
                </div>
                <div className="filter-group">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => copyText('md', pulse.brief.markdownReport)}
                    id="copy-md-btn"
                  >
                    {copiedKey === 'md' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedKey === 'md' ? 'Copied' : 'Copy MD'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={downloadMarkdown}
                    id="download-md-btn"
                  >
                    <Download size={14} />
                    Download .md
                  </button>
                </div>
              </div>
              <pre className="markdown-preview">{pulse.brief.markdownReport}</pre>
            </div>
          </section>
        )}

        <footer className="site-footer">
          <div>
            <strong>SolPulse</strong> — Built for the Superteam × CoinGecko Long Tail Hackathon on
            Solana.
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            {pulse && (
              <span className="mono">
                Endpoints: {pulse.endpointsUsed.length} live CoinGecko feeds
              </span>
            )}
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noopener noreferrer"
              className="attribution-link"
              id="coingecko-attribution-footer"
            >
              Data by Coingecko API
              <ExternalLink size={12} />
            </a>
          </div>
        </footer>
      </main>
    </>
  );
}
