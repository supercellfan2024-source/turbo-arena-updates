// Admin panel: only the named account, only after re-entering the password, and every action is logged.
import assert from 'node:assert';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';

const srv = await startServer({ port: 0, dbFile: ':memory:', quiet: true });
const connect = () => new Promise(res => { const ws = new WebSocket(`ws://localhost:${srv.port}/ws`); const q = []; ws.on('message', d => q.push(JSON.parse(d))); ws.on('open', () => res({ ws, q })); });
const send = (c, m) => c.ws.send(JSON.stringify(m));
const wait = async (c, pred, ms = 3000) => { const end = Date.now() + ms; for (;;) { const i = c.q.findIndex(pred); if (i >= 0) return c.q.splice(i, 1)[0]; if (Date.now() > end) throw new Error('timeout'); await new Promise(r => setTimeout(r, 20)); } };
const join = async (name) => { const c = await connect(); send(c, { t: 'register', username: name, password: 'password123', region: 'SA' }); c.auth = await wait(c, m => m.t === 'auth'); return c; };

const boss = await join('FluxIsTheGoat'), pal = await join('Pedro');
assert.equal(boss.auth.admin, true); assert.equal(pal.auth.admin, false);

send(pal, { t: 'admin.unlock', password: 'password123' }); assert.match((await wait(pal, m => m.t === 'error')).text, /Not allowed/);
send(pal, { t: 'admin.coins', user: 'Pedro', amount: 999999, mode: 'add' }); assert.match((await wait(pal, m => m.t === 'error')).text, /Not allowed/);
send(boss, { t: 'admin.coins', user: 'Pedro', amount: 5, mode: 'add' }); assert.match((await wait(boss, m => m.t === 'error')).text, /locked/);
send(boss, { t: 'admin.unlock', password: 'wrong-password' }); assert.match((await wait(boss, m => m.t === 'error')).text, /Wrong password/);
send(boss, { t: 'admin.unlock', password: 'password123' }); await wait(boss, m => m.t === 'admin.data');
console.log('✔ admin: other players refused, locked until the password is re-entered');

send(boss, { t: 'admin.coins', user: 'Pedro', amount: 1000, mode: 'add' });
assert.equal((await wait(pal, m => m.t === 'me')).profile.coins, 1700);
send(boss, { t: 'admin.give', user: 'Pedro', item: 'car:monarch' });
assert((await wait(pal, m => m.t === 'me')).profile.owned.includes('car:monarch'));
send(boss, { t: 'admin.mmr', user: 'Pedro', mmr: 1800 });
assert.equal((await wait(pal, m => m.t === 'me')).profile.mmr, 1800);
send(boss, { t: 'admin.coins', user: 'Pedro', amount: 'abc', mode: 'add' }); await wait(boss, m => m.t === 'error');
send(boss, { t: 'admin.announce', text: 'Servidor reinicia en 5 min' });
assert.match((await wait(pal, m => m.t === 'notice' && /📢/.test(m.text))).text, /reinicia/);
console.log('✔ admin: coins, items, MMR and announcements work and reach the player live');

send(boss, { t: 'admin.kick', user: 'FluxIsTheGoat' }); assert.match((await wait(boss, m => m.t === 'error')).text, /admin/);
send(boss, { t: 'admin.ban', user: 'Pedro' }); await wait(pal, m => m.t === 'kicked');
const again = await connect(); send(again, { t: 'login', username: 'Pedro', password: 'password123' });
assert.match((await wait(again, m => m.t === 'error')).text, /banned/);
send(again, { t: 'resume', token: pal.auth.token }); assert.match((await wait(again, m => m.t === 'error')).text, /expired/);
send(boss, { t: 'admin.ban', user: 'Pedro', ban: false }); await wait(boss, m => m.t === 'notice');
send(again, { t: 'login', username: 'Pedro', password: 'password123' }); await wait(again, m => m.t === 'auth');
boss.q.length = 0; const data = (send(boss, { t: 'admin.refresh' }), await wait(boss, m => m.t === 'admin.data'));
assert(data.log.some(l => l.action === 'ban') && data.log.some(l => l.action === 'coins'));
console.log('✔ admin: ban closes the session and blocks login, unban restores it, actions are logged');
for (const c of [boss, pal, again]) c.ws.close();
await srv.close(); process.exit(0);
