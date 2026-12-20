// Over-the-air game updates for the Android app (the APK is only a shell around these web files).
const BASE = 'https://raw.githubusercontent.com/supercellfan2024-source/turbo-arena-updates/android/';
export const OTA_MANIFEST = BASE + 'ota.json';
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

export async function checkOta(manifestUrl = OTA_MANIFEST, base = BASE) {
  const mine = (await fetch('/version.json', { cache: 'no-store' }).then(r => r.json())).version;
  const man = await fetch(manifestUrl, { cache: 'no-store' }).then(r => r.json());
  if (!(man.version > mine)) return null;
  const name = 'ota-' + man.version;
  await caches.delete(name + '-tmp');
  const tmp = await caches.open(name + '-tmp');
  try { for (const f of man.files) {
    const res = await fetch(base + f.src, { cache: 'no-store' });
    if (!res.ok) throw new Error('download failed: ' + f.src);
    const buf = await res.arrayBuffer();
    if (hex(await crypto.subtle.digest('SHA-256', buf)) !== f.sha) throw new Error('hash mismatch: ' + f.src); // CDN still serving the old copy: retry next launch
    await tmp.put(f.path, new Response(buf, { headers: { 'content-type': f.type } }));
  } } catch (e) { await caches.delete(name + '-tmp'); throw e; }
  await tmp.put('/version.json', new Response(JSON.stringify({ version: man.version }), { headers: { 'content-type': 'application/json' } }));
  // commit: copy into the final cache name only after everything verified, then drop older ones
  const fin = await caches.open(name);
  for (const r of await tmp.keys()) await fin.put(r, await tmp.match(r));
  await caches.delete(name + '-tmp');
  for (const k of await caches.keys()) if (/^ota-\d+$/.test(k) && k !== name) await caches.delete(k);
  return man.version;
}
export const resetOta = async () => { for (const k of await caches.keys()) if (k.startsWith('ota-')) await caches.delete(k); };
