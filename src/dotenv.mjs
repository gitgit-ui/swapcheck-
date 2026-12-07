// Zero-dependency .env loader.
// Reads KEY=VALUE lines from a .env file (same directory as the caller passes
// in, defaulting to <project root>/.env) and sets process.env for keys that
// are not already set. Never overwrites an existing env var, never prints
// values. Lines starting with # and blank lines are ignored; quotes around
// a value are stripped.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function loadDotenv(envPath) {
  const here = dirname(fileURLToPath(import.meta.url));
  const path = envPath || join(here, '..', '.env');
  if (!existsSync(path)) return { loaded: false, path };
  const keys = [];
  for (const raw of readFileSync(path, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
      keys.push(key);
    }
  }
  return { loaded: true, path, keys };
}
