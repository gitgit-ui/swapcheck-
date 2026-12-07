// Render UI screenshots with headless Chromium (from the Playwright cache).
// Usage:
//   node server.mjs &            (in another shell, or set SWAPCHECK_URL)
//   node scripts/screenshot.mjs [sol|jup|fepe|ray|wif ...]   (default: all)
// Screenshots land in screenshots/check-<key>.png. The page auto-runs the
// check from ?input=, and --virtual-time-budget waits for the fetch.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..');
const CHROME = join(process.env.HOME, '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome');
const BASE = process.env.SWAPCHECK_URL || 'http://localhost:3000';
const OUT_DIR = join(ROOT, 'screenshots');

if (!existsSync(CHROME)) {
  console.error(`Chromium not found at ${CHROME}. Install Playwright browsers first.`);
  process.exit(1);
}

const keys = process.argv.slice(2).length ? process.argv.slice(2) : ['sol', 'jup', 'fepe', 'ray', 'wif'];
mkdirSync(OUT_DIR, { recursive: true });
for (const key of keys) {
  const out = join(OUT_DIR, `check-${key}.png`);
  const url = `${BASE}/?input=${key.toUpperCase()}`;
  execFileSync(CHROME, [
    '--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--screenshot=${out}`, '--window-size=800,2150',
    '--virtual-time-budget=9000', url,
  ], { stdio: 'inherit' });
  console.log(`${key}: ${out}`);
}
console.log('done.');
