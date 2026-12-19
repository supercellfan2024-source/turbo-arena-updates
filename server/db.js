// Persistent storage (SQLite, built into Node 22+).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, hash TEXT NOT NULL, salt TEXT NOT NULL,
      avatar TEXT NOT NULL DEFAULT '🚗', region TEXT NOT NULL DEFAULT 'NA', loadout TEXT NOT NULL DEFAULT '{}',
      mmr INTEGER NOT NULL DEFAULT 1000, placements INTEGER NOT NULL DEFAULT 5,
      season_wins INTEGER NOT NULL DEFAULT 0, season_losses INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, goals INTEGER NOT NULL DEFAULT 0,
      assists INTEGER NOT NULL DEFAULT 0, saves INTEGER NOT NULL DEFAULT 0, mvps INTEGER NOT NULL DEFAULT 0,
      playtime INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS friends(a INTEGER, b INTEGER, status TEXT NOT NULL, PRIMARY KEY(a, b));
    CREATE TABLE IF NOT EXISTS matches(id INTEGER PRIMARY KEY, ts INTEGER, playlist TEXT, size INTEGER, stadium TEXT,
      score0 INTEGER, score1 INTEGER, winner INTEGER);
    CREATE TABLE IF NOT EXISTS match_players(match INTEGER, user INTEGER, team INTEGER, goals INTEGER, assists INTEGER,
      saves INTEGER, shots INTEGER, score INTEGER, mvp INTEGER, won INTEGER, mmr_delta INTEGER, PRIMARY KEY(match, user));
    CREATE TABLE IF NOT EXISTS rewards(user INTEGER, season INTEGER, title TEXT, PRIMARY KEY(user, season));
    CREATE TABLE IF NOT EXISTS challenge_progress(user INTEGER, day INTEGER, id TEXT, progress INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user, day, id));
    CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS inventory(user INTEGER, item TEXT, bought INTEGER, PRIMARY KEY(user, item));
  `);
  // upgrade databases created by earlier versions
  const have = new Set(db.prepare('PRAGMA table_info(users)').all().map(c => c.name));
  for (const [col, def] of [['coins', 'INTEGER NOT NULL DEFAULT 500'], ['bonus_day', 'INTEGER NOT NULL DEFAULT 0'],
    ['private_day', 'INTEGER NOT NULL DEFAULT 0'], ['private_coins', 'INTEGER NOT NULL DEFAULT 0'], ['banned', 'INTEGER NOT NULL DEFAULT 0']])
    if (!have.has(col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
  return {
    raw: db,
    get: (sql, ...a) => db.prepare(sql).get(...a),
    all: (sql, ...a) => db.prepare(sql).all(...a),
    run: (sql, ...a) => db.prepare(sql).run(...a),
    exec: sql => db.exec(sql),
    close: () => db.close(),
  };
}
