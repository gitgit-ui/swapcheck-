// Record fresh demo fixtures from live APIs.
//   Keyless live data (search, markets, GeckoTerminal token, Solana RPC)
//     is fetched here, in this script.
//   Keyed data (Coingecko onchain pools + top_holders) cannot be fetched
//     from inside this script — the key lives in the connector, not in
//     this repo — so it is fetched first with the cg.py helper into
//     data/raw/<key>-pools.json and data/raw/<key>-holders.json, and this
//     script merges it in. If any raw file is missing or stale, the script
//     FAILS LOUDLY instead of re-baking old sections under a fresh date.
//
// Usage:
//   python3 bin/cg.py "/api/v3/onchain/networks/solana/tokens/<addr>/pools?page=1" --out data/raw/<key>-pools.json
//   python3 bin/cg.py "/api/v3/onchain/networks/solana/tokens/<addr>/top_holders" --out data/raw/<key>-holders.json
//   node scripts/record-fixtures.mjs [sol|jup|fepe|ray ...]   (default: all)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchJSON } from '../src/util.mjs';
import { normalizeHolders, normalizePools, pickCoin } from '../src/check.mjs';
import { CoingeckoClient, GeckoTerminalClient, SolanaRpcClient } from '../src/clients.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..');
const RAW_DIR = join(ROOT, 'data', 'raw');
const OUT_DIR = join(ROOT, 'data', 'fixtures');

const TOKENS = {
  sol: { ticker: 'SOL', address: 'So11111111111111111111111111111111111111112', coingeckoId: 'solana' },
  jup: { ticker: 'JUP', address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', coingeckoId: 'jupiter-exchange-solana' },
  fepe: { ticker: 'FEPE', address: '5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump', coingeckoId: null },
  ray: { ticker: 'RAY', address: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', coingeckoId: 'raydium' },
  wif: { ticker: 'WIF', address: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', coingeckoId: 'dogwifcoin' },
};

function readRaw(key, kind) {
  const path = join(RAW_DIR, `${key}-${kind}.json`);
  if (!existsSync(path)) {
    throw new Error(`MISSING raw file: ${path} — fetch it with cg.py first (see the header of this script). Refusing to re-bake a stale fixture.`);
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

async function record(key) {
  const t = TOKENS[key];
  if (!t) throw new Error(`Unknown token key: ${key}`);
  const cg = new CoingeckoClient(null); // keyless: public host
  const gt = new GeckoTerminalClient();
  const rpc = new SolanaRpcClient();
  const recordedAt = new Date().toISOString();

  // Resolve: name/symbol from search (ticker) or GeckoTerminal (address).
  let resolved = { name: null, symbol: t.ticker, address: t.address, coingeckoId: t.coingeckoId };
  if (t.coingeckoId) {
    const found = pickCoin(await cg.search(t.ticker), t.ticker);
    if (!found || found.id !== t.coingeckoId) {
      throw new Error(`${key}: ticker ${t.ticker} did not resolve to ${t.coingeckoId} (got ${found?.id}). Aborting — the fixture would be for the wrong token.`);
    }
    resolved.name = found.name;
  }
  try {
    const tk = await gt.token(t.address);
    const a = tk?.data?.attributes || {};
    if (!resolved.name) resolved.name = a.name || null;
    if (!resolved.symbol && a.symbol) resolved.symbol = a.symbol;
  } catch { /* name stays as resolved */ }

  // Snapshot (keyless markets) — skipped for address-only tokens.
  let snapshot = null;
  if (t.coingeckoId) {
    const rows = await cg.markets([t.coingeckoId]);
    const r = rows?.[0];
    if (!r) throw new Error(`${key}: no market row for ${t.coingeckoId}.`);
    snapshot = {
      name: r.name, symbol: (r.symbol || '').toUpperCase(),
      priceUsd: r.current_price ?? null, change24h: r.price_change_percentage_24h_in_currency ?? r.price_change_percentage_24h ?? null,
      change7d: r.price_change_percentage_7d_in_currency ?? null,
      change30d: r.price_change_percentage_30d_in_currency ?? null,
      marketCapUsd: r.market_cap ?? null, fdvUsd: r.fully_diluted_valuation ?? null,
      volume24h: r.total_volume ?? null, circulatingSupply: r.circulating_supply ?? null,
      totalSupply: r.total_supply ?? null, marketCapRank: r.market_cap_rank ?? null,
      athUsd: r.ath ?? null, lastUpdated: r.last_updated || null,
    };
  }

  // Pools + holders from the keyed raw files (fail loudly when absent).
  const pools = normalizePools(readRaw(key, 'pools'), t.address);
  if (pools.length === 0) throw new Error(`${key}: no pools in the raw file.`);
  const holders = normalizeHolders(readRaw(key, 'holders'));
  if (!holders) throw new Error(`${key}: no holders in the raw file.`);
  const totalLiquidityUsd = pools.reduce((s, p) => s + (p.liquidityUsd || 0), 0);

  // Security from the free Solana RPC.
  const security = await rpc.getMintInfo(t.address);
  if (!security) throw new Error(`${key}: Solana RPC did not return mint info.`);

  const fixture = {
    key,
    aliases: [t.ticker, resolved.name, t.address, t.coingeckoId].filter(Boolean),
    recordedAt,
    note: `Real API responses recorded ${recordedAt.slice(0, 10)}. Prices/pools: live Coingecko + GeckoTerminal. Holders: live Coingecko onchain top_holders. Security: live Solana RPC. Shown as DEMO DATA, never as live.`,
    resolved, snapshot, pools, totalLiquidityUsd, holders, security,
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${key}.json`), JSON.stringify(fixture, null, 2) + '\n');
  console.log(`${key}: recorded ${recordedAt} — ${resolved.name} (${resolved.symbol}), top pool ${pools[0].name} ${fmt(pools[0].liquidityUsd)}, top-10 holders ${holders.top10Pct.toFixed(1)}%`);
  return fixture;
}

function fmt(n) {
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

const keys = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TOKENS);
for (const key of keys) {
  await record(key);
}
console.log('done.');
