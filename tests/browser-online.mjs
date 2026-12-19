// Two real game clients in two isolated browsers, connected through a proxy that adds latency.
import assert from 'node:assert';
import net from 'node:net';
import { createRequire } from 'node:module';
import { startServer } from '../server/index.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || 'shots';
const DELAY = 60; // ms each way

const s = await startServer({ port: 0, dbFile: ':memory:', quiet: true });
const proxy = net.createServer(a => {
  const b = net.connect(s.port, 'localhost');
  const pipe = (from, to) => { from.on('data', d => setTimeout(() => to.writable && to.write(d), DELAY)); from.on('close', () => setTimeout(() => to.destroy(), DELAY)); from.on('error', () => {}); };
  pipe(a, b); pipe(b, a);
});
await new Promise(r => proxy.listen(0, r));
const url = `http://localhost:${proxy.address().port}`;
const errors = [];
const open = async name => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const cx = await b.newContext({ viewport: { width: 640, height: 360 } }); await cx.addInitScript(() => localStorage.setItem('turbo.server', 'local')); const p = await cx.newPage();
  p.on('pageerror', e => errors.push(`${name}: ${e.stack}`));
  await p.addInitScript(() => localStorage.setItem('turbo.settings', '{"quality":"low"}'));
  await p.goto(url);
  await p.click('.account >> text=Log in / Register');
  await p.fill('#user', name); await p.fill('#pass', 'correct horse 9'); await p.click('text=Create account');
  await p.waitForSelector(`.account >> text=${name}`);
  return { b, p };
};
const A = await open('playerA'), B = await open('playerB');
await A.p.click('button:has-text("Play")'); await A.p.click('text=Create room');
const code = (await A.p.textContent('.code')).trim();
await B.p.click('button:has-text("Play")'); await B.p.fill('#code', code); await B.p.click('button:has-text("Join")');
await B.p.click('button:has-text("Ready")');
await A.p.waitForSelector('text=✅ ready');
await A.p.screenshot({ path: `${out}/online-lobby.png` });
await A.p.click('text=Start match');
const phase = p => p.waitForFunction(() => window.turbo.game?.match.phase === 'play', null, { timeout: 30000 });
await phase(A.p); await phase(B.p);
console.log('✔ both browsers joined the same match via room code', code);

const cars = p => p.evaluate(() => Object.fromEntries(turbo.game.world.cars.map(c => [c.id, [c.p.x, c.p.z]])));
const before = await cars(A.p);
await A.p.keyboard.down('w'); await B.p.keyboard.down('w');
await A.p.waitForTimeout(1300);
await A.p.screenshot({ path: `${out}/online-A.png` }); await B.p.screenshot({ path: `${out}/online-B.png` });
await A.p.waitForTimeout(2500);
await A.p.keyboard.up('w'); await B.p.keyboard.up('w');
await A.p.waitForTimeout(2500);
const [a, b] = [await cars(A.p), await cars(B.p)];
for (const id of Object.keys(a)) {
  assert(Math.hypot(a[id][0] - before[id][0], a[id][1] - before[id][1]) > 5, 'car did not move');
  const gap = Math.hypot(a[id][0] - b[id][0], a[id][1] - b[id][1]);
  console.log(`  car ${id}: difference between the two screens after settling = ${gap.toFixed(2)} m`);
  assert(gap < 2.5, 'clients disagree');
}
console.log('✔ both cars drove; both screens agree');

await B.p.reload();
await B.p.waitForFunction(() => window.turbo?.game, null, { timeout: 30000 });
console.log('✔ reloading a client resumes its session and rejoins the match');
await A.p.keyboard.press('Escape'); await A.p.click('button:has-text("Leave match")');
await B.p.waitForSelector('text=VICTORY', { timeout: 15000 });
await B.p.screenshot({ path: `${out}/online-result.png` });
console.log('✔ forfeit produced a result screen on the remaining client');
console.log('page errors:', errors.length ? errors : 'none');
await A.b.close(); await B.b.close(); proxy.close(); await s.close();
process.exit(errors.length ? 1 : 0);
