// Desktop launcher used by TurboArena.exe: updates the game, starts the server and opens it in the browser.
import { exec } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import os from 'node:os';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const open = url => exec(process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`);
const want = Number(process.env.PORT) || 3000;
const portBusy = port => new Promise(done => { const s = createServer().once('error', () => done(true)).once('listening', () => s.close(() => done(false))).listen(port); });

async function publisherCommand(command) {
  const { setup, publish } = await import('./publish.mjs');
  if (command === '--setup-updates') {
    console.log('Configurar actualizaciones\n\nNecesitas un repositorio PUBLICO en GitHub para subir las versiones.');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const repo = await rl.question('Usuario/repositorio (ej: juan/turbo-arena-updates): ');
    rl.close();
    setup(APP, repo);
    console.log('\nListo. Ahora comparte ESTA carpeta del juego con tus jugadores.');
  } else {
    const r = publish(APP);
    console.log(`Version ${r.version} preparada en:\n  ${r.outDir}\n\nEn tu repositorio de GitHub: Add file > Upload files >\narrastra update.json y update.bin > Commit changes.`);
    open(r.outDir);
  }
}

async function play() {
  if (await portBusy(want)) return console.log(`Port ${want} is busy. If Turbo Arena is already running, just open http://localhost:${want}`), open(`http://localhost:${want}`);
  const { checkForUpdate } = await import('./updater.mjs');
  if (!existsSync(join(process.env.TURBO_DATA || (process.platform === 'win32' ? join(process.env.APPDATA || '', 'TurboArena') : join(os.homedir(), '.local', 'share', 'turbo-arena')), 'publisher-key.pem'))) await checkForUpdate(APP); // never overwrite the publisher's own copy
  const { userDb } = await import('./userdata.mjs');
  const dbFile = userDb(APP);
  const { startServer } = await import('./index.js'); // loaded after updating, so it is the new code
  const s = await startServer({ port: want, dbFile });
  if (!process.env.NO_BROWSER) open(`http://localhost:${s.port}`);
  console.log('Keep this window open while you play. Close it to stop the server.');
}

const command = process.argv.slice(2).find(a => a === '--setup-updates' || a === '--publish');
(command ? publisherCommand(command) : play()).catch(e => { console.error(e.message); process.exitCode = 1; });
