// Titles and banners: server-decided unlocks, loadout validation, shop catalogue sanity.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { openDb } from '../server/db.js';
import { createStats } from '../server/stats.js';
import { TITLES, unlockedTitles } from '../shared/titles.js';
import { ITEMS, byId, rotation, SLOTS } from '../shared/shop.js';
import { cleanLoadout, SHOP_CARS, CAR_NAMES } from '../shared/constants.js';
const ok = m => console.log('  ✔', m);
const db = openDb(join(mkdtempSync(join(tmpdir(), 'ti-')), 't.db')), stats = createStats(db);
db.run("INSERT INTO users(username,hash,salt,created) VALUES('ana','h','s',1)"); const id = db.get("SELECT id FROM users WHERE username='ana'").id;
assert.deepEqual(stats.owned(id).filter(x => x.startsWith('title:')), []);
// a client cannot equip what it has not earned
assert.equal(cleanLoadout({ title: 'legend' }, stats.owned(id)).title, 'none'); ok('locked title cannot be equipped');
db.run('UPDATE users SET wins=60, goals=30, losses=2 WHERE id=?', id);
const got = stats.owned(id).filter(x => x.startsWith('title:')).sort();
assert.deepEqual(got, ['title:rookie', 'title:striker', 'title:veteran', 'title:winner']); ok('titles unlock from server stats: ' + got.join(', '));
stats.setLoadout(id, { title: 'veteran', banner: 'royal' });
const pu = stats.publicUser(stats.user(id)); assert.equal(pu.loadout.title, 'veteran'); assert.equal(pu.loadout.banner, 'plain'); ok('earned title kept, unbought banner rejected');
db.run('UPDATE users SET coins=5000 WHERE id=?', id);
const day = rotation().items.find(x => byId[x].kind === 'banner');
if (day) { stats.buy(id, day); stats.setLoadout(id, { banner: byId[day].value }); assert.equal(stats.publicUser(stats.user(id)).loadout.banner, byId[day].value); }
ok('bought banner can be equipped (when in today\'s shop: ' + !!day + ')');
// catalogue
const ids = ITEMS.map(i => i.id); assert.equal(new Set(ids).size, ids.length, 'duplicate item ids');
for (const k of Object.keys(SLOTS)) assert(ITEMS.filter(i => i.kind === k).length >= 5, `fewer than 5 ${k}`);
for (const c of SHOP_CARS) { assert(CAR_NAMES[c] && byId[`car:${c}`], c); }
assert.equal(new Set(TITLES.map(t => t.id)).size, TITLES.length); assert(unlockedTitles({ wins: 0, losses: 0, goals: 0, assists: 0, saves: 0, mvps: 0, playtime: 0, mmr: 1000, placements: 5, rewards: 0 }).length === 0);
// every day the shop shows 8 distinct items
for (let d = 0; d < 60; d++) { const r = rotation(d * 86400000).items; assert.equal(new Set(r).size, 8); }
ok('catalogue: ' + ITEMS.length + ' items, ≥5 per category, 13 cars, rotation stays valid');
console.log('TITLES OK'); process.exit(0);
