// Publisher side: run by the .bat files next to TurboArena.exe.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { dataDir } from './userdata.mjs';
import { currentVersion, readJson, signedText } from './updater.mjs';

export const keyFile = env => join(dataDir(env), 'publisher-key.pem');

export function setup(root, repo, env = process.env) {
  repo = String(repo).trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Escribe usuario/repositorio, por ejemplo: juan/turbo-arena-updates');
  const file = keyFile(env);
  if (!existsSync(file)) {
    mkdirSync(dataDir(env), { recursive: true });
    writeFileSync(file, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  }
  const publicKey = createPublicKey(createPrivateKey(readFileSync(file))).export({ type: 'spki', format: 'pem' });
  const config = { feed: `https://raw.githubusercontent.com/${repo}/main/update.json`, publicKey };
  writeFileSync(join(root, 'update-config.json'), JSON.stringify(config, null, 2));
  return config;
}

function collect(root, dir, out) {
  for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = `${dir}/${e.name}`;
    if (e.isDirectory()) collect(root, path, out);
    else out[path] = readFileSync(join(root, path)).toString('base64');
  }
  return out;
}

export function publish(root, outDir = resolve(root, '..', 'publicar'), env = process.env) {
  if (!existsSync(keyFile(env)) || !readJson(join(root, 'update-config.json'))) throw new Error('Primero ejecuta CONFIGURAR-ACTUALIZACIONES.bat');
  const state = join(dataDir(env), 'published.json');
  const version = Math.max((readJson(state)?.version || 0) + 1, currentVersion(root) + 1);
  const files = {};
  for (const dir of ['client', 'server', 'shared']) collect(root, dir, files);
  const bundle = gzipSync(JSON.stringify({ version, files }), { level: 9 });
  const sha256 = createHash('sha256').update(bundle).digest('hex');
  const signature = sign(null, signedText(version, sha256), createPrivateKey(readFileSync(keyFile(env)))).toString('base64');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'update.bin'), bundle);
  writeFileSync(join(outDir, 'update.json'), JSON.stringify({ version, file: 'update.bin', sha256, signature }));
  writeFileSync(join(root, 'version.json'), JSON.stringify({ version }));
  writeFileSync(state, JSON.stringify({ version }));
  return { version, outDir };
}
