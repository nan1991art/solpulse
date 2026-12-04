# SolPulse — Solana Long-Tail Survival & Narrative Intelligence

**SolPulse** is an editorial-grade market intelligence terminal for the Solana ecosystem built for the **Superteam × CoinGecko Long Tail Hackathon (Analytics, Data & Media Track)**.

Instead of displaying raw price tables, SolPulse quantifies **which newly launched and trending Solana DEX pools actually retain durable liquidity**, tracks **capital rotation across Solana narratives**, runs a live **Solana Mainnet Wallet Long-Tail X-Ray**, and synthesizes **publish-ready X threads and Markdown research briefs** directly from live market data.

> **Data by Coingecko API** — All market, onchain pool, token price, and sector data is powered by the [CoinGecko API](https://www.coingecko.com/en/api).

---

## Key Features

1. **Pool Survival Lab**:
   - Scores live Solana trending and newly launched pools (`0–100`) across 5 transparent factors: liquidity depth, organic orderflow & trader breadth, pool longevity, liquidity-to-FDV backing, and capital turnover.
   - Renders a live **Survival Funnel** and **DEX Depth & Survival Comparison** across Raydium, PumpSwap, Meteora, Orca, and other Solana venues.
   - Interactive **Pool Inspector** with structural fragility flags and direct links to Solscan and Jupiter.
2. **Narrative Rotation Radar**:
   - Tracks capital rotation across Solana Core, AI & Agents, DePIN, RWA / Tokenized Stocks, DeFi, and Solana Memes with 24h momentum and volume intensity.
3. **Solana Wallet Long-Tail X-Ray**:
   - Connect a browser wallet (Phantom / Solflare) or inspect any Solana Base58 mainnet address.
   - Reads live SOL + SPL + Token-2022 balances directly from Solana Mainnet RPC and prices every discovered mint via CoinGecko Onchain API.
   - Diagnoses portfolio risk profile (`CONSERVATIVE` / `BALANCED` / `LONG_TAIL_HEAVY`) and single-asset concentration.
4. **Daily Brief Studio**:
   - Auto-generates a 4-post **X Thread** and a **Markdown Newsletter Brief** from live data with 1-click copy and `.md` download.

---

## Screenshots

| Pool Survival Lab | Narrative Rotation Radar |
| --- | --- |
| ![Pool Survival Lab](docs/screenshots/01-survival-lab.png) | ![Narrative Rotation Radar](docs/screenshots/02-narrative-rotation.png) |

| Solana Wallet X-Ray | Daily Brief Studio |
| --- | --- |
| ![Solana Wallet X-Ray](docs/screenshots/03-wallet-xray.png) | ![Daily Brief Studio](docs/screenshots/04-daily-brief.png) |

---

## How Coingecko API is Used

All CoinGecko API requests are routed strictly through server-side Next.js API routes (`src/lib/coingecko.ts`, `src/app/api/pulse/route.ts`, `src/app/api/wallet/route.ts`) with in-memory TTL caching so API keys are **never exposed to the client bundle**.

- **`/onchain/networks/solana/trending_pools`**, **`/onchain/networks/solana/new_pools`**, & **`/onchain/pools/megafilter?networks=solana&sort=h24_volume_usd_desc`** (Analyst/Pro): Powers the 5-factor Pool Survival Lab, Survival Funnel, and DEX venue breakdown across high-volume, trending, and newly launched Solana pools.
- **`/onchain/simple/networks/solana/token_price/{addresses}`**: Batch-prices live SPL and Token-2022 mints discovered during Solana Wallet X-Ray.
- **`/coins/categories`**: Drives the Narrative Rotation Radar across Solana sectors.
- **`/coins/markets?vs_currency=usd&category=solana-ecosystem`**: Supplies SOL benchmark metrics and Solana ecosystem leader tables.

When `COINGECKO_API_KEY` is configured with `COINGECKO_API_TIER=pro`, SolPulse automatically routes all standard and `/onchain/*` requests to `https://pro-api.coingecko.com/api/v3` using the `x-cg-pro-api-key` header. If left empty, it gracefully falls back to CoinGecko public endpoints so judges can evaluate the app immediately.

---

## How Solana is Used

- **Live Solana Mainnet RPC (`@solana/web3.js`)**: `GET /api/wallet` validates Base58 public keys and executes real-time `getBalance` and `getParsedTokenAccountsByOwner` calls across both the SPL Token Program and Token-2022 Program.
- **Browser Wallet Integration**: Supports direct connection to Solana browser wallets (`window.solana` — Phantom / Solflare) to X-Ray the user's own holdings.
- **Solana Onchain Pool Analytics & Ecosystem Links**: Tracks Solana-native DEX venues (Raydium, Meteora, Orca, PumpSwap) and links every inspected pool directly to Solscan and Jupiter (`jup.ag`).

---

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```
Optionally add your CoinGecko Analyst/Pro API key to `.env.local`:
```env
COINGECKO_API_KEY=your_key_here
COINGECKO_API_TIER=pro
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
```
*(Never commit `.env.local` or any real API key.)*

### 3. Run locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

### 4. Production build
```bash
npm run build
npm start
```

---

## Attribution

Data by [Coingecko API](https://www.coingecko.com/en/api). Built for the Superteam × CoinGecko Long Tail Hackathon (Dec 1–15, 2026).

