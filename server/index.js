import { PROTOCOL, DEFAULT_LOADOUT } from '../shared/constants.js';
// Turbo Arena dedicated server: static client, WebSocket gateway, health check.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, extname, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { WebSocketServer } from 'ws';
import { openDb } from './db.js';
import { createAdmin } from './admin.js';
import { createAuth, UserError, AVATARS, REGIONS } from './auth.js';
import { createStats } from './stats.js';
import { createMatchServer } from './matchserver.js';
import { createLobby } from './lobby.js';
import { createTunnel } from './tunnel.mjs';
import { restore, startBackup } from './cloudbackup.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };

// token bucket
function bucket(rate, burst) {
  let tokens = burst, last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(burst, tokens + (now - last) / 1000 * rate); last = now;
    if (tokens < 1) return false;
    tokens--; return true;
  };
}

export async function startServer({ port = 3000, dbFile = join(ROOT, 'data', 'turbo.db'), graceMs, countEmptyMs, seasonDays, quiet = false } = {}) {
  const db = openDb(dbFile);
  const auth = createAuth(db);
  const stats = createStats(db, { seasonDays });
  const conns = new Map();        // userId -> connection (one live session per account)
  const offlineSince = new Map();
  const authLimits = new Map();   // ip -> limiter

  const send = (userId, msg, droppable = false) => {
    const c = conns.get(userId), ws = c?.ws;
    // Old game builds crash drawing cars/items they don't know and then sit in the menu: show them plain cars for everyone else.
    if (msg.t === 'match.start' && (c?.proto || 0) < 3) msg = { ...msg, players: msg.players.map(p => p.id === msg.you ? p : { ...p, loadout: { ...DEFAULT_LOADOUT } }) };
    if (ws?.readyState !== 1 || droppable && ws.bufferedAmount > 64 * 1024) return;
    ws.send(JSON.stringify(msg));
  };
  let lobby;
  const matches = createMatchServer({ stats, send, graceMs, countEmptyMs, onEnded: s => lobby.afterMatch(s) });
  lobby = createLobby({ db, stats, matches, send, online: id => conns.has(id) });

  let tunnel = null;
  const loopback = a => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
  // only a request typed on this very PC (never one that came through the public link) may open or close the link
  const isLocal = req => loopback(req.socket.remoteAddress) && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'] && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '');
  const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };

  const manifest = JSON.parse(readFileSync(join(ROOT, 'client', 'forgegui.json'), 'utf8'));
  const server = http.createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path === '/version.json') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(readFileSync(join(ROOT, 'version.json'))); }
      if (path === '/health') {
        db.get('SELECT 1');
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, uptime: process.uptime(), players: conns.size, matches: matches.count(), ...lobby.counts() }));
      }
      if (path === '/api/info') {
        const lan = []; for (const n of Object.values(os.networkInterfaces()).flat()) if (n.family === 'IPv4' && !n.internal) lan.push(`http://${n.address}:${server.address().port}`);
        const local = isLocal(req);
        return json(res, 200, { local, players: conns.size, lan: local ? lan : [], tunnel: local ? { ...tunnel.state } : { status: tunnel.state.status === 'ready' ? 'ready' : 'off' }, canTunnel: local });
      }
      if (path === '/api/tunnel' && req.method === 'POST') {
        if (!isLocal(req)) return json(res, 403, { error: 'Only the PC running the game can do this' });
        const on = new URL(req.url, 'http://x').searchParams.get('on') !== '0';
        if (on) tunnel.start(); else tunnel.stop();
        return json(res, 200, { tunnel: { ...tunnel.state } });
      }
      // ForgeGUI art: local copy when downloaded, otherwise the hosted original
      if (path.startsWith('/forgegui/')) {
        const name = path.slice(10), entry = manifest[name];
        if (!entry) { res.writeHead(404); return res.end(); }
        const local = join(ROOT, 'client', 'assets', name + '.png');
        if (!existsSync(local)) { res.writeHead(302, { location: entry.url }); return res.end(); }
        res.writeHead(200, { 'content-type': 'image/png' });
        return res.end(await readFile(local));
      }
      let base = join(ROOT, 'client'), rel = path === '/' ? 'index.html' : path.slice(1);
      if (rel.startsWith('shared/')) { base = join(ROOT, 'shared'); rel = rel.slice(7); }
      else if (rel.startsWith('vendor/three/')) { base = join(ROOT, 'node_modules', 'three'); rel = rel.slice(13); }
      const file = resolve(base, rel);
      if (!file.startsWith(base + sep) || !(await stat(file)).isFile()) throw new Error('nf');
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
      res.end(await readFile(file));
    } catch { res.writeHead(404); res.end('Not found'); }
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

  const me = userId => ({ t: 'me', profile: stats.profile(userId), avatars: AVATARS, regions: REGIONS, admin: admin.isAdmin(userId) });

  function signIn(conn, { id, token }) {
    const old = conns.get(id);
    if (old && old !== conn) { // duplicate session: the newest login wins
      old.ws.send(JSON.stringify({ t: 'kicked', text: 'This account signed in somewhere else' }));
      old.userId = null; old.ws.close();
    }
    conn.userId = id; conn.token = token;
    conns.set(id, conn); offlineSince.delete(id);
    const bonus = stats.dailyBonus(id);
    conn.ws.send(JSON.stringify({ ...me(id), t: 'auth', token }));
    if (bonus) send(id, { t: 'notice', text: `Daily bonus: +${bonus} coins` });
    lobby.onConnect(id);
    if (!matches.reconnect(id)) send(id, { t: 'match.none' });
  }
  function signOut(conn) {
    const id = conn.userId;
    if (!id || conns.get(id) !== conn) return;
    conns.delete(id); offlineSince.set(id, Date.now()); conn.userId = null;
    matches.disconnect(id);
    lobby.onDisconnect(id);
  }

  const admin = createAdmin({ db, stats, auth, conns, send });
  const handlers = {
    ...admin.handlers,
    in: (id, m) => matches.input(id, m),
    'match.leave': id => { matches.leave(id); lobby.notifyFriends(id); },
    'match.resetBall': id => matches.resetBall(id),
    'match.chat': (id, m) => matches.chat(id, m.n),
    'match.say': (id, m) => matches.say(id, m.text),
    profile: (id, m) => send(id, { t: 'profile', profile: stats.profile(Number(m.user) || id) }),
    'profile.set': (id, m) => {
      const u = stats.user(id);
      db.run('UPDATE users SET avatar=?, region=? WHERE id=?',
        AVATARS.includes(m.avatar) ? m.avatar : u.avatar, REGIONS.includes(m.region) ? m.region : u.region, id);
      if (m.loadout) stats.setLoadout(id, m.loadout);
      send(id, me(id));
    },
    'shop.buy': (id, m) => {
      const it = stats.buy(id, String(m.item));
      send(id, me(id));
      send(id, { t: 'notice', text: `${it.name} unlocked` });
    },
    leaderboard: (id, m) => send(id, { t: 'leaderboard', scope: m.scope, rows: stats.leaderboard(m.scope, id), season: stats.rollSeason() }),
    'friends.list': id => lobby.friendList(id),
    'friends.add': (id, m) => lobby.friendAdd(id, m.username),
    'friends.answer': (id, m) => lobby.friendAnswer(id, Number(m.user), !!m.accept),
    'friends.remove': (id, m) => lobby.friendRemove(id, Number(m.user)),
    'party.invite': (id, m) => lobby.partyInvite(id, Number(m.user)),
    'party.accept': (id, m) => lobby.partyAccept(id, Number(m.user)),
    'party.leave': id => lobby.partyLeave(id),
    'party.kick': (id, m) => lobby.partyKick(id, Number(m.user)),
    'queue.join': (id, m) => lobby.joinQueue(id, m),
    'queue.cancel': id => lobby.cancelQueue(id),
    'room.create': (id, m) => lobby.createRoom(id, m.settings),
    'room.join': (id, m) => lobby.joinRoom(id, m.code),
    'room.leave': id => lobby.leaveRoom(id),
  };
  for (const [k, fn] of Object.entries(lobby.roomActions)) handlers[`room.${k}`] = fn;

  wss.on('connection', (ws, req) => {
    // behind a reverse proxy set TRUST_PROXY=1 so limits apply to the real client
    const ip = (process.env.TRUST_PROXY && req.headers['x-forwarded-for']?.split(',')[0].trim()) || (loopback(req.socket.remoteAddress) && req.headers['cf-connecting-ip']) || req.socket.remoteAddress;
    const conn = { ws, userId: null, token: null, inputs: bucket(75, 90), general: bucket(10, 40), strikes: 0, authing: false };
    ws.on('error', () => {});
    ws.on('close', () => signOut(conn));
    try { ws.send(JSON.stringify({ t: 'proto', v: PROTOCOL })); } catch {}
    ws.on('message', async raw => {
      let m;
      try { m = JSON.parse(raw); } catch { return ws.close(1003); }
      if (!m || typeof m.t !== 'string') return;
      if (m.t === 'hello') { conn.proto = Number(m.v) || 0; return; }
      if (m.t === 'ping') return conn.general() && ws.send(JSON.stringify({ t: 'pong', c: m.c }));
      if (!(m.t === 'in' ? conn.inputs() : conn.general())) {
        if (++conn.strikes > 300) ws.close(1008, 'rate limit');
        return;
      }
      try {
        if (m.t === 'register' || m.t === 'login' || m.t === 'resume') {
          if (conn.authing) return;
          if (!authLimits.has(ip)) authLimits.set(ip, bucket(0.2, 20));
          if (m.t !== 'resume' && !authLimits.get(ip)()) throw new UserError('Too many attempts, wait a minute');
          conn.authing = true;
          try { const r = await auth[m.t](m.t === 'resume' ? m.token : m); signOut(conn); signIn(conn, r); }
          finally { conn.authing = false; }
          return;
        }
        if (!conn.userId) throw new UserError('Please log in first');
        if (m.t === 'logout') {
          const id = conn.userId;
          auth.logout(conn.token); matches.leave(id); lobby.partyLeave(id); lobby.leaveRoom(id); signOut(conn);
          return ws.send(JSON.stringify({ t: 'loggedOut' }));
        }
        if (Object.hasOwn(handlers, m.t)) await handlers[m.t](conn.userId, m);
      } catch (e) {
        if (!(e instanceof UserError)) console.error(m.t, e);
        if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'error', req: m.t, text: e instanceof UserError ? e.message : 'Server error' }));
      }
    });
  });

  const timers = [
    setInterval(() => lobby.matchmake(), 1000),
    setInterval(() => { // health: drop dead sockets
      for (const ws of wss.clients) if (ws.isAlive === false) ws.terminate(); else { ws.isAlive = false; ws.ping(); }
    }, 10000),
    setInterval(() => { lobby.cleanup(offlineSince, graceMs ?? 45000); auth.cleanup(); stats.rollSeason(); authLimits.clear(); }, 15000),
  ];
  wss.on('connection', ws => { ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; }); });

  await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, ok); });
  const actual = server.address().port;
  tunnel = createTunnel({ port: actual, log: quiet ? () => {} : console.log });
  if (!quiet) {
    console.log(`\nTURBO ARENA server running\n  This PC:        http://localhost:${actual}`);
    for (const n of Object.values(os.networkInterfaces()).flat()) if (n.family === 'IPv4' && !n.internal) console.log(`  Same network:   http://${n.address}:${actual}`);
    console.log('  Over the internet: see docs/DEPLOY.md\n');
  }
  return {
    port: actual, db,
    close: () => new Promise(done => {
      timers.forEach(clearInterval); matches.stop(); tunnel?.stop();
      for (const ws of wss.clients) ws.terminate();
      server.close(() => { db.close(); done(); });
    }),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dbFile = process.env.DB_FILE || join(ROOT, 'data', 'turbo.db');
  restore(dbFile).then(() => startServer({
    port: Number(process.env.PORT) || 3000,
    dbFile,
    seasonDays: Number(process.env.SEASON_DAYS) || 90,
  })).then(s => {
    const backup = startBackup(s.db, dbFile);
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await backup.now(); await s.close(); process.exit(0); });
  }).catch(e => { console.error(e.message); process.exit(1); });
}
