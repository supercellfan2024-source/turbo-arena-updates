// Admin tools. Every request is checked here on the server: being an admin depends on the account name
// (TURBO_ADMINS, default FluxIsTheGoat) AND on having re-entered the password in the last 20 minutes.
import { UserError } from './auth.js';
import { ITEMS } from '../shared/shop.js';

const UNLOCK_MS = 20 * 60 * 1000;
export const adminNames = (env = process.env) => (env.TURBO_ADMINS || 'FluxIsTheGoat').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

export function createAdmin({ db, stats, auth, conns, send, notify, log = console.log, env = process.env }) {
  const names = adminNames(env);
  db.raw.exec('CREATE TABLE IF NOT EXISTS admin_log(at INTEGER, admin TEXT, action TEXT, detail TEXT)');
  const isAdmin = id => names.includes(String(stats.user(id)?.username || '').toLowerCase());
  const guard = id => {
    if (!isAdmin(id)) throw new UserError('Not allowed');
    if (!((conns.get(id)?.adminUntil || 0) > Date.now())) throw new UserError('Admin panel locked: enter your password');
  };
  const target = name => {
    const u = db.get('SELECT * FROM users WHERE username=?', String(name ?? '').trim());
    if (!u) throw new UserError('No player with that name');
    return u;
  };
  const record = (id, action, detail) => {
    db.run('INSERT INTO admin_log VALUES(?,?,?,?)', Date.now(), stats.user(id).username, action, String(detail).slice(0, 300));
    log(`[admin] ${stats.user(id).username}: ${action} ${detail}`);
  };
  const int = (v, lo, hi) => { const n = Math.trunc(Number(v)); if (!Number.isFinite(n) || n < lo || n > hi) throw new UserError(`Number between ${lo} and ${hi}`); return n; };
  const refresh = uid => { if (conns.has(uid)) send(uid, { t: 'me', profile: stats.profile(uid) }); };
  const snapshot = () => ({
    t: 'admin.data',
    online: [...conns.keys()].map(uid => { const u = stats.user(uid); return { id: uid, username: u.username, coins: u.coins, mmr: u.mmr }; }),
    totals: { accounts: db.get('SELECT COUNT(*) n FROM users').n, banned: db.get('SELECT COUNT(*) n FROM users WHERE banned=1').n },
    log: db.all('SELECT at, admin, action, detail FROM admin_log ORDER BY at DESC LIMIT 12'),
    announce: undefined,
  });
  const reply = (id, text) => { send(id, { t: 'notice', text }); send(id, snapshot()); };

  return {
    isAdmin,
    handlers: {
      'admin.unlock': async (id, m) => {
        if (!isAdmin(id)) throw new UserError('Not allowed');
        const ok = await auth.verify(id, m.password);
        if (!ok) throw new UserError('Wrong password');
        conns.get(id).adminUntil = Date.now() + UNLOCK_MS;
        record(id, 'unlock', '');
        send(id, snapshot());
      },
      'admin.refresh': id => { guard(id); send(id, snapshot()); },
      'admin.coins': (id, m) => {
        guard(id); const u = target(m.user), n = int(m.amount, -1e7, 1e7);
        const next = m.mode === 'set' ? Math.max(0, n) : Math.max(0, u.coins + n);
        db.run('UPDATE users SET coins=? WHERE id=?', next, u.id);
        record(id, 'coins', `${u.username} -> ${next}`); refresh(u.id); reply(id, `${u.username} now has ${next} coins`);
      },
      'admin.give': (id, m) => {
        guard(id); const u = target(m.user);
        const list = m.item === 'all' ? ITEMS : ITEMS.filter(i => i.id === m.item);
        if (!list.length) throw new UserError('Unknown item');
        for (const it of list) db.run('INSERT OR IGNORE INTO inventory VALUES(?,?,?)', u.id, it.id, Date.now());
        record(id, 'give', `${u.username} <- ${m.item}`); refresh(u.id); reply(id, `${u.username} received ${list.length} item(s)`);
      },
      'admin.take': (id, m) => {
        guard(id); const u = target(m.user);
        if (m.item === 'all') db.run('DELETE FROM inventory WHERE user=?', u.id); else db.run('DELETE FROM inventory WHERE user=? AND item=?', u.id, String(m.item));
        stats.setLoadout(u.id, JSON.parse(u.loadout || '{}'));
        record(id, 'take', `${u.username} -> ${m.item}`); refresh(u.id); reply(id, 'Done');
      },
      'admin.mmr': (id, m) => {
        guard(id); const u = target(m.user), n = int(m.mmr, 0, 4000);
        db.run('UPDATE users SET mmr=? WHERE id=?', n, u.id);
        record(id, 'mmr', `${u.username} -> ${n}`); refresh(u.id); reply(id, `${u.username} MMR is ${n}`);
      },
      'admin.resetBonus': (id, m) => {
        guard(id); const u = target(m.user);
        db.run('UPDATE users SET bonus_day=0 WHERE id=?', u.id);
        record(id, 'resetBonus', u.username); reply(id, 'Daily bonus can be claimed again at next login');
      },
      'admin.announce': (id, m) => {
        guard(id); const text = String(m.text ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 140);
        if (!text) throw new UserError('Write a message');
        record(id, 'announce', text);
        for (const uid of conns.keys()) send(uid, { t: 'notice', text: `📢 ${text}` });
        send(id, snapshot());
      },
      'admin.kick': (id, m) => {
        guard(id); const u = target(m.user);
        if (isAdmin(u.id)) throw new UserError('You cannot do that to an admin');
        const c = conns.get(u.id);
        if (!c) throw new UserError('That player is not online');
        c.ws.send(JSON.stringify({ t: 'kicked', text: 'An admin removed you from the server' })); c.ws.close();
        record(id, 'kick', u.username); reply(id, `${u.username} was kicked`);
      },
      'admin.ban': (id, m) => {
        guard(id); const u = target(m.user), ban = m.ban !== false;
        if (isAdmin(u.id)) throw new UserError('You cannot do that to an admin');
        db.run('UPDATE users SET banned=? WHERE id=?', ban ? 1 : 0, u.id);
        if (ban) { db.run('DELETE FROM sessions WHERE user=?', u.id); const c = conns.get(u.id); if (c) { c.ws.send(JSON.stringify({ t: 'kicked', text: 'Your account is banned' })); c.ws.close(); } }
        record(id, ban ? 'ban' : 'unban', u.username); reply(id, `${u.username} ${ban ? 'banned' : 'unbanned'}`);
      },
    },
  };
}
