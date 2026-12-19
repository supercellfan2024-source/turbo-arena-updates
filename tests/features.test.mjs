// Remaining features: training with friends, kick, leaderboards, season rollover, offline end screen.
import assert from 'node:assert';
import { createRequire } from 'node:module';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const s = await startServer({ port: 0, dbFile: ':memory:', quiet: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const client = async name => {
  const ws = new WebSocket(`ws://localhost:${s.port}/ws`), log = [];
  ws.on('message', d => log.push(JSON.parse(d)));
  await new Promise(r => ws.once('open', r));
  const c = { log, send: m => ws.send(JSON.stringify(m)), last: t => log.filter(m => m.t === t).at(-1), ws };
  c.send({ t: 'register', username: name, password: 'password123', region: 'EU' }); await sleep(250);
  c.id = c.last('auth').profile.id;
  return c;
};
const A = await client('host1'), B = await client('guest1');
A.send({ t: 'room.create', settings: { mode: 'training', size: 3 } }); await sleep(100);
B.send({ t: 'room.join', code: A.last('room').code }); await sleep(100);
A.send({ t: 'room.kick', user: B.id }); await sleep(100);
assert.strictEqual(B.last('room').code, null); console.log('✔ host can kick');
B.send({ t: 'room.join', code: A.last('room').code }); await sleep(100);
B.send({ t: 'room.ready', ready: true }); await sleep(100);
A.send({ t: 'room.start' }); await sleep(300);
assert.strictEqual(B.last('match.start').mode, 'training');
B.send({ t: 'match.resetBall' }); await sleep(200);
const ball = B.last('s').s.b; assert(ball[1] > 2, 'ball not reset'); console.log('✔ training with friends starts; shared ball reset works');
A.send({ t: 'match.leave' }); B.send({ t: 'match.leave' });

s.db.run('UPDATE users SET placements=0, season_wins=3, mmr=1320 WHERE id=?', A.id);
for (const scope of ['global', 'region', 'friends']) {
  A.send({ t: 'leaderboard', scope }); await sleep(100);
  assert.strictEqual(A.last('leaderboard').rows[0].username, 'host1');
}
console.log('✔ global, regional and friends leaderboards');
s.db.run("UPDATE meta SET v=? WHERE k='seasonStart'", String(Date.now() - 100 * 86400000));
A.send({ t: 'profile' }); await sleep(100); A.send({ t: 'profile' }); await sleep(100);
const p = A.last('profile').profile;
assert(p.season.season === 2 && p.mmr === 1160 && p.placements === 5 && p.rewards[0].title === 'Season 1 Champion');
console.log('✔ season rollover: reward granted, rating soft reset');

const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx0 = await b.newContext({ viewport: { width: 640, height: 360 } }); await ctx0.addInitScript(() => localStorage.setItem('turbo.server', 'local')); const page = await ctx0.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => localStorage.setItem('turbo.settings', '{"quality":"low"}'));
await page.goto(`http://localhost:${s.port}`);
await page.click('button:has-text("Play")'); await page.click('button:has-text("easy")');
await page.waitForFunction(() => turbo.game.match.phase === 'play', null, { timeout: 60000 });
await page.evaluate(() => { const m = turbo.game.match; m.score = [1, 0]; m.time = 0.05; m.world.ball.p = { x: 20, y: 1.7, z: 0 }; m.world.ball.v = { x: 0, y: 0, z: 0 }; });
await page.waitForSelector('text=VICTORY', { timeout: 30000 });
await page.click('text=Rematch');
assert.strictEqual(await page.evaluate(() => turbo.game.match.score.join()), '0,0');
await page.keyboard.press('Escape'); await page.click('button:has-text("Settings")');
await page.click('tr:has-text("Jump") button'); await page.keyboard.press('j');
assert(await page.isVisible('tr:has-text("Jump") >> text=KeyJ'));
await page.keyboard.press('Escape'); await page.click('button:has-text("Leave match")');
assert.deepStrictEqual(errors, []);
console.log('✔ offline victory screen, rematch, pause, key rebinding');
await b.close(); A.ws.close(); B.ws.close(); await s.close(); process.exit(0);
