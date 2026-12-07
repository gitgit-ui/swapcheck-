// Verdict review: run every recorded fixture through buildCheck and print
// the full result for HUMAN review. Run: node scripts/test-verdicts.mjs
// This is not a pass/fail test — read the output and judge whether each
// verdict, headline and number is correct and plain enough for a newcomer.
import { buildCheck } from '../src/check.mjs';
import { listFixtures } from '../src/fixtures.mjs';

for (const key of listFixtures()) {
  const r = await buildCheck(key, { mode: 'fixture' });
  const fails = r.checks.filter((c) => c.status === 'fail').length;
  const warns = r.checks.filter((c) => c.status === 'warn').length;
  const unknowns = r.checks.filter((c) => c.status === 'unknown').length;
  console.log(`\n===== ${key.toUpperCase()} — ${r.resolved.name} (${r.resolved.symbol}) =====`);
  console.log(`VERDICT: ${r.verdict}  (${fails} fail, ${warns} warn, ${unknowns} unknown)`);
  console.log(`reason: ${r.reason}`);
  console.log(`mode: ${r.mode} | recorded: ${r.fixture.recordedAt}`);
  for (const c of r.checks) {
    console.log(`  [${c.status.toUpperCase().padEnd(7)}] ${c.title} (${c.source})`);
    console.log(`          ${c.headline}`);
    console.log(`          ${c.detail}`);
  }
}
