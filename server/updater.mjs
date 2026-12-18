// Self-update for the desktop game. An update is applied only if it is signed with the publisher's key,
// whose public half ships in app/update-config.json. Any failure leaves the installed version untouched.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { createHash, verify } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';

const MAX = 40 * 1024 * 1024;
export const readJson = (file, fallback = null) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
export const currentVersion = root => readJson(join(root, 'version.json'))?.version || 0;
export const signedText = (version, sha256) => Buffer.from(`turbo-arena\n${version}\n${sha256}`);
const allowed = p => /^(client|server|shared)\/[\w\-./ ]+$/.test(p) && !p.split('/').some(s => s === '..' || s === '.' || s === '');
const safeUrl = u => u.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(u.hostname);

async function download(url, ms) {
  if (!safeUrl(url)) throw new Error('updates must use https');
  const res = await fetch(url, { signal: AbortSignal.timeout(ms), redirect: 'follow' });
  if (!res.ok) throw new Error(`server answered ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > MAX) throw new Error('update too large');
  return data;
}

function apply(root, files) {
  const backup = [];
  try {
    for (const [path, content] of files) {
      const target = join(root, path);
      backup.push([target, existsSync(target) ? readFileSync(target) : null]);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
  } catch (e) {
    for (const [target, old] of backup.reverse()) { try { old ? writeFileSync(target, old) : rmSync(target, { force: true }); } catch {} }
    throw e;
  }
}

export async function checkForUpdate(root, log = console.log) {
  const config = readJson(join(root, 'update-config.json'));
  if (!config?.feed || !config?.publicKey) return { status: 'off' };
  try {
    const feed = new URL(config.feed);
    const manifest = JSON.parse(await download(feed, 6000));
    const have = currentVersion(root);
    if (!Number.isInteger(manifest.version) || manifest.version <= have) return { status: 'current' };
    if (!verify(null, signedText(manifest.version, manifest.sha256), config.publicKey, Buffer.from(String(manifest.signature), 'base64'))) throw new Error('bad signature');
    log(`Downloading update ${manifest.version}…`);
    const bundle = await download(new URL(manifest.file, feed), 120000);
    if (createHash('sha256').update(bundle).digest('hex') !== manifest.sha256) throw new Error('download does not match its signature');
    const data = JSON.parse(gunzipSync(bundle, { maxOutputLength: MAX * 3 }));
    if (data.version !== manifest.version) throw new Error('version mismatch');
    const files = Object.entries(data.files);
    if (!files.length || !files.every(([p]) => allowed(p))) throw new Error('unexpected file in update');
    apply(root, [...files.map(([p, b]) => [p, Buffer.from(b, 'base64')]), ['version.json', JSON.stringify({ version: manifest.version })]]);
    log(`Updated to version ${manifest.version}.`);
    return { status: 'updated', version: manifest.version };
  } catch (e) {
    log(`Could not check for updates (${e.message}). Starting the installed version.`);
    return { status: 'failed', error: e.message };
  }
}
