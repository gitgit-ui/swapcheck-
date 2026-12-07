// Rendering for SwapCheck — one renderer used by the CLI (text) and the
// web UI (HTML fragment). The page fetches /api/check?format=html and
// injects the fragment, so there is exactly one place that turns a check
// into markup.
import { esc, fmtUsd, fmtPct, fmtPctPlain, ageLabel } from './util.mjs';

const VERDICT_STYLE = {
  SAFE: { label: 'SAFE', color: '#059669', bg: '#ecfdf5', emoji: '✓' },
  CAUTION: { label: 'CAUTION', color: '#b45309', bg: '#fffbeb', emoji: '!' },
  AVOID: { label: 'AVOID', color: '#dc2626', bg: '#fef2f2', emoji: '✕' },
};

const STATUS_STYLE = {
  pass: { mark: '✓', color: '#059669', bg: '#ecfdf5', word: 'Looks fine' },
  warn: { mark: '!', color: '#b45309', bg: '#fffbeb', word: 'Be careful' },
  fail: { mark: '✕', color: '#dc2626', bg: '#fef2f2', word: 'Red flag' },
  unknown: { mark: '?', color: '#64748b', bg: '#f1f5f9', word: 'Unknown' },
};

function sourceTag(source, recordedAt, short = false) {
  if (source === 'live') return '<span class="tag tag-live">LIVE</span>';
  if (source === 'fixture') {
    if (short) return '<span class="tag tag-demo">DEMO DATA</span>';
    const d = recordedAt ? ` · recorded ${recordedAt.slice(0, 10)}` : '';
    return `<span class="tag tag-demo">DEMO DATA${esc(d)}</span>`;
  }
  return '<span class="tag tag-na">UNAVAILABLE</span>';
}

function keyNumbers(r) {
  const price = r.snapshot?.priceUsd ?? r.pools?.[0]?.priceUsd ?? null;
  const change = r.snapshot?.change24h ?? r.pools?.[0]?.change24h ?? null;
  const liq = r.pools?.[0]?.liquidityUsd ?? null;
  const top10 = r.holders?.top10Pct ?? null;
  return [
    { label: 'Price', value: price === null ? '—' : fmtUsd(price), source: r.snapshot ? (r.mode === 'fixture' ? 'fixture' : 'live') : (r.pools?.length ? (r.mode === 'fixture' ? 'fixture' : 'live') : 'unavailable') },
    { label: '24h change', value: change === null ? '—' : fmtPct(change), source: r.snapshot ? (r.mode === 'fixture' ? 'fixture' : 'live') : (r.pools?.length ? (r.mode === 'fixture' ? 'fixture' : 'live') : 'unavailable') },
    { label: 'Top-pool liquidity', value: liq === null ? '—' : fmtUsd(liq), source: r.pools?.length ? (r.mode === 'fixture' ? 'fixture' : 'live') : 'unavailable' },
    { label: 'Top-10 holders', value: top10 === null ? '—' : fmtPctPlain(top10), source: r.holders ? (r.mode === 'fixture' ? 'fixture' : 'live') : 'unavailable' },
  ];
}

export function renderResultHtml(r) {
  const v = VERDICT_STYLE[r.verdict];
  const name = r.resolved.name || r.resolved.symbol || r.input;
  const sub = [r.resolved.symbol, r.resolved.address ? `${r.resolved.address.slice(0, 4)}…${r.resolved.address.slice(-4)}` : null]
    .filter(Boolean).join(' · ');
  const recordedAt = r.fixture?.recordedAt || null;
  const modeLine = r.mode === 'fixture'
    ? `Demo data — real API responses recorded ${recordedAt ? recordedAt.slice(0, 10) : 'on 2026-12-07'}. Not live prices.`
    : 'Live data — just fetched from Coingecko and Solana.';
  const tiles = keyNumbers(r).map((t) => `
      <div class="tile">
        <div class="tile-label">${esc(t.label)}</div>
        <div class="tile-value">${esc(t.value)}</div>
        <div class="tile-source">${sourceTag(t.source, recordedAt, true)}</div>
      </div>`).join('');
  const rows = r.checks.map((c) => {
    const s = STATUS_STYLE[c.status];
    return `
      <div class="check">
        <div class="check-mark" style="color:${s.color};background:${s.bg}">${s.mark}</div>
        <div class="check-body">
          <div class="check-head"><strong>${esc(c.title)}</strong> <span class="check-word" style="color:${s.color}">${s.word}</span></div>
          <div class="check-plain">${esc(c.plain)}</div>
          <div class="check-line">${esc(c.headline)}</div>
          <div class="check-detail">${esc(c.detail)} ${sourceTag(c.source, recordedAt)}</div>
        </div>
      </div>`;
  }).join('');
  return `
  <section class="result" aria-live="polite">
    <div class="verdict" style="background:${v.bg};border-color:${v.color}">
      <div class="verdict-badge" style="background:${v.color}">${v.emoji}</div>
      <div>
        <div class="verdict-word" style="color:${v.color}">${v.label}</div>
        <div class="verdict-reason">${esc(r.reason)}</div>
        <div class="verdict-name">${esc(name)}${sub ? ` · <span class="muted">${esc(sub)}</span>` : ''}</div>
      </div>
    </div>
    <div class="tiles">${tiles}</div>
    <h2>The 6 checks</h2>
    <div class="checks">${rows}</div>
    <p class="mode-line">${esc(modeLine)}</p>
  </section>`;
}

/** Plain-text rendering for the CLI. */
export function renderText(r) {
  const lines = [];
  const name = r.resolved.name || r.resolved.symbol || r.input;
  lines.push(`SwapCheck — ${name}${r.resolved.symbol ? ` (${r.resolved.symbol})` : ''}`);
  lines.push(`Verdict: ${r.verdict}`);
  lines.push(r.reason);
  lines.push('');
  for (const c of r.checks) {
    const mark = { pass: '[ok]  ', warn: '[care]', fail: '[NO]  ', unknown: '[?]   ' }[c.status];
    lines.push(`${mark} ${c.title} — ${c.headline} [${c.source}]`);
    lines.push(`       ${c.detail}`);
  }
  lines.push('');
  const price = r.snapshot?.priceUsd ?? r.pools?.[0]?.priceUsd ?? null;
  const change = r.snapshot?.change24h ?? r.pools?.[0]?.change24h ?? null;
  lines.push(`Price: ${price === null ? '—' : fmtUsd(price)}  |  24h: ${change === null ? '—' : fmtPct(change)}  |  Top-pool liquidity: ${r.pools?.[0] ? fmtUsd(r.pools[0].liquidityUsd) : '—'}  |  Top-10 holders: ${r.holders ? fmtPctPlain(r.holders.top10Pct) : '—'}`);
  lines.push(r.mode === 'fixture'
    ? `Mode: DEMO DATA — recorded ${r.fixture?.recordedAt || '2026-12-07'}. Not live.`
    : 'Mode: LIVE — just fetched.');
  lines.push('Not financial advice. SwapCheck does not trade or hold funds.');
  return lines.join('\n');
}
