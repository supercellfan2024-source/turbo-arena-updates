// Copies the web client into www/ with the same layout the server uses: / client, /shared, /vendor/three.
import { cpSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..'), www = join(here, 'www');
rmSync(www, { recursive: true, force: true }); mkdirSync(join(www, 'vendor/three'), { recursive: true });
cpSync(join(root, 'client'), www, { recursive: true });
cpSync(join(root, 'version.json'), join(www, 'version.json'));
{ const v = JSON.parse(readFileSync(join(root, 'version.json'))).version, f = join(www, 'sw.js'); writeFileSync(f, readFileSync(f, 'utf8').replace('const BUNDLED = 0;', `const BUNDLED = ${v};`)); }
cpSync(join(root, 'shared'), join(www, 'shared'), { recursive: true });
const three = ['node_modules/three', '../node_modules/three'].map(p => join(here, p)).find(existsSync) || join(root, 'node_modules/three');
cpSync(join(three, 'build'), join(www, 'vendor/three/build'), { recursive: true });
cpSync(join(three, 'examples/jsm'), join(www, 'vendor/three/examples/jsm'), { recursive: true });
console.log('www ready');
