// Parser tests against REAL recorded payloads in data/raw/.
// Run: node scripts/test-parsers.mjs
// Verifies normalizeHolders / normalizePools against the actual shapes the
// APIs return — string amounts, nested holders, base-token filtering.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeHolders, normalizePools } from '../src/check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const RAW = join(here, '..', 'data', 'raw');
const load = (f) => JSON.parse(readFileSync(join(RAW, f), 'utf8'));

let pass = 0;
let fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

console.log('holders: real {data:{attributes:{holders}}} shape, string numbers');
{
  const h = normalizeHolders(load('jup-holders.json'));
  check('parsed', !!h);
  check('top-10 sum 64.7%', Math.abs(h.top10Pct - 64.6801) < 0.01, `got ${h.top10Pct}`);
  check('top holder 24.776%', Math.abs(h.top[0].sharePct - 24.776) < 0.001, `got ${h.top[0].sharePct}`);
  check('amount is a number', typeof h.top[0].amount === 'number' && h.top[0].amount > 1e9);
  check('10 holders', h.top.length === 10);
  const s = normalizeHolders(load('sol-holders.json'));
  check('SOL top-10 59.6%', Math.abs(s.top10Pct - 59.5993) < 0.01, `got ${s.top10Pct}`);
  const f = normalizeHolders(load('fepe-holders.json'));
  check('FEPE top-10 ~41.8-42.8%', f.top10Pct > 40 && f.top10Pct < 45, `got ${f.top10Pct}`);
}
console.log('holders: garbage in -> null, not a crash');
{
  check('null -> null', normalizeHolders(null) === null);
  check('{} -> null', normalizeHolders({}) === null);
  check('empty holders -> null', normalizeHolders({ data: { attributes: { holders: [] } } }) === null);
}

console.log('pools: real onchain payload, base-token filter');
{
  const all = normalizePools(load('jup-pools.json'));
  check('JUP top pool is JUP / SOL', all[0].name === 'JUP / SOL', `got ${all[0].name}`);
  check('JUP top liquidity ~$1.46M', all[0].liquidityUsd > 1.4e6 && all[0].liquidityUsd < 1.5e6, `got ${all[0].liquidityUsd}`);
  check('pool_created_at kept', all[0].createdAt === '2024-03-19T03:11:43Z', `got ${all[0].createdAt}`);
  check('dex from relationships', all[0].dex === 'meteora', `got ${all[0].dex}`);
  check('sorted by liquidity desc', all.every((p, i) => i === 0 || p.liquidityUsd <= all[i - 1].liquidityUsd));

  const WSOL = 'So11111111111111111111111111111111111111112';
  const unfiltered = normalizePools(load('sol-pools.json'));
  check('unfiltered SOL top pool is NOT a SOL pool (MONERO / SOL)', unfiltered[0].name === 'MONERO / SOL', `got ${unfiltered[0].name}`);
  const filtered = normalizePools(load('sol-pools.json'), WSOL);
  check('base-filtered SOL top pool is SOL / USDC', filtered[0].name === 'SOL / USDC', `got ${filtered[0].name}`);
  check('base-filtered SOL liquidity ~$14.7M', filtered[0].liquidityUsd > 1.4e7 && filtered[0].liquidityUsd < 1.5e7, `got ${filtered[0].liquidityUsd}`);
  check('no quote pools leak through', filtered.every((p) => p.name.startsWith('SOL /')));

  const f = normalizePools(load('fepe-pools.json'), '5pw5jABqGauY2eM34yij1UxvX2r1HGtkqyWRuZF9pump');
  check('FEPE top pool FEPE / SOL', f[0].name === 'FEPE / SOL', `got ${f[0].name}`);
  check('FEPE pool has createdAt', !!f[0].createdAt, `got ${f[0].createdAt}`);
  check('FEPE $0 pool excluded (1 pool, not 2)', f.length === 1, `got ${f.length}`);
}
console.log('pools: garbage in -> []');
{
  check('null -> []', JSON.stringify(normalizePools(null)) === '[]');
  check('{} -> []', JSON.stringify(normalizePools({})) === '[]');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
