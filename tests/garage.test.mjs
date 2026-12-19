// Regression: the menu car must still be visible after playing a match and coming back (it used to vanish at random).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from '../server/index.js';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const s = await startServer({ port: 0, dbFile: join(mkdtempSync(join(tmpdir(), 'ga-')), 'g.db'), quiet: true });
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
await ctx.addInitScript(() => { localStorage.setItem('turbo.server', 'local'); localStorage.setItem('turbo.settings', '{"quality":"low"}'); });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(`http://localhost:${s.port}`); await p.waitForTimeout(2000);
const shown = () => p.evaluate(() => { const v = turbo.view; let on = !!v.garageCar; for (let o = v.garageCar; o && on; o = o.parent) if (!o.visible) on = false; return on && v.garageCar.parent === v.garage && v.garage.parent === v.root && v.root.parent === v.scene; });
assert(await shown(), 'car visible at start');
for (let i = 0; i < 2; i++) {
  await p.click('button:has-text("Play")'); await p.click('button:has-text("easy")');
  await p.waitForFunction(() => turbo.game?.match.phase === 'play', null, { timeout: 90000 });
  await p.keyboard.press('Escape'); await p.click('button:has-text("Leave match")'); await p.waitForTimeout(1200);
  assert(await shown(), 'car visible after leaving match #' + (i + 1));
}
assert.deepStrictEqual(errs, []); console.log('✔ menu car stays visible after matches'); await b.close(); await s.close(); process.exit(0);
