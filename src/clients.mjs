// API clients — all plain fetch, zero dependencies.
//   Coingecko API — the core data source. Two hosts: the public host
//     (api.coingecko.com, Demo keys and keyless public endpoints) and the
//     Pro host (pro-api.coingecko.com, paid plans including the free
//     hackathon Analyst key). A Pro key on the public host is rejected with
//     HTTP 400 error_code 10010, so the client picks the host by key and
//     retries once on the other host when the key is rejected.
//   GeckoTerminal (api.geckoterminal.com) — Coingecko's onchain data API.
//     Token and pool endpoints work without a key; used for live Solana
//     pool data when no Coingecko key is set. The API key is NEVER sent
//     to GeckoTerminal: its client passes no headers at all.
//   Solana RPC (publicnode) — free, no key. Mint account reads only
//     (mint/freeze authority). No transactions, ever.
import { fetchJSON } from './util.mjs';

const CG_BASE = 'https://api.coingecko.com/api/v3';
const CG_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const GT_BASE = 'https://api.geckoterminal.com/api/v2';
const SOL_RPC = process.env.SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com';

function qp(params) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null) s.set(k, String(v));
  }
  const str = s.toString();
  return str ? `?${str}` : '';
}

export class CoingeckoClient {
  // fetchFn is injectable for tests (scripts/test-host-selection.mjs);
  // production passes nothing and gets fetchJSON.
  constructor(apiKey, fetchFn = fetchJSON) {
    this.apiKey = apiKey || null;
    this.fetchJSON = fetchFn;
    // Host by key: a key means the Pro host (the hackathon Analyst key is
    // a Pro key — a Pro key on the public host answers 400 error_code
    // 10010). No key means the public host, whose endpoints work keyless.
    // The header matches the host.
    this.base = this.apiKey ? CG_PRO_BASE : CG_BASE;
    this.keyHeader = 'x-cg-pro-api-key';
    this.hostSettled = !this.apiKey; // no key: nothing to resolve
  }

  headers() {
    return this.apiKey ? { [this.keyHeader]: this.apiKey } : {};
  }

  async get(path, params) {
    const attempt = () => this.fetchJSON(`${this.base}${path}${qp(params)}`, { headers: this.headers() });
    try {
      const out = await attempt();
      this.hostSettled = true; // this host+header pair works; stop probing
      return out;
    } catch (e) {
      if (!this.apiKey || this.hostSettled) throw e;
      // Wrong host for this key type: Coingecko answers 400 with the code
      // nested as { status: { error_code: 10010 } }, and a key of the other
      // plan answers 401. Retry ONCE on the other host with the matching
      // header, then stick with whichever host answers. Any other status
      // (429, timeout, 5xx) is not a host problem: throw.
      const code = e.body?.status?.error_code ?? e.body?.error_code;
      const wrongHost = e.status === 400 && code === 10010;
      const wrongPlan = e.status === 401;
      if (!wrongHost && !wrongPlan) throw e;
      if (this.base === CG_PRO_BASE) {
        this.base = CG_BASE;
        this.keyHeader = 'x-cg-demo-api-key';
      } else {
        this.base = CG_PRO_BASE;
        this.keyHeader = 'x-cg-pro-api-key';
      }
      this.hostSettled = true;
      return await attempt(); // throws if the other host rejects it too
    }
  }

  ping() {
    return this.get('/ping');
  }

  /** Search coins by text. Returns { coins: [{id, symbol, name, market_cap_rank, ...}] }. */
  search(query) {
    return this.get('/search', { query });
  }

  /** Market row for one coin id. */
  markets(ids, { vsCurrency = 'usd' } = {}) {
    return this.get('/coins/markets', {
      vs_currency: vsCurrency,
      ids: ids.join(','),
      price_change_percentage: '24h,7d,30d',
      per_page: ids.length,
      page: 1,
    });
  }

  /** Coin detail, light: includes platforms (incl. platforms.solana address). */
  coin(id) {
    return this.get(`/coins/${encodeURIComponent(id)}`, {
      localization: false,
      tickers: false,
      market_data: false,
      community_data: false,
      developer_data: false,
      sparkline: false,
    });
  }

  // ---- Onchain (needs an API key) ----
  onchainPools(address) {
    return this.get(`/onchain/networks/solana/tokens/${address}/pools`, { page: 1 });
  }

  onchainTopHolders(address) {
    return this.get(`/onchain/networks/solana/tokens/${address}/top_holders`);
  }
}

export class GeckoTerminalClient {
  // NOTE: no headers here on purpose — the API key is never sent to
  // api.geckoterminal.com (the Coingecko skill requires the key to go only
  // to api.coingecko.com / pro-api.coingecko.com).
  async get(path, params) {
    return fetchJSON(`${GT_BASE}${path}${qp(params)}`);
  }

  /** Token data: price, fdv, mcap, 24h volume, total supply, top pools. */
  token(address) {
    return this.get(`/networks/solana/tokens/${address}`);
  }

  /** Pools for a token, most liquid first. Each pool has pool_created_at. */
  tokenPools(address) {
    return this.get(`/networks/solana/tokens/${address}/pools`, { page: 1 });
  }
}

export class SolanaRpcClient {
  constructor(url = SOL_RPC) {
    this.url = url;
  }

  async call(method, params, timeoutMs = 10000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw new Error(`Solana RPC: ${json.error.message}`);
      return json.result;
    } finally {
      clearTimeout(t);
    }
  }

  /** Mint account, parsed: { mintAuthority, freezeAuthority, supply, decimals }.
   *  Returns null when the account cannot be read (network or parse failure). */
  async getMintInfo(address) {
    try {
      const value = await this.call('getAccountInfo', [
        address,
        { encoding: 'jsonParsed' },
      ]);
      const info = value?.value?.data?.parsed?.info;
      if (!info) return null;
      const rawSupply = info.supply != null ? Number(info.supply) : null;
      return {
        mintAuthority: info.mintAuthority ?? null, // null = renounced
        freezeAuthority: info.freezeAuthority ?? null, // null = renounced
        // A zero supply is not meaningful (e.g. the wrapped-SOL mint reads
        // 0); treat it as unknown — the snapshot already carries supply.
        supply: rawSupply ? rawSupply / 10 ** (info.decimals ?? 0) : null,
        decimals: info.decimals ?? null,
      };
    } catch {
      return null;
    }
  }
}
