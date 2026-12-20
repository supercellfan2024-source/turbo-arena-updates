// Android OTA: the page downloads a newer manifest, verifies hashes, caches it, and the service worker serves it after reload.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { startServer } from '../server/index.js';
import { mkdtempSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { createHash } from 'node:crypto';
const s = await startServer({ port: 0, dbFile: join(mkdtempSync(join(tmpdir(), 'ota-')), 's.db'), quiet: true });
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
await ctx.addInitScript(() => localStorage.setItem('turbo.server', 'local'));
const p = await ctx.newPage(); const errs = []; p.on('console', m => /OTA/.test(m.text()) && console.log(m.text())); p.on('pageerror', e => errs.push(e.message));
const marker = Buffer.from('/* OTA-MARKER */\nexport const ota = 1;\n'), sha = createHash('sha256').update(marker).digest('hex');
let bad = false;
await p.route('https://raw.githubusercontent.com/**', r => {
  const u = r.request().url();
  if (u.endsWith('ota.json')) return r.fulfill({ json: { version: 21, files: [{ path: '/ota-marker.js', src: 'client/ota-marker.js', sha: bad ? 'deadbeef' : sha, type: 'text/javascript' }] } });
  return r.fulfill({ body: marker, headers: { 'access-control-allow-origin': '*' } });
});
const url = `http://localhost:${s.port}/?ota=1`;
// 1) a corrupt download must not be applied
bad = true; await p.goto(url); await p.waitForTimeout(3000); await p.evaluate(() => navigator.serviceWorker.ready);
if (await p.evaluate(async () => (await caches.keys()).some(k => k.startsWith('ota-') && !k.endsWith('-tmp')))) throw new Error('corrupt update was applied');
// 2) a good one is applied and then served by the service worker
bad = false; await p.reload(); await p.waitForSelector('.toast:has-text("updated to v21")', { timeout: 15000 });
await p.reload(); await p.waitForTimeout(1500);
const got = await p.evaluate(async () => (await fetch('/ota-marker.js')).text());
if (!got.includes('OTA-MARKER')) throw new Error('service worker did not serve the downloaded file: ' + got.slice(0, 80));
const ver = await p.evaluate(async () => (await fetch('/version.json').then(r => r.json())).version);
if (ver !== 21 || false) throw new Error('version after OTA is ' + ver);
if (errs.length) throw new Error(errs.join(';'));
console.log('✔ OTA: corrupt download rejected, good one cached and served by the service worker');
await b.close(); await s.close(); process.exit(0);
