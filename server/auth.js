// Authentication service: scrypt password hashing and revocable session tokens.
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scryptAsync = promisify(scrypt);
const SESSION_MS = 30 * 24 * 3600 * 1000;
export const AVATARS = ['🚗', '⚽', '🔥', '⚡', '👾', '🦊', '🐺', '🦅', '🐉', '🤖', '👑', '💀'];
export const REGIONS = ['NA', 'SA', 'EU', 'AS', 'OC'];
const sha = s => createHash('sha256').update(s).digest('hex');
export class UserError extends Error {}

export function createAuth(db) {
  const issue = id => {
    const token = randomBytes(32).toString('hex');
    db.run('INSERT INTO sessions VALUES(?,?,?)', sha(token), id, Date.now() + SESSION_MS);
    return token;
  };
  return {
    async register({ username, password, region }) {
      if (typeof username !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(username)) throw new UserError('Username: 3-16 letters, numbers or _');
      if (typeof password !== 'string' || password.length < 8 || password.length > 128) throw new UserError('Password must be 8-128 characters');
      const salt = randomBytes(16).toString('hex');
      const hash = (await scryptAsync(password, salt, 64)).toString('hex');
      try {
        const r = db.run('INSERT INTO users(username,hash,salt,region,created) VALUES(?,?,?,?,?)',
          username, hash, salt, REGIONS.includes(region) ? region : 'NA', Date.now());
        const id = Number(r.lastInsertRowid);
        return { id, token: issue(id) };
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new UserError('That username is taken');
        throw e;
      }
    },
    async login({ username, password }) {
      const u = db.get('SELECT id,hash,salt,banned FROM users WHERE username=?', String(username ?? ''));
      // hash even for unknown users so timing does not reveal which names exist
      const hash = await scryptAsync(String(password ?? '').slice(0, 128), u?.salt ?? 'x', 64);
      if (!u || !timingSafeEqual(hash, Buffer.from(u.hash, 'hex'))) throw new UserError('Wrong username or password');
      if (u.banned) throw new UserError('This account is banned');
      return { id: u.id, token: issue(u.id) };
    },
    async verify(id, password) {
      const u = db.get('SELECT hash,salt FROM users WHERE id=?', id);
      const hash = await scryptAsync(String(password ?? '').slice(0, 128), u?.salt ?? 'x', 64);
      return !!u && timingSafeEqual(hash, Buffer.from(u.hash, 'hex'));
    },
    resume(token) {
      const row = db.get('SELECT s.user FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=? AND s.expires>? AND u.banned=0', sha(String(token)), Date.now());
      if (!row) throw new UserError('Session expired, please log in again');
      return { id: row.user, token };
    },
    logout(token) { db.run('DELETE FROM sessions WHERE token=?', sha(String(token))); },
    cleanup() { db.run('DELETE FROM sessions WHERE expires<?', Date.now()); },
  };
}
