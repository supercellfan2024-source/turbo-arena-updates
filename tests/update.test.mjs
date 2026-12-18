// Publish an update, serve it like GitHub would, and let an "installed player" pick it up.
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setup, publish } from '../server/publish.mjs';
import { checkForUpdate, currentVersion } from '../server/updater.mjs';
import { userDb } from '../server/userdata.mjs';
import { openDb } from '../server/db.js';

const tmp = mkdtempSync(join(tmpdir(), 'turbo-upd-')), env = { TURBO_DATA: join(tmp, 'publisher-data') };
const make = (dir, text) => {
  for (const d of ['client', 'server', 'shared']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'client/main.js'), text); writeFileSync(join(dir, 'version.json'), '{"version":2}');
};
const pub = join(tmp, 'publisher'), player = join(tmp, 'player'), out = join(tmp, 'out');
make(pub, 'new game'); make(player, 'old game');
setup(pub, 'https://github.com/someone/updates.git', env);
const config = JSON.parse(readFileSync(join(pub, 'update-config.json')));
assert.equal(config.feed, 'https://raw.githubusercontent.com/someone/updates/main/update.json');
assert.equal(publish(pub, out, env).version, 3);

let tamper = false;
const http = createServer((req, res) => {
  const name = req.url.slice(1);
  if (!existsSync(join(out, name))) return res.writeHead(404).end();
  const data = readFileSync(join(out, name));
  if (tamper && name === 'update.bin') data[data.length - 1] ^= 1;
  res.end(data);
});
await new Promise(r => http.listen(0, '127.0.0.1', r));
config.feed = `http://127.0.0.1:${http.address().port}/update.json`;
writeFileSync(join(player, 'update-config.json'), JSON.stringify(config));
const quiet = () => {};

tamper = true;
assert.equal((await checkForUpdate(player, quiet)).status, 'failed');
assert.equal(readFileSync(join(player, 'client/main.js'), 'utf8'), 'old game');
tamper = false;

const stranger = { TURBO_DATA: join(tmp, 'stranger') };
const fake = join(tmp, 'fake'); make(fake, 'malware'); setup(fake, 'x/y', stranger);
const good = readFileSync(join(out, 'update.json')), goodBin = readFileSync(join(out, 'update.bin'));
publish(fake, out, stranger);
assert.equal((await checkForUpdate(player, quiet)).error, 'bad signature');
writeFileSync(join(out, 'update.json'), good); writeFileSync(join(out, 'update.bin'), goodBin);

assert.equal((await checkForUpdate(player, quiet)).status, 'updated');
assert.equal(readFileSync(join(player, 'client/main.js'), 'utf8'), 'new game');
assert.equal(currentVersion(player), 3);
assert.equal((await checkForUpdate(player, quiet)).status, 'current');
http.close();
assert.equal((await checkForUpdate(player, quiet)).status, 'failed'); // offline: keeps playing
console.log('✔ updates: signed update installs; tampered, foreign-signed and offline cases leave the game untouched');

// accounts survive new game folders, and ones stranded in old folders come back
const home = join(tmp, 'home'), data = { TURBO_DATA: join(tmp, 'userdata') }, opts = { home, log: () => {} };
const account = (file, name, playtime, coins) => {
  const d = openDb(file);
  const id = Number(d.run('INSERT INTO users(username, hash, salt, playtime, coins, created) VALUES(?,?,?,?,?,0)', name, 'h' + coins, 's', playtime, coins).lastInsertRowid);
  if (playtime) d.run("INSERT INTO inventory VALUES(?, 'decal:stripes', 0)", id);
  d.close();
};
const read = () => { const d = openDb(join(data.TURBO_DATA, 'turbo.db')); const u = d.all('SELECT username, coins, hash FROM users ORDER BY username'); const items = d.all('SELECT user FROM inventory').length; d.close(); return { u, items }; };
account(join(home, 'Downloads/TurboArena-old/TurboArena/app/data/turbo.db'), 'Pedro', 900, 4200);
account(join(home, 'Desktop/TurboArena/app/data/turbo.db'), 'Ana', 300, 800);
const fresh = join(tmp, 'games/TurboArena-new/TurboArena/app');
mkdirSync(fresh, { recursive: true });
mkdirSync(data.TURBO_DATA, { recursive: true });
account(join(data.TURBO_DATA, 'turbo.db'), 'pedro', 0, 500); // registered again, never played
userDb(fresh, data, opts);
let r = read();
assert.deepEqual(r.u.map(u => [u.username, u.coins]), [['Ana', 800], ['Pedro', 4200]]);
assert.equal(r.items, 2);
userDb(fresh, data, opts);
assert.deepEqual(read(), r);
assert.ok(readdirSync(join(data.TURBO_DATA, 'backups')).length >= 1);
console.log('✔ accounts from old folders are recovered once, kept on later starts, and backed up');
