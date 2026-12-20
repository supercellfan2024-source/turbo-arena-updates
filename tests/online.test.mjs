// End-to-end online test: separate WebSocket clients against a real server.
// Each client only sends inputs and only sees what the server sends back.
// Run against your own deployment too:  SERVER=wss://host/ws node tests/online.test.mjs
import assert from 'node:assert';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
import { Match, applySnapshot } from '../shared/match.js';
import { Bot } from '../shared/bots.js';
import { CAR, DEFAULT_LOADOUT } from '../shared/constants.js';

const remote = process.env.SERVER;
const server = remote ? null : await startServer({ port: 0, dbFile: ':memory:', quiet: true, graceMs: 2500, countEmptyMs: 1500 });
const URL_ = remote || `ws://localhost:${server.port}/ws`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const run = Date.now().toString(36).slice(-5);
const all = [];

class Client {
  constructor(name) { this.name = `${name}_${run}`; this.log = []; this.seq = 0; this.snaps = new Map(); this.events = []; all.push(this); }
  open() {
    this.ws = new WebSocket(URL_);
    this.ws.on('message', d => this.receive(JSON.parse(d)));
    return new Promise((ok, fail) => { this.ws.once('open', ok); this.ws.once('error', fail); });
  }
  receive(m) {
    if (m.t === 's') {
      this.snap = m.s; this.snaps.set(m.s.k, m.s);
      if (this.sim) applySnapshot(this.sim.world, m.s), Object.assign(this.sim, { phase: m.s.ph, tick: m.s.k });
      return;
    }
    if (m.t === 'match.events') { this.events.push(...m.events); return; }
    if (m.t === 'auth') { this.token = m.token; this.id = m.profile.id; }
    if (m.t === 'auth' || m.t === 'me') this.profile = m.profile;
    if (m.t === 'match.start') {
      this.start = m; this.snap = m.snapshot; this.seq = m.seq; this.events = []; this.snaps = new Map(); this.result = null;
      this.sim = new Match(m.players, { duration: m.duration }); applySnapshot(this.sim.world, m.snapshot);
    }
    if (m.t === 'match.result') { this.result = m; this.driving = false; }
    this.log.push(m);
    this.waiter?.();
  }
  send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  async wait(type, pred = () => true, ms = 8000) {
    const end = Date.now() + ms;
    for (;;) {
      const i = this.log.findIndex(m => m.t === type && pred(m));
      if (i >= 0) return this.log.splice(i, 1)[0];
      if (Date.now() > end) throw new Error(`${this.name}: timed out waiting for "${type}"; last: ${JSON.stringify(this.log.slice(-3)).slice(0, 400)}`);
      await sleep(10);
    }
  }
  async register() { await this.open(); this.send({ t: 'register', username: this.name, password: 'correct horse 9', region: 'SA' }); await this.wait('auth'); return this; }
  // drive with the soccer AI, using nothing but server snapshots
  drive(on = true) {
    this.driving = on;
    if (!on) return this.send({ t: 'in', seq: ++this.seq, i: {} });
    this.bot = new Bot(this.start.you, 'hard');
  }
  tick() { if (this.driving && this.start) this.send({ t: 'in', seq: ++this.seq, i: this.bot.update(this.sim, 1 / 60) }); }
}
const driver = setInterval(() => all.forEach(c => c.tick()), 1000 / 60);
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timed out: ' + what); await sleep(20); } };
const ok = msg => console.log('  ✔', msg);
const carOf = (c, id) => c.snap.c.find(a => a[0] === id);

console.log('Turbo Arena online tests against', URL_);
const A = await new Client('ana').register();
const B = await new Client('beto').register();
ok('1. two separate clients connected to one server and created accounts');

// ---- 8/9: private rooms ----
A.send({ t: 'room.create', settings: { size: 1, duration: 60, stadium: 'cyber' } });
const room = await A.wait('room', m => m.code);
assert.match(room.code, /^[A-Z2-9]{6}$/);
ok(`8. private room created with code ${room.code}`);
B.send({ t: 'room.join', code: 'ZZZZZ0' }); await B.wait('error');
B.send({ t: 'room.join', code: room.code.toLowerCase() });
await A.wait('room', m => m.members.length === 2);
B.send({ t: 'room.start' }); await B.wait('error', m => /host/.test(m.text));
A.send({ t: 'room.start' }); await A.wait('error', m => /ready/.test(m.text));
ok('9. second client joined by code; only the host can start, and only when everyone is ready');
B.send({ t: 'room.ready', ready: true }); await A.wait('room', m => m.members.some(x => x.ready));
A.send({ t: 'room.start' });
await A.wait('match.start'); await B.wait('match.start');

// ---- 2/3: both drive and hit the ball ----
await until(() => A.snap.ph === 'play', 6000, 'kickoff');
const from = [A.start.you, B.start.you].map(id => carOf(A, id).slice(1, 4));
A.drive(); B.drive();
await sleep(700);
[A.start.you, B.start.you].forEach((id, i) => {
  const p = carOf(A, id);
  assert(Math.hypot(p[1] - from[i][0], p[3] - from[i][2]) > 3, 'car did not move');
});
ok('2. both players drove at the same time');
await until(() => [A, B].every(c => c.events.some(e => e.type === 'touch' && e.id === c.start.you)), 60000, 'both touch the ball');
ok('3. both players hit the same ball (touches confirmed by the server, seen by both)');

// identical authoritative state on both clients
const k = [...A.snaps.keys()].reverse().find(k => B.snaps.has(k));
assert.deepStrictEqual(A.snaps.get(k), B.snaps.get(k));
ok(`5. timer and world state identical on both clients (tick ${k}, ${A.snaps.get(k).tm}s left)`);

// ---- anti-cheat ----
B.drive(false);
for (let i = 0; i < 20; i++) { B.send({ t: 'in', seq: ++B.seq, i: { t: 999, s: 'x', b: 1 } }); await sleep(16); }
const bc = carOf(B, B.start.you);
assert(Math.hypot(bc[8], bc[9], bc[10]) <= CAR.maxSpeed + 25, 'speed hack accepted'); // goal blasts may add speed briefly
B.send({ t: 'match.result', winner: 1 }); B.send({ t: 's', s: { sc: [0, 99] } });
await sleep(100); assert(!B.result && B.snap.sc[1] < 20);
ok('anti-cheat: inputs clamped, client-sent results and state ignored');

// ---- 4: goals ----
await until(() => A.events.some(e => e.type === 'goal'), 120000, 'a goal');
const goal = A.events.find(e => e.type === 'goal');
await until(() => B.events.some(e => e.type === 'goal'), 2000, 'goal on B');
assert.deepStrictEqual(B.events.find(e => e.type === 'goal'), goal);
await sleep(150);
assert.deepStrictEqual(A.snap.sc, B.snap.sc);
ok(`4. goal for team ${goal.team} synchronised, score ${A.snap.sc.join('-')} on both clients`);

// ---- 6/7: disconnect and reconnect ----
const tokenB = B.token;
B.ws.terminate();
await A.wait('match.presence', m => m.connected === false);
ok('6. disconnect detected and announced to the other player');
await sleep(600);
await B.open(); B.send({ t: 'resume', token: tokenB });
await B.wait('auth');
const again = await B.wait('match.start', m => m.resumed);
assert.deepStrictEqual(again.snapshot.sc, A.snap.sc);
await A.wait('match.presence', m => m.connected === true);
ok('7. reconnected into the same match with the current score');
A.log.length = 0;
A.send({ t: 'match.leave' });
const forfeited = await B.wait('match.result');
assert.strictEqual(forfeited.winner, B.start.players.find(p => p.id === B.start.you).team);
assert.deepStrictEqual(forfeited.deltas, {}); // private games never change rating
A.driving = B.driving = false;
A.send({ t: 'room.leave' }); B.send({ t: 'room.leave' });
await sleep(200); A.log.length = B.log.length = 0;

// ---- 10: matchmaking + ranked ----
A.send({ t: 'queue.join', playlist: 'ranked', size: 1 }); await A.wait('queue', m => m.state === 'searching');
A.send({ t: 'queue.join', playlist: 'ranked', size: 1 }); await A.wait('error', m => /already/.test(m.text));
A.send({ t: 'queue.cancel' }); await A.wait('queue', m => m.state === 'idle');
ok('matchmaking: duplicate request rejected, search can be cancelled');
A.send({ t: 'queue.join', playlist: 'ranked', size: 1 }); B.send({ t: 'queue.join', playlist: 'ranked', size: 1 });
const [ma, mb] = [await A.wait('match.start'), await B.wait('match.start')];
assert.notStrictEqual(ma.players.find(p => p.id === ma.you).team, mb.players.find(p => p.id === mb.you).team);
ok('10. matchmaking paired the two clients on opposite teams, no IP addresses involved');
B.send({ t: 'match.leave' });
const rr = await A.wait('match.result');
assert(rr.deltas[A.id] > 0 && rr.deltas[B.id] < 0);
A.send({ t: 'profile' });
const prof = (await A.wait('profile')).profile;
assert(prof.mmr > 1000 && prof.wins === 1 && prof.placements === 4 && prof.history.length === 2);
ok(`ranked: server moved MMR (${rr.deltas[A.id]} / ${rr.deltas[B.id]}), placements and history saved`);

// ---- new modes in matchmaking: same mode pairs up, different modes never do ----
await sleep(300); A.log.length = B.log.length = 0;
A.send({ t: 'queue.join', playlist: 'casual', size: 1, rules: 'hoops' }); await A.wait('queue', m => m.state === 'searching' && m.rules === 'hoops');
B.send({ t: 'queue.join', playlist: 'casual', size: 1, rules: 'volley' }); await B.wait('queue', m => m.state === 'searching');
await sleep(600); assert(!A.log.some(m => m.t === 'match.start') && !B.log.some(m => m.t === 'match.start'), 'different modes must not pair');
B.send({ t: 'queue.cancel' }); await B.wait('queue', m => m.state === 'idle');
B.send({ t: 'queue.join', playlist: 'casual', size: 1, rules: 'hoops' });
const [h1, h2] = [await A.wait('match.start'), await B.wait('match.start')];
assert.equal(h1.rules, 'hoops'); assert.equal(h2.rules, 'hoops');
ok('casual Hoops matchmaking pairs two clients (a Volley searcher is not matched into it)');
B.send({ t: 'match.leave' }); await A.wait('match.result');
A.send({ t: 'queue.join', playlist: 'ranked', size: 1, rules: 'volley' }); await A.wait('queue', m => m.state === 'searching' && m.rules === 'soccer');
A.send({ t: 'queue.cancel' }); await A.wait('queue', m => m.state === 'idle');
ok('ranked ignores the mode and stays soccer');

// ---- duplicate session ----
const A2 = new Client('ana'); await A2.open();
A2.send({ t: 'login', username: A.name, password: 'correct horse 9' });
await A2.wait('auth'); await A.wait('kicked');
ok('duplicate login: the older session is disconnected');
A2.send({ t: 'login', username: A.name, password: 'wrong password' }); await A2.wait('error');
ok('wrong password rejected');

// ---- friends, party, 2v2 and 3v3 ----
const C = await new Client('caro').register(), D = await new Client('dani').register();
C.send({ t: 'friends.add', username: D.name });
await D.wait('friends', m => m.requests.length === 1);
D.send({ t: 'friends.answer', user: C.id, accept: true });
await C.wait('friends', m => m.friends.some(f => f.id === D.id && f.status === 'online'));
C.send({ t: 'party.invite', user: D.id }); await D.wait('invite');
D.send({ t: 'party.accept', user: C.id }); await C.wait('party', m => m.members.length === 2);
ok('friends: request, accept, online status, party invite');
B.log.length = A2.log.length = C.log.length = D.log.length = 0;
C.send({ t: 'queue.join', playlist: 'casual', size: 2 });
A2.send({ t: 'queue.join', playlist: 'casual', size: 2 }); B.send({ t: 'queue.join', playlist: 'casual', size: 2 });
const starts = await Promise.all([A2, B, C, D].map(c => c.wait('match.start')));
const teamOf = m => m.players.find(p => p.id === m.you).team;
assert.strictEqual(teamOf(starts[2]), teamOf(starts[3]));
assert.strictEqual(starts.filter(m => teamOf(m) === 0).length, 2);
ok('party matchmaking: 2v2 with four clients, party kept on one team');
for (const c of [A2, B, C, D]) c.send({ t: 'match.leave' });
await sleep(400);
const E = await new Client('eli').register(), F = await new Client('fede').register();
const six = [A2, B, C, D, E, F];
C.send({ t: 'party.leave' }); await sleep(100); six.forEach(c => { c.log.length = 0; });
for (const c of six) c.send({ t: 'queue.join', playlist: 'casual', size: 3 });
const s6 = await Promise.all(six.map(c => c.wait('match.start')));
assert.strictEqual(s6.filter(m => teamOf(m) === 0).length, 3);
ok('3v3 matchmaking with six clients');
for (const c of six) c.ws.terminate();
if (server) {
  const health = async () => (await fetch(`http://localhost:${server.port}/health`)).json();
  await sleep(3000);
  const h = await health();
  assert.strictEqual(h.matches, 0);
  ok('abandoned match cleaned up automatically; /health responds');
  const row = server.db.get('SELECT hash,salt FROM users LIMIT 1');
  assert(row.hash.length === 128 && !JSON.stringify(server.db.all('SELECT * FROM users')).includes('correct horse'));
  ok('passwords stored only as salted scrypt hashes');
}
{ // an account with no live match is told so on (re)connect, so a client never sits in a dead match
  const G = await new Client('gina').register();
  await G.wait('match.none');
  G.ws.close(); await sleep(200);
  const G2 = new Client('gina2'); G2.name = G.name; await G2.open(); G2.send({ t: 'login', username: G.name, password: 'correct horse 9' }); await G2.wait('auth'); await G2.wait('match.none');
  ok('2x. reconnecting with no live match answers match.none (client leaves the dead match)');
}
{ // an old client (no 'hello') must get plain cars for the others, a new one the real loadouts
  const old = await new Client('olga').register(), nu = await new Client('nico').register();
  nu.send({ t: 'hello', v: 3 });
  nu.send({ t: 'queue.join', playlist: 'casual', size: 1 }); old.send({ t: 'queue.join', playlist: 'casual', size: 1 });
  const mo = await old.wait('match.start'), mn = await nu.wait('match.start');
  assert(mo.players.filter(p => p.id !== mo.you).every(p => JSON.stringify(p.loadout) === JSON.stringify(DEFAULT_LOADOUT)));
  assert(mn.players.every(p => p.loadout));
  ok('2y. legacy clients only receive plain cars for other players');
}
clearInterval(driver);
A.ws.close(); await server?.close();
console.log('\nALL ONLINE TESTS PASSED');
process.exit(0);
