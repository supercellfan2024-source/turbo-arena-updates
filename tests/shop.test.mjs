// Shop: rotation, server-side purchases, ownership checks, match coins and database upgrade.
import assert from 'node:assert';
import { openDb } from '../server/db.js';
import { createStats } from '../server/stats.js';
import { ITEMS, rotation, byId, DAY_MS } from '../shared/shop.js';

const db = openDb(':memory:'), stats = createStats(db);
for (const n of ['a', 'b']) db.run('INSERT INTO users(username,hash,salt,created) VALUES(?,?,?,0)', n, 'x', 'x');
const now = Date.now();
const today = rotation(now).items;
assert.strictEqual(new Set(today).size, 8);
assert.deepStrictEqual(rotation(now).items, today);
assert([1, 2, 3].some(d => rotation(now + d * DAY_MS).items.join() !== today.join()));
console.log('✔ rotation: 8 different offers, stable during the day, changes between days');

const cheap = today.map(id => byId[id]).sort((a, b) => a.price - b.price)[0];
const off = ITEMS.find(i => i.kind !== 'car' && !today.includes(i.id));
assert.throws(() => stats.buy(1, off.id, now), /today/);
assert.throws(() => stats.buy(1, '__proto__', now), /Unknown/);
db.run('UPDATE users SET coins=0 WHERE id=1');
assert.throws(() => stats.buy(1, cheap.id, now), /Not enough/);
stats.setLoadout(1, { [cheap.kind]: cheap.value });
assert.notStrictEqual(stats.publicUser(stats.user(1)).loadout[cheap.kind], cheap.value);
db.run('UPDATE users SET coins=5000 WHERE id=1');
stats.buy(1, cheap.id, now);
assert.strictEqual(stats.user(1).coins, 5000 - cheap.price);
assert.throws(() => stats.buy(1, cheap.id, now), /already/);
stats.setLoadout(1, { [cheap.kind]: cheap.value });
assert.strictEqual(stats.publicUser(stats.user(1)).loadout[cheap.kind], cheap.value);
console.log('✔ purchases: only today\'s items, enough coins, no duplicates, cannot equip what you do not own');

assert.strictEqual(stats.dailyBonus(2, now), 200);
assert.strictEqual(stats.dailyBonus(2, now), 0);
console.log('✔ daily bonus once per day');

db.run('UPDATE users SET coins=9000 WHERE id=2');
for (const c of ['stiletto', 'volt', 'monarch']) stats.buy(2, `car:${c}`, now);
stats.setLoadout(2, { car: 'monarch' }); assert.strictEqual(stats.publicUser(stats.user(2)).loadout.car, 'monarch');
stats.setLoadout(1, { car: 'monarch' }); assert.notStrictEqual(stats.publicUser(stats.user(1)).loadout.car, 'monarch');
assert(!rotation(now).items.some(id => id.startsWith('car:')));
console.log('✔ new cars: always on sale, only the buyer can drive them');

const zero = { goals: 1, assists: 0, saves: 0, shots: 1, score: 100 };
const play = (playlist, seconds) => stats.record({ playlist, size: 1, stadium: 'neon', seconds,
  players: [{ userId: 1, team: 0 }, { userId: 2, team: 1 }], result: { winner: 0, mvp: '1', score: [1, 0], stats: { 1: zero, 2: zero } } }).coins;
assert.deepStrictEqual(play('casual', 10), {});
for (let i = 0; i < 40; i++) play('casual', 120); // finish today's daily challenges first: their reward coins are paid on top and depend on the date
const base = play('casual', 120)[1];
assert.strictEqual(base, 275);
let total = 0;
for (let i = 0; i < 20; i++) total += play('private', 120)[1] || 0;
assert.strictEqual(total, 400);
console.log('✔ coins: none for instant matches, paid for real ones, private games capped at 400 a day');

// a database from the previous version gains the new columns and keeps its players
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
const file = join(tmpdir(), `turbo-old-${process.pid}.db`);
const old = new DatabaseSync(file);
old.exec("CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT); INSERT INTO users VALUES(1,'veteran')");
old.close();
const up = openDb(file);
assert.strictEqual(up.get('SELECT coins FROM users WHERE username=?', 'veteran').coins, 500);
up.close(); rmSync(file, { force: true });
console.log('✔ existing accounts are kept when the database is upgraded');
