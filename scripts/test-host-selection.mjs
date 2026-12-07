// Host-selection tests for CoingeckoClient — mock fetch, no network.
// Run: node scripts/test-host-selection.mjs
// Verifies: host picked by key, header matches host, one retry on 400/10010
// or 401 onto the other host, no retry on 429/5xx, host sticks after settle.
import { CoingeckoClient } from '../src/clients.mjs';

let pass = 0;
let fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

function mockFetch(script) {
  // script: array of { ok: <value> } or { throw: { status, body } }
  const calls = [];
  let i = 0;
  const fn = async (url, opts) => {
    calls.push({ url, headers: opts?.headers || {} });
    const step = script[Math.min(i++, script.length - 1)];
    if (step.throw) {
      const e = new Error(`mock HTTP ${step.throw.status}`);
      e.status = step.throw.status;
      e.body = step.throw.body ?? null;
      throw e;
    }
    return step.ok;
  };
  return { fn, calls };
}

console.log('1. no key -> public host, no headers');
{
  const { fn, calls } = mockFetch([{ ok: { gecko_says: 'hi' } }]);
  const c = new CoingeckoClient(null, fn);
  const out = await c.ping();
  check('returns payload', out.gecko_says === 'hi');
  check('public host', calls[0].url.startsWith('https://api.coingecko.com/api/v3/ping'));
  check('no key header', !('x-cg-pro-api-key' in calls[0].headers) && !('x-cg-demo-api-key' in calls[0].headers));
}

console.log('2. key -> pro host + x-cg-pro-api-key');
{
  const { fn, calls } = mockFetch([{ ok: { gecko_says: 'hi' } }]);
  const c = new CoingeckoClient('KEY123', fn);
  await c.ping();
  check('pro host', calls[0].url.startsWith('https://pro-api.coingecko.com/api/v3/ping'));
  check('pro header', calls[0].headers['x-cg-pro-api-key'] === 'KEY123');
}

console.log('3. key rejected 400/10010 on pro -> retry once on public with demo header');
{
  const { fn, calls } = mockFetch([
    { throw: { status: 400, body: { status: { error_code: 10010 } } } },
    { ok: { gecko_says: 'hi' } },
  ]);
  const c = new CoingeckoClient('KEY123', fn);
  const out = await c.ping();
  check('returns payload after retry', out.gecko_says === 'hi');
  check('two calls', calls.length === 2, `got ${calls.length}`);
  check('second call on public host', calls[1].url.startsWith('https://api.coingecko.com/api/v3/'));
  check('second call demo header', calls[1].headers['x-cg-demo-api-key'] === 'KEY123');
  check('host sticks (third call still public)', await (async () => {
    await c.ping();
    return calls[2].url.startsWith('https://api.coingecko.com/api/v3/');
  })());
}

console.log('4. key rejected 401 on pro -> retry once on public');
{
  const { fn, calls } = mockFetch([
    { throw: { status: 401, body: null } },
    { ok: { ok: true } },
  ]);
  const c = new CoingeckoClient('KEY123', fn);
  await c.ping();
  check('two calls', calls.length === 2);
  check('second call on public host', calls[1].url.startsWith('https://api.coingecko.com/api/v3/'));
}

console.log('5. 429 -> throws, no host switch');
{
  const { fn, calls } = mockFetch([{ throw: { status: 429, body: null } }]);
  const c = new CoingeckoClient('KEY123', fn);
  let threw = false;
  try { await c.ping(); } catch (e) { threw = e.status === 429; }
  check('throws 429', threw);
  check('one call only', calls.length === 1);
}

console.log('6. 500 -> throws, no host switch');
{
  const { fn, calls } = mockFetch([{ throw: { status: 500, body: null } }]);
  const c = new CoingeckoClient('KEY123', fn);
  let threw = false;
  try { await c.ping(); } catch (e) { threw = e.status === 500; }
  check('throws 500', threw);
  check('one call only', calls.length === 1);
}

console.log('7. both hosts reject -> throws after exactly 2 calls');
{
  const { fn, calls } = mockFetch([
    { throw: { status: 400, body: { status: { error_code: 10010 } } } },
    { throw: { status: 401, body: null } },
  ]);
  const c = new CoingeckoClient('KEY123', fn);
  let threw = false;
  try { await c.ping(); } catch (e) { threw = e.status === 401; }
  check('throws the second error', threw);
  check('exactly 2 calls', calls.length === 2, `got ${calls.length}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
