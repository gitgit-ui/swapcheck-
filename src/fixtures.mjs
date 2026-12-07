// Recorded demo data: real API responses, recorded 2026-12-07, labelled
// with the date wherever they are shown. Fixtures exist so the demo works
// end-to-end without an API key; they are never presented as live data.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = join(here, '..', 'data', 'fixtures');

export function listFixtures() {
  if (!existsSync(FIXTURE_DIR)) return [];
  return readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .sort();
}

/** Find a fixture key for user input (ticker, name or address). */
export function findFixtureKey(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (!existsSync(FIXTURE_DIR)) return null;
  const q = raw.toLowerCase();
  for (const key of listFixtures()) {
    try {
      const f = JSON.parse(readFileSync(join(FIXTURE_DIR, `${key}.json`), 'utf8'));
      const aliases = [key, ...(f.aliases || []), f.resolved?.symbol, f.resolved?.name, f.resolved?.address, f.resolved?.coingeckoId]
        .filter(Boolean)
        .map((a) => String(a).toLowerCase());
      if (aliases.includes(q)) return key;
    } catch {
      continue;
    }
  }
  return null;
}

export function loadFixture(key) {
  const path = join(FIXTURE_DIR, `${key}.json`);
  if (!existsSync(path)) return null;
  const f = JSON.parse(readFileSync(path, 'utf8'));
  // Pools are stored most-liquid-first; keep the stored order.
  return f;
}
