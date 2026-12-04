import { NextRequest, NextResponse } from 'next/server';
import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { fetchOnchain, type RawOnchainTokenPriceResponse } from '@/lib/coingecko';


const SOL_MINT = 'So11111111111111111111111111111111111111112';
const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

const KNOWN_TOKENS: Record<
  string,
  { symbol: string; name: string; bucket: 'core' | 'stablecoin' | 'rwa' | 'long_tail' }
> = {
  [SOL_MINT]: { symbol: 'SOL', name: 'Solana', bucket: 'core' },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', name: 'USD Coin', bucket: 'stablecoin' },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', name: 'Tether USD', bucket: 'stablecoin' },
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo': { symbol: 'PYUSD', name: 'PayPal USD', bucket: 'stablecoin' },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: 'JUP', name: 'Jupiter', bucket: 'core' },
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: { symbol: 'JTO', name: 'Jito', bucket: 'core' },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: { symbol: 'JitoSOL', name: 'Jito Staked SOL', bucket: 'core' },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: { symbol: 'mSOL', name: 'Marinade SOL', bucket: 'core' },
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: { symbol: 'PYTH', name: 'Pyth Network', bucket: 'core' },
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': { symbol: 'RAY', name: 'Raydium', bucket: 'core' },
  orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE: { symbol: 'ORCA', name: 'Orca', bucket: 'core' },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: 'BONK', name: 'Bonk', bucket: 'long_tail' },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: { symbol: 'WIF', name: 'dogwifhat', bucket: 'long_tail' },
  A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6: { symbol: 'USDY', name: 'Ondo US Dollar Yield', bucket: 'rwa' },
  Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh: { symbol: 'NVDAx', name: 'NVIDIA xStock', bucket: 'rwa' },
  XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB: { symbol: 'TSLAx', name: 'Tesla xStock', bucket: 'rwa' },
};

export interface WalletHolding {
  mint: string;
  symbol: string;
  name: string;
  bucket: 'core' | 'stablecoin' | 'rwa' | 'long_tail';
  balance: number;
  priceUsd: number;
  valueUsd: number;
  change24h: number;
  sharePct: number;
}

export interface WalletXRayPayload {
  address: string;
  analyzedAt: string;
  rpcEndpoint: string;
  totalValueUsd: number;
  pricedTokenCount: number;
  totalTokenAccounts: number;
  allocation: {
    corePct: number;
    stablecoinPct: number;
    rwaPct: number;
    longTailPct: number;
  };
  riskProfile: 'CONSERVATIVE' | 'BALANCED' | 'LONG_TAIL_HEAVY';
  topHoldingConcentrationPct: number;
  insightSummary: string;
  holdings: WalletHolding[];
}

export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get('address')?.trim();
  if (!address) {
    return NextResponse.json({ error: 'Missing Solana wallet address' }, { status: 400 });
  }

  let pubkey: PublicKey;
  try {
    pubkey = new PublicKey(address);
  } catch {
    return NextResponse.json({ error: 'Invalid Solana Base58 public key' }, { status: 400 });
  }

  const rpcEndpoint = process.env.SOLANA_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com';
  const connection = new Connection(rpcEndpoint, 'confirmed');

  try {
    const [lamports, splAccounts, token2022Accounts] = await Promise.all([
      connection.getBalance(pubkey),
      connection.getParsedTokenAccountsByOwner(pubkey, { programId: TOKEN_PROGRAM_ID }),
      connection
        .getParsedTokenAccountsByOwner(pubkey, { programId: TOKEN_2022_PROGRAM_ID })
        .catch(() => ({ value: [] })),
    ]);

    const balancesByMint = new Map<string, number>();
    const solBalance = Number(lamports) / LAMPORTS_PER_SOL;
    if (solBalance > 0) {
      balancesByMint.set(SOL_MINT, solBalance);
    }

    const allTokenAccounts = [...splAccounts.value, ...token2022Accounts.value];
    for (const acc of allTokenAccounts) {
      const info = acc.account.data.parsed?.info;
      const mint: string | undefined = info?.mint;
      const uiAmount: number = info?.tokenAmount?.uiAmount ?? 0;
      if (mint && uiAmount > 0) {
        balancesByMint.set(mint, (balancesByMint.get(mint) || 0) + uiAmount);
      }
    }

    const mints = Array.from(balancesByMint.keys());
    const priceMap: Record<string, number> = {};
    const changeMap: Record<string, number> = {};

    // Query CoinGecko Onchain Token Price API in chunks of up to 30 Solana mints
    const topMints = mints.slice(0, 30);
    if (topMints.length > 0) {
      const joined = topMints.join(',');
      const priceRes = await fetchOnchain<RawOnchainTokenPriceResponse>(
        `/simple/networks/solana/token_price/${joined}?include_24hr_price_change=true`,
        60
      ).catch(() => null);

      const prices = priceRes?.data?.attributes?.token_prices || {};
      const changes = priceRes?.data?.attributes?.h24_price_change_percentage || {};

      for (const mint of topMints) {
        const rawPrice = prices[mint] ?? prices[mint.toLowerCase()];
        const rawChange = changes[mint] ?? changes[mint.toLowerCase()];
        if (rawPrice) {
          const parsed = Number.parseFloat(rawPrice);
          if (Number.isFinite(parsed)) priceMap[mint] = parsed;
        }
        if (rawChange) {
          const parsed = Number.parseFloat(rawChange);
          if (Number.isFinite(parsed)) changeMap[mint] = parsed;
        }
      }
    }

    const rawHoldings: WalletHolding[] = [];
    for (const [mint, balance] of balancesByMint.entries()) {
      const priceUsd = priceMap[mint] ?? 0;
      const valueUsd = balance * priceUsd;
      const meta = KNOWN_TOKENS[mint];
      rawHoldings.push({
        mint,
        symbol: meta?.symbol || `${mint.slice(0, 4)}…${mint.slice(-3)}`,
        name: meta?.name || 'Solana SPL Token',
        bucket: meta?.bucket || 'long_tail',
        balance,
        priceUsd,
        valueUsd,
        change24h: changeMap[mint] ?? 0,
        sharePct: 0,
      });
    }

    const totalValueUsd = rawHoldings.reduce((sum, h) => sum + h.valueUsd, 0);
    const holdings = rawHoldings
      .map((h) => ({
        ...h,
        sharePct: totalValueUsd > 0 ? Math.round((h.valueUsd / totalValueUsd) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.valueUsd - a.valueUsd)
      .slice(0, 20);

    const sumBucket = (bucket: WalletHolding['bucket']) =>
      Math.round(
        rawHoldings
          .filter((h) => h.bucket === bucket)
          .reduce((sum, h) => sum + (totalValueUsd > 0 ? (h.valueUsd / totalValueUsd) * 100 : 0), 0) * 10
      ) / 10;

    const allocation = {
      corePct: sumBucket('core'),
      stablecoinPct: sumBucket('stablecoin'),
      rwaPct: sumBucket('rwa'),
      longTailPct: sumBucket('long_tail'),
    };

    const topHoldingConcentrationPct = holdings[0]?.sharePct ?? 0;
    let riskProfile: WalletXRayPayload['riskProfile'] = 'BALANCED';
    if (allocation.longTailPct >= 35) riskProfile = 'LONG_TAIL_HEAVY';
    else if (allocation.stablecoinPct + allocation.rwaPct >= 50) riskProfile = 'CONSERVATIVE';

    let insightSummary = 'Balanced exposure across Solana core assets and stable liquidity.';
    if (totalValueUsd === 0) {
      insightSummary = 'No priced SPL or SOL balances detected on Solana mainnet for this address.';
    } else if (riskProfile === 'LONG_TAIL_HEAVY') {
      insightSummary = `${allocation.longTailPct}% of priced value sits in long-tail SPL tokens — elevated volatility and liquidity risk.`;
    } else if (riskProfile === 'CONSERVATIVE') {
      insightSummary = `${(allocation.stablecoinPct + allocation.rwaPct).toFixed(1)}% allocated to stablecoins/RWAs — defensive positioning.`;
    } else if (topHoldingConcentrationPct >= 80) {
      insightSummary = `High single-asset concentration (${topHoldingConcentrationPct}% in ${holdings[0]?.symbol}).`;
    }

    const payload: WalletXRayPayload = {
      address: pubkey.toBase58(),
      analyzedAt: new Date().toISOString(),
      rpcEndpoint: rpcEndpoint.includes('mainnet-beta.solana.com') ? 'Solana Mainnet-Beta RPC' : 'Custom Solana RPC',
      totalValueUsd,
      pricedTokenCount: rawHoldings.filter((h) => h.valueUsd > 0.01).length,
      totalTokenAccounts: allTokenAccounts.length,
      allocation,
      riskProfile,
      topHoldingConcentrationPct,
      insightSummary,
      holdings,
    };

    return NextResponse.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to inspect Solana wallet';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
