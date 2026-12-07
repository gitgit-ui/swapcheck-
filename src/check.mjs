// SwapCheck core: resolve an input, gather the facts, run 6 plain-language
// checks, and produce a verdict. Every number is tagged with its source:
// LIVE (just fetched), DEMO DATA (recorded fixture, dated), or UNAVAILABLE
// (could not be fetched — stated, never invented).
import { CoingeckoClient, GeckoTerminalClient, SolanaRpcClient } from './clients.mjs';
import { isSolanaAddress, ageDays } from './util.mjs';
import { loadFixture, findFixtureKey } from './fixtures.mjs';

export function makeClients(apiKey) {
  return {
    cg: new CoingeckoClient(apiKey),
    gt: new GeckoTerminalClient(),
    rpc: new SolanaRpcClient(),
  };
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Parse the REAL top_holders payload:
 *  {data:{attributes:{holders:[{rank,address,label,amount:string,
 *  percentage:string,value:string}]}}} — amount/percentage are STRINGS.
 *  Returns { top: [{address,amount,sharePct,label}], top10Pct } or null. */
export function normalizeHolders(raw) {
  const list = raw?.data?.attributes?.holders;
  if (!Array.isArray(list) || list.length === 0) return null;
  const top = list
    .map((h) => ({
      address: h.address,
      amount: num(h.amount),
      sharePct: num(h.percentage),
      label: h.label ?? null,
    }))
    .filter((h) => h.address && h.sharePct !== null)
    .sort((a, b) => b.sharePct - a.sharePct);
  if (top.length === 0) return null;
  return { top, top10Pct: top.slice(0, 10).reduce((s, h) => s + h.sharePct, 0) };
}

/** Parse a GeckoTerminal / Coingecko-onchain pools payload:
 *  {data:[{attributes:{name,address,pool_created_at,reserve_in_usd,
 *  volume_usd:{h24},price_change_percentage:{h24},transactions:{h24},
 *  fdv_usd,base_token_price_usd}, relationships:{base_token:{data:{id}},
 *  dex:{data:{id}}}}]}
 *  Only pools where OUR token is the BASE token count (a "MONERO / SOL"
 *  pool is a Monero pool, not a SOL pool — its $2B liquidity would be a
 *  lie about SOL). Sorted by liquidity, most liquid first. When baseAddress
 *  is given and the filter would leave nothing, keep everything rather
 *  than report no pools at all. */
export function normalizePools(raw, baseAddress = null) {
  const list = raw?.data;
  if (!Array.isArray(list)) return [];
  const asPool = (p) => {
    const a = p.attributes || {};
    const h24 = a.transactions?.h24 || {};
    return {
      name: a.name || null,
      dex: p.relationships?.dex?.data?.id || null,
      address: a.address || p.id || null,
      priceUsd: num(a.base_token_price_usd ?? a.token_price_usd),
      liquidityUsd: num(a.reserve_in_usd),
      volume24h: num(a.volume_usd?.h24),
      change24h: num(a.price_change_percentage?.h24),
      txns24h: (h24.buys ?? 0) + (h24.sells ?? 0),
      fdvUsd: num(a.fdv_usd),
      createdAt: a.pool_created_at || null,
    };
  };
  let pools = list.map(asPool).filter((p) => p.liquidityUsd !== null && p.liquidityUsd > 0);
  if (baseAddress) {
    const baseOnly = list
      .filter((p) => String(p.relationships?.base_token?.data?.id || '').endsWith(baseAddress))
      .map(asPool)
      .filter((p) => p.liquidityUsd !== null && p.liquidityUsd > 0);
    if (baseOnly.length > 0) pools = baseOnly;
  }
  pools.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  return pools;
}

/** Resolve a ticker to the best Coingecko coin: lowest market_cap_rank
 *  among the search hits whose symbol matches (case-insensitive). Never
 *  guesses an id. Returns { id, symbol, name } or null. */
export function pickCoin(searchResult, query) {
  const q = query.trim().toUpperCase();
  const coins = (searchResult?.coins || []).filter(
    (c) => c.symbol && c.symbol.toUpperCase() === q && c.market_cap_rank,
  );
  if (coins.length === 0) return null;
  coins.sort((a, b) => a.market_cap_rank - b.market_cap_rank);
  const best = coins[0];
  return { id: best.id, symbol: best.symbol, name: best.name };
}

// ---- The six checks -------------------------------------------------------
// Each check: { id, title, plain, status: 'pass'|'warn'|'fail'|'unknown',
//   headline (one plain line), detail (the number, in plain words),
//   source: 'live'|'fixture'|'unavailable' }

function checkLiquidity(pools, source) {
  const top = pools?.[0];
  const liq = top?.liquidityUsd ?? null;
  const total = pools?.reduce((s, p) => s + (p.liquidityUsd || 0), 0) ?? null;
  if (liq === null) {
    return { id: 'liquidity', title: 'Liquidity', plain: 'Can you sell without crashing the price?', status: 'unknown', headline: 'Could not read the pool — no liquidity figure.', detail: 'The pool data did not come back. Treat this as a warning sign.', source };
  }
  if (liq >= 100000) {
    return { id: 'liquidity', title: 'Liquidity', plain: 'Can you sell without crashing the price?', status: 'pass', headline: `Plenty of money in the biggest pool — ${fmtMoney(liq)} — so selling should not move the price much.`, detail: `Biggest pool: ${top.name || 'top pool'} on ${top.dex || 'a DEX'} (${fmtMoney(liq)}). All pools together: ${fmtMoney(total)}.`, source };
  }
  if (liq >= 10000) {
    return { id: 'liquidity', title: 'Liquidity', plain: 'Can you sell without crashing the price?', status: 'warn', headline: `Thin liquidity — only ${fmtMoney(liq)} in the biggest pool. A bigger sell could move the price.`, detail: `Biggest pool: ${top.name || 'top pool'} on ${top.dex || 'a DEX'} (${fmtMoney(liq)}). All pools together: ${fmtMoney(total)}.`, source };
  }
  return { id: 'liquidity', title: 'Liquidity', plain: 'Can you sell without crashing the price?', status: 'fail', headline: `Very thin liquidity — just ${fmtMoney(liq)} in the biggest pool. Even a small sell can crash the price.`, detail: `Biggest pool: ${top.name || 'top pool'} on ${top.dex || 'a DEX'} (${fmtMoney(liq)}). All pools together: ${fmtMoney(total)}.`, source };
}

function fmtMoney(n) {
  if (n === null || n === undefined) return '—';
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

function checkPoolAge(pools, source) {
  const top = pools?.[0];
  const created = top?.createdAt || null;
  if (!created) {
    return { id: 'pool-age', title: 'Pool age', plain: 'How long has this trading pool existed?', status: 'unknown', headline: 'Pool birthday unknown — the pool data did not include a creation date.', detail: 'A pool with no readable birthday is a small warning sign on its own.', source };
  }
  const days = ageDays(created);
  if (days === null) {
    return { id: 'pool-age', title: 'Pool age', plain: 'How long has this trading pool existed?', status: 'unknown', headline: 'Pool birthday unreadable.', detail: `The pool says it was created ${created}.`, source };
  }
  if (days >= 90) {
    return { id: 'pool-age', title: 'Pool age', plain: 'How long has this trading pool existed?', status: 'pass', headline: `Old pool — created ${days} days ago. It has survived a while.`, detail: `Biggest pool created ${created.slice(0, 10)} (${days} days ago).`, source };
  }
  if (days >= 7) {
    return { id: 'pool-age', title: 'Pool age', plain: 'How long has this trading pool existed?', status: 'warn', headline: `Young pool — only ${days} days old. New pools deserve extra care.`, detail: `Biggest pool created ${created.slice(0, 10)} (${days} days ago).`, source };
  }
  return { id: 'pool-age', title: 'Pool age', plain: 'How long has this trading pool existed?', status: 'fail', headline: `Brand-new pool — ${days === 0 ? 'created today' : `${days} day${days === 1 ? '' : 's'} old`}. Most scams happen in the first days.`, detail: `Biggest pool created ${created.slice(0, 10)}.`, source };
}

function checkMintAuthority(security, source) {
  if (!security) {
    return { id: 'mint', title: 'Mint authority', plain: 'Can the creator print more tokens?', status: 'unknown', headline: 'Could not read the token account — mint authority unknown.', detail: 'The Solana network did not answer. Do not assume it is safe.', source };
  }
  if (security.mintAuthority === null) {
    return { id: 'mint', title: 'Mint authority', plain: 'Can the creator print more tokens?', status: 'pass', headline: 'No — the creator gave up the right to print more tokens.', detail: 'Mint authority is renounced (read from the Solana mint account).', source };
  }
  return { id: 'mint', title: 'Mint authority', plain: 'Can the creator print more tokens?', status: 'fail', headline: 'Yes — the creator can still print more tokens, which would dilute yours.', detail: `Mint authority is still held by ${security.mintAuthority}.`, source };
}

function checkFreezeAuthority(security, source) {
  if (!security) {
    return { id: 'freeze', title: 'Freeze authority', plain: 'Can the creator freeze your tokens?', status: 'unknown', headline: 'Could not read the token account — freeze authority unknown.', detail: 'The Solana network did not answer. Do not assume it is safe.', source };
  }
  if (security.freezeAuthority === null) {
    return { id: 'freeze', title: 'Freeze authority', plain: 'Can the creator freeze your tokens?', status: 'pass', headline: 'No — nobody can freeze tokens in your wallet.', detail: 'Freeze authority is renounced (read from the Solana mint account).', source };
  }
  return { id: 'freeze', title: 'Freeze authority', plain: 'Can the creator freeze your tokens?', status: 'fail', headline: 'Yes — the creator can freeze tokens, including yours.', detail: `Freeze authority is still held by ${security.freezeAuthority}.`, source };
}

function checkHolders(holders, source) {
  if (!holders) {
    return { id: 'holders', title: 'Holder concentration', plain: 'Do a few wallets own most of the tokens?', status: 'unknown', headline: 'Holder data unavailable — live holder data needs a Coingecko API key.', detail: 'Without it, nobody can tell how concentrated the holders are. (The demo examples use real holder data recorded on 7 Dec 2026.)', source };
  }
  const pct = holders.top10Pct;
  const top1 = holders.top[0];
  if (pct < 30) {
    return { id: 'holders', title: 'Holder concentration', plain: 'Do a few wallets own most of the tokens?', status: 'pass', headline: `Spread out — the 10 biggest wallets hold ${pct.toFixed(1)}% together. No single wallet can dump the price alone.`, detail: `Largest single wallet: ${top1.sharePct.toFixed(1)}%.`, source };
  }
  if (pct < 50) {
    return { id: 'holders', title: 'Holder concentration', plain: 'Do a few wallets own most of the tokens?', status: 'warn', headline: `Fairly concentrated — the 10 biggest wallets hold ${pct.toFixed(1)}%. If a few of them sell, the price feels it.`, detail: `Largest single wallet: ${top1.sharePct.toFixed(1)}%.`, source };
  }
  return { id: 'holders', title: 'Holder concentration', plain: 'Do a few wallets own most of the tokens?', status: 'fail', headline: `Very concentrated — the 10 biggest wallets hold ${pct.toFixed(1)}%. A few wallets can crash the price by selling.`, detail: `Largest single wallet: ${top1.sharePct.toFixed(1)}%. For big tokens the top wallets are often exchanges or the project itself — what matters is that a few wallets hold most of it.`, source };
}

function checkSellPressure(snapshot, pools, source) {
  // Price change: prefer the market snapshot; for address-only tokens
  // (no Coingecko id, no snapshot) fall back to the top pool's own 24h
  // change — otherwise a token crashing 89% in a day would look "calm".
  const change = snapshot?.change24h ?? pools?.[0]?.change24h ?? null;
  const top = pools?.[0];
  const churn = top?.liquidityUsd && top?.volume24h ? top.volume24h / top.liquidityUsd : null;
  if (change === null && churn === null) {
    return { id: 'sell-pressure', title: 'Sell pressure', plain: 'Is everyone selling right now?', status: 'unknown', headline: 'No recent price or trading data came back.', detail: 'Without a 24-hour change or trading volume, sell pressure cannot be judged.', source };
  }
  const parts = [];
  if (change !== null) parts.push(`price ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}% in 24h`);
  if (churn !== null) parts.push(`24h trading is ${churn.toFixed(1)}× the money in the biggest pool`);
  const detail = `Today: ${parts.join('; ')}.`;
  if (change !== null && change <= -20) {
    return { id: 'sell-pressure', title: 'Sell pressure', plain: 'Is everyone selling right now?', status: 'fail', headline: `Falling fast — the price is down ${Math.abs(change).toFixed(1)}% in the last 24 hours.`, detail, source };
  }
  if ((change !== null && change <= -10) || (churn !== null && churn >= 5)) {
    return { id: 'sell-pressure', title: 'Sell pressure', plain: 'Is everyone selling right now?', status: 'warn', headline: change !== null && change <= -10
      ? `Dropping — the price is down ${Math.abs(change).toFixed(1)}% in the last 24 hours.`
      : `Heavy churning — 24h trading is ${churn.toFixed(1)}× the money in the biggest pool.`, detail, source };
  }
  return { id: 'sell-pressure', title: 'Sell pressure', plain: 'Is everyone selling right now?', status: 'pass', headline: change !== null
    ? `Calm — the price is ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}% in 24h and trading looks normal for the pool size.`
    : 'Calm — trading looks normal for the pool size.', detail, source };
}

function verdictFor(checks) {
  const fails = checks.filter((c) => c.status === 'fail').length;
  const warns = checks.filter((c) => c.status === 'warn').length;
  const unknowns = checks.filter((c) => c.status === 'unknown');
  if (fails >= 2) {
    return { verdict: 'AVOID', reason: `${fails} red flags — this one fails the basic safety checks. Do not swap into it.` };
  }
  if (fails === 1 || warns >= 2) {
    return { verdict: 'CAUTION', reason: fails === 1
      ? 'One red flag. You can still consider it, but only with money you can afford to lose — and a small amount.'
      : `${warns} yellow flags. Nothing fatal on its own, but together they mean: be careful.` };
  }
  // Never call a token SAFE when checks could not be read — what you
  // cannot see can still hurt you.
  if (unknowns.length > 0) {
    const names = unknowns.map((c) => c.title).join(', ');
    return { verdict: 'CAUTION', reason: `Could not verify ${names} — the data did not come back. Not proven unsafe, but not proven safe either.` };
  }
  return { verdict: 'SAFE', reason: 'No red flags. The basic checks look fine — this is not a guarantee, but nothing here says "stay away".' };
}

/**
 * Run a pre-swap check.
 * mode: 'auto' (live when a key is set, recorded demo when not), 'live'
 * (always fetch; keyless where possible), 'fixture' (recorded data only).
 * Returns the full check object; throws on unknown input / total failure.
 */
export async function buildCheck(input, { mode = 'auto', clients = null } = {}) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Give me a token ticker (SOL) or a Solana address.');
  const apiKey = process.env.COINGECKO_API_KEY || null;
  const c = clients || makeClients(apiKey);
  const key = findFixtureKey(raw);
  const fixture = key ? loadFixture(key) : null;

  // No key + a recorded demo exists: use the recording, labelled as such.
  // (The live no-key path can still read prices and pools, but holders need
  // a key — a half-empty check is a worse demo than a full recorded one.)
  if (mode === 'auto' && !apiKey && fixture) {
    return assembleFromFixture(raw, fixture);
  }
  if (mode === 'fixture') {
    if (!fixture) throw new Error(`No recorded demo for "${raw}". Try SOL, JUP, FEPE, RAY or WIF.`);
    return assembleFromFixture(raw, fixture);
  }

  // ---- Live path ----
  let resolved;
  let snapshot = null;
  let pools = [];
  let holders = null;
  let security = null;
  const sources = { snapshot: 'unavailable', pools: 'unavailable', holders: 'unavailable', security: 'unavailable' };

  if (isSolanaAddress(raw)) {
    resolved = { name: null, symbol: null, address: raw, coingeckoId: null };
    try {
      const tk = await c.gt.token(raw);
      const a = tk?.data?.attributes || {};
      resolved.name = a.name || null;
      resolved.symbol = a.symbol || null;
    } catch { /* name stays unknown; the check still runs */ }
  } else {
    const found = pickCoin(await c.cg.search(raw), raw);
    if (!found) throw new Error(`Token not found for "${raw}". Try a ticker like SOL or a Solana address.`);
    resolved = { name: found.name, symbol: found.symbol, address: null, coingeckoId: found.id };
    try {
      const detail = await c.cg.coin(found.id);
      resolved.address = detail?.platforms?.solana || null;
    } catch { /* address stays unknown */ }
    // Native SOL has no platforms entry in the Coingecko API (platforms is
    // {"": ""} for id "solana" — verified live 2026-12-07). Its onchain
    // address is the wrapped-SOL mint, the canonical address every Solana
    // tool uses for SOL.
    if (!resolved.address && resolved.coingeckoId === 'solana') {
      resolved.address = 'So11111111111111111111111111111111111111112';
    }
  }

  // Price snapshot (keyless on the public host).
  if (resolved.coingeckoId) {
    try {
      const rows = await c.cg.markets([resolved.coingeckoId]);
      const r = rows?.[0];
      if (r) {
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
        sources.snapshot = 'live';
        if (!resolved.name) resolved.name = r.name;
        if (!resolved.symbol) resolved.symbol = (r.symbol || '').toUpperCase();
      }
    } catch { /* snapshot stays null */ }
  }

  // Pools: keyed onchain endpoint when a key is set, else GeckoTerminal.
  if (resolved.address) {
    try {
      const rawPools = apiKey
        ? await c.cg.onchainPools(resolved.address)
        : await c.gt.tokenPools(resolved.address);
      pools = normalizePools(rawPools, resolved.address);
      if (pools.length) sources.pools = 'live';
    } catch { /* pools stay empty */ }
    // Holders: keyed endpoint only — no free live source exists.
    if (apiKey) {
      try {
        holders = normalizeHolders(await c.cg.onchainTopHolders(resolved.address));
        if (holders) sources.holders = 'live';
      } catch { /* holders stay null */ }
    }
    // Security: free Solana RPC, always live.
    try {
      security = await c.rpc.getMintInfo(resolved.address);
      if (security) sources.security = 'live';
    } catch { /* security stays null */ }
  }

  // No address at all (ticker with no Solana platform): pools/holders/
  // security cannot be checked — the checks say so honestly.
  if (!resolved.address && !resolved.coingeckoId) {
    throw new Error(`Token not found for "${raw}". Try a ticker like SOL or a Solana address.`);
  }

  return assemble(raw, resolved, snapshot, pools, holders, security, sources, 'live');
}

function assemble(input, resolved, snapshot, pools, holders, security, sources, mode) {
  const checks = [
    checkLiquidity(pools, sources.pools),
    checkPoolAge(pools, sources.pools),
    checkMintAuthority(security, sources.security),
    checkFreezeAuthority(security, sources.security),
    checkHolders(holders, sources.holders),
    checkSellPressure(snapshot, pools, snapshot ? sources.snapshot : sources.pools),
  ];
  const { verdict, reason } = verdictFor(checks);
  return {
    input, resolved, mode,
    snapshot, pools: pools.slice(0, 3), totalLiquidityUsd: pools.reduce((s, p) => s + (p.liquidityUsd || 0), 0),
    holders, security,
    checks, verdict, reason,
    generatedAt: new Date().toISOString(),
  };
}

function assembleFromFixture(input, fixture) {
  const sources = { snapshot: 'fixture', pools: 'fixture', holders: 'fixture', security: 'fixture' };
  const f = fixture;
  return {
    ...assemble(input, f.resolved, f.snapshot, f.pools, f.holders, f.security, sources, 'fixture'),
    fixture: { key: f.key, recordedAt: f.recordedAt, note: f.note },
  };
}
