# SwapCheck — Is it safe to swap into this token?

Paste a Solana token address (or a ticker like `SOL`) and get a plain-language
verdict — **SAFE / CAUTION / AVOID** — from 6 checks a crypto newcomer can
understand: liquidity, pool age, mint authority, freeze authority, holder
concentration, and sell pressure. Verdict first, big and color-coded, then the
checks, then a 10-second "how to read this" guide.

Built for the **Long Tail hackathon — Consumer Apps track**
(Coingecko API × Superteam, Solana). No wallet, no signing, no transactions,
no trading — it only reads public data and tells you what it means.

## Screenshots

SOL — CAUTION (one red flag: holder concentration):

![SwapCheck — SOL, CAUTION](screenshots/check-sol.png)

FEPE — AVOID (brand-new pool, down 88% in a day):

![SwapCheck — FEPE, AVOID](screenshots/check-fepe.png)

WIF — SAFE (no red flags):

![SwapCheck — WIF, SAFE](screenshots/check-wif.png)

## Run it

Node 20+, zero dependencies, no build step.

```bash
git clone https://github.com/gitgit-ui/swapcheck-.git
cd swapcheck-

# Web UI at http://localhost:3000
node server.mjs

# Or the CLI
node check.mjs SOL
node check.mjs JUP --json
node check.mjs 5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump --mode live
```

Modes: `auto` (default — live when a key is set, recorded demo when not),
`live` (always fetch; keyless where possible), `fixture` (recorded demo only).

### API key (optional, recommended)

Without a key the app still works — prices and pools come from the public
endpoints and GeckoTerminal — but live holder data needs a key. With the free
hackathon Analyst key, every check is live.

```bash
cp .env.example .env
# edit .env and put your key after COINGECKO_API_KEY=
node server.mjs
```

The server prints whether a key was found. `/api/health` reports
`hasKey: true/false` (never the key itself).

## The 6 checks

| # | Check | Plain question | Pass / Warn / Fail |
|---|---|---|---|
| 1 | Liquidity | Can you sell without crashing the price? | Top pool ≥ $100K / $10K–$100K / < $10K |
| 2 | Pool age | How long has this trading pool existed? | ≥ 90 days / 7–90 days / < 7 days |
| 3 | Mint authority | Can the creator print more tokens? | Renounced / — / still held |
| 4 | Freeze authority | Can the creator freeze your tokens? | Renounced / — / still held |
| 5 | Holder concentration | Do a few wallets own most of the tokens? | Top-10 < 30% / 30–50% / > 50% |
| 6 | Sell pressure | Is everyone selling right now? | 24h change and trading vs pool size |

Verdict: **AVOID** with 2+ red flags; **CAUTION** with 1 red flag, 2+ yellow
flags, or any check that could not be read (what you cannot see can still
hurt you); **SAFE** only when every check was read and none failed.

## How Coingecko API is used

Coingecko is the core data source. Every number in a check comes from it
(or from GeckoTerminal, Coingecko's onchain API, for the keyless path).
Endpoints used. **Host selection:** with a key the client uses
`pro-api.coingecko.com/api/v3` (the hackathon Analyst key is a Pro key — a
Pro key on the public host is rejected with HTTP 400 error_code 10010);
without a key it uses `api.coingecko.com/api/v3`, whose public endpoints
work keyless. If a key is rejected on one host (400/10010 or 401), the client
retries once on the other host with the matching header and sticks with
whichever host answers:

| Endpoint | Feeds |
|---|---|
| `GET /ping` | Client method for a live Coingecko check. `/api/health` does not call it — it returns ok + hasKey with no live check. |
| `GET /search?query=` | Resolves a ticker to a Coingecko coin id — by lowest `market_cap_rank`, never by guessing ids (e.g. `jupiter` is an unrelated token; Jupiter Exchange is `jupiter-exchange-solana`) |
| `GET /coins/markets?ids=&vs_currency=usd&price_change_percentage=24h` | Price snapshot (price, 24h change, market cap, volume) |
| `GET /coins/{id}` | Links a Solana address to its Coingecko id via `platforms.solana`. Note: the native SOL coin (`solana`) has no platforms entry in the API — its onchain address is the wrapped-SOL mint, used directly. |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Top pools for a token — **key required**. Only pools where the token is the BASE token count (a "MONERO / SOL" pool is a Monero pool, not a SOL pool). Includes `pool_created_at` for the pool-age check. |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Live holder concentration — **key required**. Real payload shape is `{data:{attributes:{holders:[...]}}}` with string amount/percentage — parsed for real, never assumed to be an array. |

Without a key, the onchain calls fall back to **GeckoTerminal**
(`api.geckoterminal.com`, Coingecko's onchain API, no key needed): token
pools (with `pool_created_at`). The API key is never sent to
GeckoTerminal — those calls carry no headers at all.

## How Solana is used

- **Coingecko onchain endpoints** (above) are the primary Solana integration:
  pools, token data and holders for Solana tokens, keyed by the Solana mint
  address.
- **Solana RPC** (`solana-rpc.publicnode.com`, `getAccountInfo` with
  `jsonParsed`): reads the mint account directly for **mint authority**,
  **freeze authority**, **supply** and **decimals** — the security checks.
  No key, no wallet, no signing, no transactions.
- The input itself is a Solana address (or a ticker that resolves to one);
  every check shows the Solana address and, where known, the Coingecko id.

## Honesty: LIVE / DEMO DATA / UNAVAILABLE

Every number is tagged. **LIVE** means just fetched. **DEMO DATA** means real
API responses recorded on 2026-12-07 (see `data/fixtures/`), shown because no
key is set — the date is always shown next to the tag. **UNAVAILABLE** means
the data could not be fetched; the check says so and counts toward CAUTION
instead of pretending everything is fine. Missing data is stated, never
invented. A verdict of SAFE is only given when every check was actually read.

## Project structure

```
check.mjs                  CLI: node check.mjs <ticker-or-address> [--json] [--mode live|fixture|auto]
server.mjs                 Web UI (node:http): / , /api/health, /api/check?input&mode&format=json|html
public/index.html          Single-page UI (no external assets)
src/
  check.mjs                buildCheck: resolve → fetch sections → 6 checks → verdict
  clients.mjs              CoingeckoClient, GeckoTerminalClient, SolanaRpcClient
  render.mjs               renderText (CLI) + renderResultHtml (web), one renderer for both
  fixtures.mjs             loadFixture / listFixtures
  dotenv.mjs               zero-dep .env loader
  util.mjs                 formatting, fetchJSON (timeout + 429 retry), isSolanaAddress
scripts/record-fixtures.mjs   Re-record data/fixtures/{sol,jup,fepe,ray,wif}.json from live APIs
scripts/test-host-selection.mjs  Mock tests for host selection (18 assertions)
scripts/test-parsers.mjs         Parser tests against real recorded payloads (24 assertions)
scripts/test-verdicts.mjs        Prints every fixture's full verdict for human review
scripts/screenshot.mjs           Render screenshots/check-*.png with headless Chromium
data/fixtures/             Recorded demo data (real API responses, 2026-12-07)
data/raw/                  Raw keyed API responses used to build the fixtures
screenshots/              UI screenshots from headless runs
DEMO-SCRIPT.md             Shot-by-shot plan for the 3-minute demo video
```

## Limitations (stated honestly)

- **Holders need a key for live data.** There is no free live holder source.
  Without a key the check shows UNAVAILABLE for holders in live mode, and the
  demo examples use the real holder distribution recorded in the fixtures on
  2026-12-07 (tagged DEMO DATA); it may be stale — the recording date is shown.
- **No-key rate limits.** The public Coingecko tier is strict (~10–30
  calls/min). The app retries 429s with backoff, but running several checks in
  one minute can degrade sections to unavailable. With the free Analyst key
  this goes away.
- **Volume vs liquidity** is compared on DEX data only (top pools), so the
  ratio is not inflated by centralised-exchange volume.
- **No honeypot check.** The Coingecko API does not provide honeypot
  simulation; the check does not pretend otherwise.
- **A SAFE verdict is not a guarantee.** It means the six basic checks found
  nothing wrong — a token can still lose value for other reasons.
