// Free hosting has no permanent disk, so the database is copied to a PRIVATE GitHub repository
// and restored on start. Set BACKUP_REPO=owner/repo and BACKUP_TOKEN (fine-grained token, Contents: read & write).
// Set BACKUP_KEY to encrypt the copy (AES-256-GCM); without it the file holds password hashes in the clear.
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash, createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const cfg = (env = process.env) => env.BACKUP_REPO && env.BACKUP_TOKEN ? {
  repo: env.BACKUP_REPO, token: env.BACKUP_TOKEN, path: env.BACKUP_PATH || 'turbo.db.bak', branch: env.BACKUP_BRANCH || '', key: env.BACKUP_KEY || '',
} : null;
const api = (c, extra = {}) => ({ headers: { authorization: `Bearer ${c.token}`, 'user-agent': 'turbo-arena', 'x-github-api-version': '2022-11-28', ...extra } });
const url = c => `https://api.github.com/repos/${c.repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '')}/contents/${encodeURIComponent(c.path)}`;
const ref = c => (c.branch ? `?ref=${c.branch}` : '');
const why = async (r, c) => { let m = ''; try { m = (await r.json()).message || ''; } catch {} return `GitHub answered ${r.status} ${m} (repo "${c.repo}", branch "${c.branch || 'default'}"; 404 = wrong repo name, token without access to it, or branch does not exist)`; };

export const seal = (buf, pass) => { // salt(16) | iv(12) | tag(16) | data
  if (!pass) return buf;
  const salt = randomBytes(16), iv = randomBytes(12), k = scryptSync(pass, salt, 32), ci = createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([ci.update(buf), ci.final()]);
  return Buffer.concat([Buffer.from('TA1'), salt, iv, ci.getAuthTag(), data]);
};
export const unseal = (buf, pass) => {
  if (buf.subarray(0, 3).toString() !== 'TA1') return buf;
  if (!pass) throw new Error('the backup is encrypted but BACKUP_KEY is not set');
  const salt = buf.subarray(3, 19), iv = buf.subarray(19, 31), tag = buf.subarray(31, 47), de = createDecipheriv('aes-256-gcm', scryptSync(pass, salt, 32), iv);
  de.setAuthTag(tag); return Buffer.concat([de.update(buf.subarray(47)), de.final()]);
};

// before the database is opened: if there is no local file, fetch the last copy
export async function restore(file, env = process.env, log = console.log) {
  const c = cfg(env); if (!c || existsSync(file)) return false;
  try {
    const r = await fetch(`${url(c)}${ref(c)}`, api(c, { accept: 'application/vnd.github.raw+json' }));
    if (r.status === 404) { log('Backup: no copy yet, starting empty'); return false; }
    if (!r.ok) throw new Error(await why(r, c));
    const data = unseal(Buffer.from(await r.arrayBuffer()), c.key);
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data);
    log(`Backup: restored ${data.length} bytes`); return true;
  } catch (e) { log(`Backup: restore failed (${e.message}). Starting empty; set the variables right and redeploy to recover.`); throw e; }
}

// after start: upload a consistent snapshot when something changed (at most every `every` ms)
export function startBackup(db, file, env = process.env, { every = 300000, log = console.log } = {}) {
  const c = cfg(env); if (!c) return { stop() {}, now: async () => {} };
  const tmp = file + '.snap'; let last = '', busy = false, sha = null;
  async function now() {
    if (busy) return; busy = true;
    try {
      rmSync(tmp, { force: true }); db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
      const raw = readFileSync(tmp), h = createHash('sha256').update(raw).digest('hex');
      if (h === last) return;
      if (!sha) { const g = await fetch(`${url(c)}${ref(c)}`, api(c)); if (g.ok) sha = (await g.json()).sha; }
      const put = async () => fetch(url(c), { method: 'PUT', ...api(c, { 'content-type': 'application/json' }), body: JSON.stringify({ message: 'database backup', ...(c.branch ? { branch: c.branch } : {}), content: seal(raw, c.key).toString('base64'), ...(sha ? { sha } : {}) }) });
      let r = await put();
      if (r.status === 409 || r.status === 422) { const g = await fetch(`${url(c)}${ref(c)}`, api(c)); if (g.ok) { sha = (await g.json()).sha; r = await put(); } }
      if (!r.ok) throw new Error(await why(r, c));
      sha = (await r.json()).content.sha; last = h; log(`Backup: saved (${raw.length} bytes)`);
    } catch (e) { log(`Backup failed: ${e.message}`); } finally { busy = false; rmSync(tmp, { force: true }); }
  }
  const t = setInterval(now, every); t.unref?.(); setTimeout(now, 15000).unref?.(); // first copy right after start
  return { stop: () => clearInterval(t), now };
}
