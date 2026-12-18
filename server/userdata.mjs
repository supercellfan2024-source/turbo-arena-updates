// Where the desktop game keeps accounts: outside the game folder, so replacing the game never deletes them.
// Older copies kept them inside their own folder; those are found and merged in, and every start makes a backup.
import { existsSync, mkdirSync, copyFileSync, readdirSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import { openDb } from './db.js';

export function dataDir(env = process.env) {
  if (env.TURBO_DATA) return env.TURBO_DATA;
  if (process.platform === 'win32') return join(env.APPDATA || join(os.homedir(), 'AppData', 'Roaming'), 'TurboArena');
  return join(env.XDG_DATA_HOME || join(os.homedir(), '.local', 'share'), 'turbo-arena');
}

// app/data/turbo.db of any copy of the game near this one or in the usual places people unzip to
export function findOldDbs(appRoot, home = os.homedir()) {
  const game = dirname(resolve(appRoot)), found = new Set(), seen = new Set();
  let budget = 4000;
  const walk = (dir, depth) => {
    if (budget-- <= 0 || seen.has(dir)) return;
    seen.add(dir);
    const db = join(dir, 'app', 'data', 'turbo.db');
    if (existsSync(db)) found.add(db);
    if (!depth) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) if (e.isDirectory() && !/^(\.|\$|node_modules$|AppData$|Windows$|Program)/i.test(e.name)) walk(join(dir, e.name), depth - 1);
  };
  const usual = ['Desktop', 'Downloads', 'Documents', 'OneDrive/Desktop', 'OneDrive/Escritorio', 'OneDrive/Documents', 'OneDrive/Documentos'];
  seen.clear();
  for (const [dir, depth] of [[game, 2], [dirname(game), 3], ...usual.map(d => [join(home, d), 3]), [home, 1], [dirname(dirname(game)), 2]]) { seen.delete(dir); walk(dir, depth); }
  return [...found];
}

const rows = (db, sql, ...a) => { try { return db.prepare(sql).all(...a); } catch { return []; } }; // old versions lack some tables
function insert(db, table, row) {
  const known = new Set(db.all(`PRAGMA table_info(${table})`).map(c => c.name));
  const cols = Object.keys(row).filter(c => known.has(c));
  return db.run(`INSERT OR REPLACE INTO ${table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, ...cols.map(c => row[c]));
}

// Copies accounts from `old` into `db`. An account that already exists is only replaced when it was never
// played (someone registered again after "losing" it) and the old one has progress.
export function mergeAccounts(db, old) {
  const ids = new Map();
  const played = u => (u.playtime || 0) + (u.wins || 0) + (u.losses || 0);
  for (const u of rows(old, 'SELECT * FROM users')) {
    const items = rows(old, 'SELECT * FROM inventory WHERE user=?', u.id);
    const mine = db.get('SELECT * FROM users WHERE username=?', u.username);
    let id;
    if (!mine) { const { id: _, ...rest } = u; id = Number(insert(db, 'users', rest).lastInsertRowid); }
    else {
      const blank = !played(mine) && !db.get('SELECT 1 FROM inventory WHERE user=?', mine.id);
      if (!blank || !(played(u) || items.length)) continue;
      id = mine.id; insert(db, 'users', { ...u, id });
    }
    ids.set(u.id, id);
    for (const it of items) insert(db, 'inventory', { ...it, user: id });
    for (const r of rows(old, 'SELECT * FROM rewards WHERE user=?', u.id)) insert(db, 'rewards', { ...r, user: id });
    for (const s of rows(old, 'SELECT * FROM sessions WHERE user=?', u.id)) insert(db, 'sessions', { ...s, user: id });
  }
  for (const f of rows(old, 'SELECT * FROM friends')) if (ids.has(f.a) && ids.has(f.b)) insert(db, 'friends', { ...f, a: ids.get(f.a), b: ids.get(f.b) });
  const matches = new Map();
  for (const p of rows(old, 'SELECT * FROM match_players')) {
    if (!ids.has(p.user)) continue;
    if (!matches.has(p.match)) {
      const [m] = rows(old, 'SELECT * FROM matches WHERE id=?', p.match);
      if (!m) continue;
      const { id: _, ...rest } = m;
      matches.set(p.match, Number(insert(db, 'matches', rest).lastInsertRowid));
    }
    insert(db, 'match_players', { ...p, match: matches.get(p.match), user: ids.get(p.user) });
  }
  return ids.size;
}

// reads a copy, so the old folder is never modified
function withCopy(file, fn) {
  const tmp = mkdtempSync(join(os.tmpdir(), 'turbo-old-'));
  try {
    for (const suffix of ['', '-wal']) if (existsSync(file + suffix)) copyFileSync(file + suffix, join(tmp, 'old.db' + suffix));
    const old = new DatabaseSync(join(tmp, 'old.db'));
    try { return fn(old); } finally { old.close(); }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

function backup(db, dir) {
  const folder = join(dir, 'backups');
  mkdirSync(folder, { recursive: true });
  if (!db.get('SELECT 1 FROM users')) return; // never let empty copies push real ones out
  db.run('VACUUM INTO ?', join(folder, `turbo-${new Date().toISOString().replace(/[:.]/g, '-')}.db`));
  for (const name of readdirSync(folder).filter(n => n.startsWith('turbo-')).sort().slice(0, -10)) rmSync(join(folder, name), { force: true });
}

// Returns the database path after recovering old accounts and backing up.
export function userDb(appRoot, env = process.env, { home, log = console.log } = {}) {
  const dir = dataDir(env), file = join(dir, 'turbo.db');
  mkdirSync(dir, { recursive: true });
  const db = openDb(file);
  try {
    for (const old of findOldDbs(appRoot, home)) {
      if (resolve(old) === resolve(file)) continue;
      try {
        const stamp = [old, old + '-wal'].map(f => existsSync(f) ? `${statSync(f).size}:${statSync(f).mtimeMs}` : '').join('|');
        if (db.get('SELECT v FROM meta WHERE k=?', 'imported:' + old)?.v === stamp) continue;
        const n = withCopy(old, o => mergeAccounts(db, o));
        db.run('INSERT OR REPLACE INTO meta(k, v) VALUES(?, ?)', 'imported:' + old, stamp);
        if (n) log(`Recovered ${n} account(s) from ${old}`);
      } catch (e) { log(`Could not read old accounts in ${old}: ${e.message}`); }
    }
    try { backup(db, dir); } catch (e) { log('Backup failed: ' + e.message); }
    log(`Accounts: ${db.get('SELECT COUNT(*) AS n FROM users').n}, saved in ${dir}`);
  } finally { db.close(); }
  return file;
}
