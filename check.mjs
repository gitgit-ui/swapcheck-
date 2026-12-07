// SwapCheck CLI — run a pre-swap check from the terminal.
// Usage:
//   node check.mjs SOL [--json] [--mode live|fixture|auto]
//   node check.mjs <solana-address> [--json]
// The API key comes from COINGECKO_API_KEY (env) or a .env file next to it.
import { loadDotenv } from './src/dotenv.mjs';
loadDotenv();
import { buildCheck } from './src/check.mjs';
import { renderText } from './src/render.mjs';

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith('--'));
const json = args.includes('--json');
let mode = 'auto';
const modeIdx = args.findIndex((a) => a === '--mode' || a.startsWith('--mode='));
if (modeIdx >= 0) {
  const a = args[modeIdx];
  mode = a.startsWith('--mode=') ? a.slice(7) : args[modeIdx + 1];
}
if (!input) {
  console.error('Usage: node check.mjs <ticker-or-address> [--json] [--mode live|fixture|auto]');
  process.exit(2);
}
if (!['auto', 'live', 'fixture'].includes(mode)) {
  console.error(`Unknown mode "${mode}". Use live, fixture or auto.`);
  process.exit(2);
}
try {
  const result = await buildCheck(input, { mode });
  if (json) console.log(JSON.stringify(result, null, 2));
  else console.log(renderText(result));
} catch (e) {
  console.error(`Check failed: ${e.message}`);
  process.exit(1);
}
