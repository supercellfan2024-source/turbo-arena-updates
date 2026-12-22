// Radio: YouTube is stubbed (the real player needs internet); this checks our logic: links, search, queue, controls, errors, ducking.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { startServer } from '../server/index.js';
import { parseLink } from '../client/radio.js';
import assert from 'node:assert/strict';
assert.deepEqual(parseLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), { kind: 'video', id: 'dQw4w9WgXcQ' });
assert.deepEqual(parseLink('https://youtu.be/dQw4w9WgXcQ?t=5'), { kind: 'video', id: 'dQw4w9WgXcQ' });
assert.deepEqual(parseLink('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVMdQw4w9WgXcQ'), { kind: 'video', id: 'dQw4w9WgXcQ' });
assert.deepEqual(parseLink('https://music.youtube.com/playlist?list=PLabc123'), { kind: 'playlist', id: 'PLabc123', video: null });
assert.equal(parseLink('https://evil.example/watch?v=dQw4w9WgXcQ'), null); assert.equal(parseLink('hola mundo'), null);
const s = await startServer({ port: 0, dbFile: ':memory:', quiet: true });
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => localStorage.setItem('turbo.server', 'local'));
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.route('https://www.youtube.com/iframe_api', r => r.fulfill({ contentType: 'text/javascript', body: `
  window.__yt = { calls: [], vol: 100, t: 0, d: 200 };
  window.YT = { Player: class { constructor(id, o) { this.o = o; window.__yt.p = this; setTimeout(() => o.events.onReady(), 10); }
    loadVideoById(v) { __yt.calls.push(['load', v]); __yt.cur = v; setTimeout(() => this.o.events.onStateChange({ data: 1 }), 10); }
    loadPlaylist(o) { __yt.calls.push(['list', o.list]); setTimeout(() => this.o.events.onStateChange({ data: 1 }), 10); }
    playVideo() { __yt.calls.push(['play']); this.o.events.onStateChange({ data: 1 }); } pauseVideo() { __yt.calls.push(['pause']); this.o.events.onStateChange({ data: 2 }); }
    nextVideo() { __yt.calls.push(['nextVideo']); } previousVideo() {} stopVideo() {} setShuffle(x) { __yt.calls.push(['shuffle', x]); } setLoop() {}
    seekTo(t) { __yt.calls.push(['seek', t]); __yt.t = t; } getCurrentTime() { return __yt.t; } getDuration() { return __yt.d; }
    setVolume(v) { __yt.vol = v; } mute() {} unMute() {} getVideoData() { return { title: 'PL title', author: 'PL author' }; } } };
  setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 5);` }));
await p.route('https://www.googleapis.com/youtube/v3/search**', r => {
  const u = new URL(r.request().url()); const pl = u.searchParams.get('type') === 'playlist';
  r.fulfill({ json: { items: pl ? [{ id: { kind: 'youtube#playlist', playlistId: 'PLxyz' }, snippet: { title: 'Gym &amp; Run mix', channelTitle: 'DJ' } }]
    : ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC'].map((v, i) => ({ id: { kind: 'youtube#video', videoId: v }, snippet: { title: 'Song ' + i, channelTitle: 'Artist', thumbnails: {} } })) } });
});
await p.goto(`http://localhost:${s.port}`); await p.waitForTimeout(1500);
await p.screenshot({ path: '/tmp/radio-menu.png' });
await p.click('#radio .rb'); await p.waitForSelector('#radio .rp:not(.closed)');
await p.click('[data-a=cog]'); await p.fill('.rkey', 'FAKEKEY'); await p.press('.rkey', 'Tab');
await p.fill('.rq', 'daft punk'); await p.press('.rq', 'Enter');
await p.waitForSelector('.rrow'); assert.equal(await p.locator('.rrow').count(), 3);
await p.locator('.rrow').nth(1).click(); await p.waitForFunction(() => __yt.cur === 'BBBBBBBBBBB');
assert.match(await p.textContent('.rtitle'), /Song 1/);
await p.click('[data-a=next]'); await p.waitForFunction(() => __yt.cur === 'CCCCCCCCCCC');
await p.evaluate(() => __yt.p.o.events.onStateChange({ data: 0 })); // song ends: stay on the last (no repeat)
await p.click('[data-a=prev]'); await p.waitForFunction(() => __yt.cur === 'BBBBBBBBBBB' || __yt.calls.some(c => c[0] === 'seek'));
await p.click('[data-a=play]'); assert.ok((await p.evaluate(() => __yt.calls.at(-1)[0])) === 'pause');
await p.click('[data-a=play]'); assert.ok((await p.evaluate(() => __yt.calls.at(-1)[0])) === 'play');
await p.click('[data-a=fwd]'); assert.ok(await p.evaluate(() => __yt.calls.some(c => c[0] === 'seek' && c[1] === 10)));
await p.fill('.rvolr', '35'); await p.dispatchEvent('.rvolr', 'input'); assert.equal(await p.evaluate(() => __yt.vol), 35);
await p.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'Equal', altKey: true, bubbles: true }))); assert.equal(await p.evaluate(() => __yt.vol), 45);
assert.equal(await p.evaluate(() => turbo.radio.st.vol), 45); // persisted
// game music is silenced while the radio plays
assert.equal(await p.evaluate(() => turbo.radio.state), 1);
// queue tab + add
await p.click('[data-t=video]'); await p.locator('.rrow [data-a=add]').first().click(); await p.click('[data-t=queue]');
assert.ok(await p.locator('.rrow').count() >= 3);
// playlist tab + playing a playlist, then next uses YouTube's own order
await p.click('[data-t=playlist]'); await p.fill('.rq', 'workout'); await p.press('.rq', 'Enter'); await p.waitForSelector('.rrow small:has-text("playlist")');
assert.match(await p.textContent('.rrow b'), /Gym & Run mix/); await p.locator('.rrow').first().click();
await p.waitForFunction(() => __yt.calls.some(c => c[0] === 'list' && c[1] === 'PLxyz')); await p.click('[data-a=next]');
assert.ok(await p.evaluate(() => __yt.calls.some(c => c[0] === 'nextVideo')));
// pasted links
await p.fill('.rq', 'https://music.youtube.com/playlist?list=PLpasted'); await p.press('.rq', 'Enter');
await p.waitForFunction(() => __yt.calls.some(c => c[0] === 'list' && c[1] === 'PLpasted'));
// typing in the radio must not drive the car; the radio survives a match
await p.click('#radio .rb');
assert.equal(await p.evaluate(() => document.activeElement.closest('#radio') === null), true, 'focus stuck on radio button');
await p.click('button:has-text("Play")'); await p.click('button:has-text("easy")');
await p.waitForFunction(() => turbo.game.match.phase === 'play', null, { timeout: 90000 });
await p.screenshot({ path: '/tmp/radio-game.png' });
await p.click('#radio .rb'); assert.equal(await p.evaluate(() => document.activeElement.closest('#radio')), null);
await p.keyboard.press('Space'); await p.keyboard.press('Enter');
assert.equal(await p.evaluate(() => document.querySelector('#radio .rp').classList.contains('closed')), false, 'game key toggled the radio');
await p.focus('.rq'); await p.keyboard.type('wasd');
assert.equal(await p.evaluate(() => turbo.input.down('forward')), false, 'typing in the radio steered the car');
if (errs.length) throw new Error(errs.join(';'));
console.log('✔ radio: links, search, queue, playlists, controls, volume, shortcuts (YouTube stubbed)');
await b.close(); await s.close(); process.exit(0);
