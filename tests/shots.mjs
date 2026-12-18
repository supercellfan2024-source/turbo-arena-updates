// Screenshot smoke test of the single-player client; fails on any page error.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { startServer } from '../server/index.js';
const out = process.argv[2] || 'shots';
const s = await startServer({ port: 0, dbFile: ':memory:', quiet: true });
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
p.on('pageerror', e => errors.push(e.stack));
p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
await p.goto(`http://localhost:${s.port}`);
const shot = async n => { await p.waitForTimeout(1500); await p.screenshot({ path: `${out}/${n}.png` }); };
await shot('menu');
await p.click('text=Garage'); await shot('garage');
for (const car of ['Comet', 'Bulwark', 'Viper', 'Nomad']) await p.click(`button:has-text("${car}")`);
await p.click('text=Paint & wheels'); await p.click('button.swatch >> nth=2'); await shot('custom');
await p.click('text=← Back');
await p.click('text=Settings'); await shot('settings'); await p.click('text=← Back');
for (const st of ['neon', 'sunset', 'cyber']) {
  await p.click('button:has-text("Training")'); await p.selectOption('#tst', st); await p.click('text=Free play');
  await p.keyboard.down('w'); await p.waitForTimeout(2500); await p.keyboard.up('w'); await shot(st);
  await p.keyboard.press('Escape'); await p.click('text=Leave match');
}
await p.click('button:has-text("Play")'); await p.click('button:has-text("2v2")'); await p.click('button:has-text("hard")');
await p.waitForTimeout(9000); await shot('botmatch');
console.log(await p.evaluate(() => ({ phase: turbo.game.match.phase, t: turbo.game.match.time })));
await p.keyboard.press('Escape'); await shot('pause'); await p.click('text=Restart match'); await p.keyboard.press('Escape'); await p.click('text=Leave match');
console.log('errors:', errors.length ? errors.slice(0, 8) : 'none');
await b.close(); await s.close();
process.exit(errors.length ? 1 : 0);
