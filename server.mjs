// SwapCheck web server — node:http, zero dependencies.
// Routes:
//   GET /                          the single-page UI (public/index.html)
//   GET /api/health                { ok, hasKey, mode } — no live check
//   GET /api/check?input=SOL&mode=auto&format=json|html
//                                  the check; format=html returns the
//                                  result fragment (the page injects it).
// The API key comes from COINGECKO_API_KEY (env) or a .env file next to it.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotenv } from './src/dotenv.mjs';
loadDotenv();
import { buildCheck } from './src/check.mjs';
import { renderResultHtml } from './src/render.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = join(here, 'public');

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        hasKey: Boolean(process.env.COINGECKO_API_KEY),
        mode: process.env.COINGECKO_API_KEY ? 'live-capable' : 'demo (no key)',
      }));
      return;
    }
    if (url.pathname === '/api/check') {
      const input = url.searchParams.get('input') || '';
      const mode = url.searchParams.get('mode') || 'auto';
      const format = url.searchParams.get('format') || 'json';
      if (!['auto', 'live', 'fixture'].includes(mode)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `Unknown mode "${mode}". Use live, fixture or auto.` }));
        return;
      }
      try {
        const result = await buildCheck(input, { mode });
        if (format === 'html') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderResultHtml(result));
        } else {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        }
      } catch (e) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
      return;
    }
    // Static files from public/ (index.html at /).
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const file = join(PUBLIC_DIR, rel);
    if (!file.startsWith(PUBLIC_DIR) || !existsSync(file)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, () => {
  console.log(`SwapCheck running at http://localhost:${PORT}`);
  console.log(`Coingecko API key: ${process.env.COINGECKO_API_KEY ? 'set (live onchain data)' : 'not set (demo data for holders; live prices/pools)'}`);
});
