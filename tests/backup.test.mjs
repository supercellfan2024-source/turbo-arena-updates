// Cloud backup: encryption round trip and the GitHub upload/restore flow against a fake API.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { seal, unseal, restore, startBackup } from '../server/cloudbackup.mjs';
import { openDb } from '../server/db.js';
const ok = m => console.log('  ✔', m);
const data = Buffer.from('hello database');
assert.deepEqual(unseal(seal(data, 'k'), 'k'), data); assert.throws(() => unseal(seal(data, 'k'), 'wrong')); assert.deepEqual(unseal(seal(data, ''), ''), data);
ok('backup encryption round trip, wrong key rejected');
let stored = null, sha = 0; // a tiny fake of GitHub's contents API
const srv = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    assert.equal(req.headers.authorization, 'Bearer tok');
    if (req.method === 'PUT') { const j = JSON.parse(body); if (stored && j.sha !== String(sha)) { res.writeHead(409); return res.end('{}'); } stored = Buffer.from(j.content, 'base64'); sha++; res.writeHead(200); return res.end(JSON.stringify({ content: { sha: String(sha) } })); }
    if (!stored) { res.writeHead(404); return res.end('{}'); }
    if (req.headers.accept.includes('raw')) { res.writeHead(200); return res.end(stored); }
    res.writeHead(200); res.end(JSON.stringify({ sha: String(sha) }));
  });
}).listen(0);
await new Promise(r => srv.once('listening', r));
const real = globalThis.fetch; globalThis.fetch = (u, o) => real(String(u).replace('https://api.github.com', `http://localhost:${srv.address().port}`), o);
const env = { BACKUP_REPO: 'me/private', BACKUP_TOKEN: 'tok', BACKUP_KEY: 'secret' }, dir = mkdtempSync(join(tmpdir(), 'bk-')), file = join(dir, 'turbo.db'), quiet = () => {};
assert.equal(await restore(file, env, quiet), false); ok('first start with no backup begins empty');
const db = openDb(file); db.exec("INSERT INTO users(username,hash,salt,created) VALUES('ana','h','s',1)");
const b = startBackup(db, file, env, { log: quiet }); await b.now(); b.stop();
assert.ok(stored && stored.subarray(0, 3).toString() === 'TA1'); ok('snapshot uploaded and encrypted');
await b.now?.(); db.close();
const dir2 = mkdtempSync(join(tmpdir(), 'bk2-')), file2 = join(dir2, 'turbo.db');
assert.equal(await restore(file2, env, quiet), true);
const db2 = openDb(file2); assert.equal(db2.get("SELECT username FROM users WHERE username='ana'")?.username, 'ana'); db2.close();
ok('a fresh machine restores the account from the backup');
srv.close(); console.log('BACKUP OK'); process.exit(0);
