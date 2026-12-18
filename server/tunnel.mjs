// "Invite friends": exposes this PC's game server through a free Cloudflare quick tunnel (no account needed).
// The cloudflared program is downloaded once into the game's data folder the first time it is needed.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, createWriteStream, chmodSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { dataDir } from './userdata.mjs';

const ASSET = {
  'win32-x64': 'cloudflared-windows-amd64.exe', 'win32-arm64': 'cloudflared-windows-amd64.exe',
  'linux-x64': 'cloudflared-linux-amd64', 'linux-arm64': 'cloudflared-linux-arm64',
};

export function createTunnel({ port, env = process.env, log = console.log }) {
  const state = { status: 'off', url: null, error: null, step: '' };
  let child = null;

  async function binary() {
    const asset = ASSET[`${process.platform}-${process.arch}`];
    if (!asset) throw new Error('This system is not supported for automatic invite links. Use docs/DEPLOY.md.');
    const dir = join(dataDir(env), 'bin'), file = join(dir, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
    if (existsSync(file)) return file;
    mkdirSync(dir, { recursive: true });
    state.step = 'Downloading the connection helper (one time, ~40 MB)…';
    const res = await fetch(`https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Could not download the helper (HTTP ${res.status}). Check your internet connection.`);
    const tmp = file + '.part';
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
    renameSync(tmp, file); if (process.platform !== 'win32') chmodSync(file, 0o755);
    return file;
  }

  async function start() {
    if (state.status === 'starting' || state.status === 'ready') return state;
    Object.assign(state, { status: 'starting', url: null, error: null, step: 'Starting…' });
    try {
      const bin = await binary();
      state.step = 'Opening your public link…';
      child = spawn(bin, ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      const onData = d => {
        const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(d));
        if (m && state.status !== 'ready') { Object.assign(state, { status: 'ready', url: m[0], step: '' }); log(`Public link: ${m[0]}`); }
      };
      child.stdout.on('data', onData); child.stderr.on('data', onData);
      child.on('exit', code => { if (state.status !== 'off') Object.assign(state, { status: state.url ? 'off' : 'error', url: null, error: state.url ? null : `The helper stopped (code ${code}).` }); child = null; });
      child.on('error', e => { Object.assign(state, { status: 'error', error: e.message }); child = null; });
      setTimeout(() => { if (state.status === 'starting') { Object.assign(state, { status: 'error', error: 'Timed out waiting for the link. Try again.' }); stop(false); } }, 90000);
    } catch (e) { Object.assign(state, { status: 'error', error: e.message }); }
    return state;
  }
  function stop(reset = true) {
    if (child) { child.kill(); child = null; }
    if (reset) Object.assign(state, { status: 'off', url: null, error: null, step: '' });
  }
  return { state, start, stop };
}
