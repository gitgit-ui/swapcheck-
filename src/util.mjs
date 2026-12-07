// Shared helpers — plain fetch, zero dependencies.
// fetchJSON: timeout + one retry on 429 (with Retry-After) and on 5xx.
export async function fetchJSON(url, { timeoutMs = 15000, headers = {}, retries = 1 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers, signal: ctrl.signal });
      if (res.status === 429) {
        const wait = Math.min(15000, (Number(res.headers.get('retry-after')) || 5) * 1000);
        const err = new Error(`HTTP 429 for ${url}`);
        err.status = 429;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, wait));
          lastErr = err;
          continue;
        }
        throw err;
      }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} for ${url}`);
        err.status = res.status;
        try {
          err.body = await res.json();
        } catch {
          err.body = null;
        }
        throw err;
      }
      return await res.json();
    } catch (e) {
      lastErr = e;
      if (e.status === 429) continue;
      if (attempt < retries && (e.name === 'AbortError' || e.status >= 500)) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      throw e;
    } finally {
      clearTimeout(t);
    }
  }
  throw lastErr;
}

/** True for a base58 Solana address (32–44 chars, no 0/O/I/l). */
export function isSolanaAddress(s) {
  return typeof s === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
}

export function fmtUsd(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(2)}K`;
  if (abs >= 1) return `$${n.toFixed(digits)}`;
  if (abs >= 0.01) return `$${n.toFixed(4)}`;
  // Tiny prices (meme tokens): plain decimals, never "$2.5e-5" — a newcomer
  // should be able to read the number.
  const decimals = Math.min(10, Math.max(4, Math.ceil(-Math.log10(abs)) + 2));
  return `$${n.toFixed(decimals)}`;
}

export function fmtNum(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: digits });
}

export function fmtPct(n, digits = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

export function fmtPctPlain(n, digits = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${n.toFixed(digits)}%`;
}

/** "3 days ago" / "5 hours ago" / "just now" for an ISO date. */
export function ageLabel(iso, now = Date.now()) {
  if (!iso) return null;
  const ms = now - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} mo ago`;
  return `${Math.floor(months / 12)} yr ago`;
}

/** Whole days between an ISO date and now (null when unknown). */
export function ageDays(iso, now = Date.now()) {
  if (!iso) return null;
  const ms = now - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  return Math.floor(ms / 86400000);
}

/** Escape text for HTML output. */
export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
