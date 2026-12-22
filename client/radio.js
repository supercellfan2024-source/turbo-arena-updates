// Turbo Radio: a YouTube / YouTube Music player inside the game (YouTube IFrame Player API).
// Search uses the player's own YouTube Data API key (free, stored only on this device) or, without a key, public Piped/Invidious
// servers on a best-effort basis. Pasting any YouTube / YouTube Music link or playlist always works.
const KEY = 'turbo.radio';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
const PIPED = ['https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de', 'https://api.piped.private.coffee'];
const INVID = ['https://yewtu.be', 'https://inv.nadeko.net'];
const decode = s => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const timeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);

export function parseLink(text) {
  const t = text.trim();
  let u; try { u = new URL(/^https?:\/\//.test(t) ? t : 'https://' + t); } catch { return null; }
  if (!/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(u.hostname)) return null;
  const list = u.searchParams.get('list'), v = u.searchParams.get('v') || (u.hostname === 'youtu.be' ? u.pathname.slice(1) : (u.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/) || [])[1]);
  if (list && !/^RD/.test(list)) return { kind: 'playlist', id: list, video: v || null };
  if (v && /^[\w-]{11}$/.test(v)) return { kind: 'video', id: v };
  return null;
}

export async function search(q, kind, key, fetcher = fetch) {
  if (key) {
    const base = `https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=25&q=${encodeURIComponent(q)}&key=${encodeURIComponent(key)}`;
    const go = async extra => { const r = await timeout(fetcher(base + extra), 9000); const j = await r.json(); if (j.error) throw new Error(j.error.message || 'YouTube API error'); return j.items || []; };
    let items = kind === 'playlist' ? await go('&type=playlist') : await go('&type=video&videoCategoryId=10');
    if (!items.length && kind !== 'playlist') items = await go('&type=video');
    return items.map(i => ({ kind: i.id.kind === 'youtube#playlist' ? 'playlist' : 'video', id: i.id.playlistId || i.id.videoId, title: decode(i.snippet.title), by: decode(i.snippet.channelTitle), thumb: i.snippet.thumbnails?.default?.url }));
  }
  let last = null;
  for (const host of PIPED) {
    try {
      const j = await (await timeout(fetcher(`${host}/search?q=${encodeURIComponent(q)}&filter=${kind === 'playlist' ? 'playlists' : 'music_songs'}`), 6000)).json();
      const out = (j.items || []).map(i => { const m = /[?&](?:v|list)=([\w-]+)/.exec(i.url || ''); return m && { kind: /list=/.test(i.url) ? 'playlist' : 'video', id: m[1], title: i.name || i.title, by: i.uploaderName, thumb: i.thumbnail }; }).filter(Boolean);
      if (out.length) return out;
    } catch (e) { last = e; }
  }
  for (const host of INVID) {
    try {
      const j = await (await timeout(fetcher(`${host}/api/v1/search?q=${encodeURIComponent(q)}&type=${kind === 'playlist' ? 'playlist' : 'video'}`), 6000)).json();
      const out = j.map?.(i => ({ kind: i.type === 'playlist' ? 'playlist' : 'video', id: i.playlistId || i.videoId, title: i.title, by: i.author, thumb: i.videoThumbnails?.[0]?.url })).filter(i => i.id) || [];
      if (out.length) return out;
    } catch (e) { last = e; }
  }
  throw new Error(last ? 'No search server answered. Add a YouTube API key (⚙) or paste a link.' : 'Nothing found');
}

export function createRadio({ onPlaying = () => {}, toast = () => {} } = {}) {
  const st = { vol: 70, muted: false, shuffle: false, repeat: false, duck: true, key: '', ...load() };
  const R = { st, queue: [], idx: -1, mode: 'queue', player: null, ready: false, pending: null, results: [], tab: 'video', title: '', state: -1 };
  const root = document.createElement('div'); root.id = 'radio';
  root.innerHTML = `
    <button class="rb" data-a="toggle" title="Radio (Alt+R)">🎵<span class="rt"></span></button>
    <div class="rp closed">
      <div class="rv"><div id="rplayer"></div></div>
      <div class="rnow"><b class="rtitle">Nothing playing</b><small class="rsub">Search a song, or paste a YouTube / YouTube Music link</small></div>
      <div class="rseek"><span class="rcur">0:00</span><input type="range" class="rpos" min="0" max="1" step="1" value="0"><span class="rdur">0:00</span></div>
      <div class="rctl"><button data-a="shuffle" title="Shuffle">🔀</button><button data-a="prev" title="Previous (Alt+B)">⏮</button><button data-a="back" title="-10 s">⟲10</button><button data-a="play" class="big" title="Play / pause (Alt+P)">▶</button><button data-a="fwd" title="+10 s">10⟳</button><button data-a="next" title="Next (Alt+N)">⏭</button><button data-a="repeat" title="Repeat">🔁</button></div>
      <div class="rvol"><button data-a="mute">🔊</button><input type="range" class="rvolr" min="0" max="100" step="1"><button data-a="cog" title="Settings">⚙</button></div>
      <div class="rset" hidden>
        <label>YouTube Data API key (optional, enables search) <input type="password" class="rkey" placeholder="AIza…" autocomplete="off"></label>
        <label class="chk"><input type="checkbox" class="rduck"> Silence the game's own music while the radio plays</label>
        <small>The key stays on this device only. Without a key, search tries public servers (may fail); pasted links always work.</small>
      </div>
      <form class="rsearch"><input class="rq" placeholder="Search songs / artists, or paste a link" autocomplete="off"><button>Go</button></form>
      <div class="rtabs"><button data-t="video" class="on">Songs</button><button data-t="playlist">Playlists</button><button data-t="queue">Queue</button></div>
      <div class="rlist"></div>
      <small class="rkeys">Alt+R panel · Alt+P play/pause · Alt+N next · Alt+B back · Alt+= / Alt+- volume</small>
    </div>`;
  document.body.append(root);
  const $ = s => root.querySelector(s);
  const panel = $('.rp');

  /* ---- YouTube player ---- */
  let apiLoading = null;
  const loadApi = () => apiLoading ||= new Promise((res, rej) => {
    if (window.YT?.Player) return res();
    const prev = window.onYouTubeIframeAPIReady; window.onYouTubeIframeAPIReady = () => { prev?.(); res(); };
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { apiLoading = null; rej(new Error('Could not reach YouTube')); };
    document.head.append(s);
  });
  async function ensurePlayer() {
    if (R.player) return;
    await loadApi();
    await new Promise(res => {
      R.player = new YT.Player('rplayer', {
        width: 256, height: 144, playerVars: { playsinline: 1, rel: 0, controls: 0, disablekb: 1, modestbranding: 1, origin: location.origin },
        events: { onReady: () => { R.ready = true; R.player.setVolume(st.vol); st.muted && R.player.mute(); res(); }, onStateChange: onState, onError },
      });
    });
  }
  function onState(e) {
    R.state = e.data; ui();
    onPlaying(e.data === 1 && st.duck);
    if (e.data === 0 && R.mode === 'queue') step(1, true);
  }
  function onError(e) {
    const why = { 2: 'bad video id', 5: 'player error', 100: 'video unavailable', 101: 'the owner blocked embedding', 150: 'the owner blocked embedding', 153: 'YouTube refused to embed here' }[e.data] || 'error ' + e.data;
    toast(`🎵 Radio: ${why}${R.mode === 'queue' && R.queue.length > 1 ? ' — skipping' : ''}`);
    if (R.mode === 'queue' && R.queue.length > 1) setTimeout(() => step(1, true), 600);
  }

  /* ---- playback ---- */
  async function playQueue(list, i) {
    R.queue = list.slice(); R.idx = i; R.mode = 'queue'; await playCurrent(); renderList();
  }
  async function playCurrent() {
    const t = R.queue[R.idx]; if (!t) return;
    try { await ensurePlayer(); } catch (e) { return toast('🎵 ' + e.message); }
    R.title = t.title; R.by = t.by; R.player.loadVideoById(t.id); ui();
  }
  async function playPlaylist(id, video) {
    try { await ensurePlayer(); } catch (e) { return toast('🎵 ' + e.message); }
    R.mode = 'playlist'; R.queue = []; R.idx = -1;
    R.player.loadPlaylist({ list: id, listType: 'playlist', index: 0, ...(video ? { startSeconds: 0 } : {}) });
    setTimeout(() => { try { R.player.setShuffle(st.shuffle); R.player.setLoop(st.repeat); } catch {} }, 1200);
    renderList(); ui();
  }
  function step(dir, auto = false) {
    if (R.mode === 'playlist') { try { dir > 0 ? R.player.nextVideo() : R.player.previousVideo(); } catch {} return; }
    if (!R.queue.length) return;
    if (!auto && dir < 0 && R.player && R.player.getCurrentTime?.() > 4) { R.player.seekTo(0, true); return; }
    let i = R.idx;
    if (dir > 0 && st.shuffle && R.queue.length > 1) { do i = Math.floor(Math.random() * R.queue.length); while (i === R.idx); }
    else i += dir;
    if (i >= R.queue.length) { if (!st.repeat && auto) return; i = 0; }
    if (i < 0) i = R.queue.length - 1;
    R.idx = i; playCurrent(); renderList();
  }
  const toggle = () => { if (!R.ready) return; R.state === 1 ? R.player.pauseVideo() : R.player.playVideo(); };
  const seekBy = d => { if (!R.ready) return; R.player.seekTo(Math.max(0, R.player.getCurrentTime() + d), true); };
  const setVol = v => { st.vol = Math.max(0, Math.min(100, Math.round(v))); st.muted = false; if (R.ready) { R.player.unMute(); R.player.setVolume(st.vol); } save(st); ui(); };
  const mute = () => { st.muted = !st.muted; if (R.ready) st.muted ? R.player.mute() : R.player.unMute(); save(st); ui(); };

  async function submit(text) {
    const q = text.trim(); if (!q) return;
    const link = parseLink(q);
    if (link) {
      if (link.kind === 'playlist') return playPlaylist(link.id, link.video);
      return playQueue([{ kind: 'video', id: link.id, title: 'YouTube video', by: '' }], 0);
    }
    setList('<p class="rmsg">Searching…</p>');
    try { R.results = await search(q, R.tab === 'playlist' ? 'playlist' : 'video', st.key); R.tab = R.tab === 'queue' ? 'video' : R.tab; renderList(); }
    catch (e) { R.results = []; setList(`<p class="rmsg">${esc(e.message)}</p>`); }
  }

  /* ---- UI ---- */
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const setList = h => { $('.rlist').innerHTML = h; };
  function renderList() {
    root.querySelectorAll('.rtabs button').forEach(b => b.classList.toggle('on', b.dataset.t === R.tab));
    const rows = R.tab === 'queue' ? R.queue.map((t, i) => ({ ...t, i })) : R.results.filter(r => R.tab === 'playlist' ? r.kind === 'playlist' : r.kind === 'video');
    if (!rows.length) return setList(`<p class="rmsg">${R.tab === 'queue' ? 'The queue is empty. Search for songs and press +.' : 'Type something above and press Go.'}</p>`);
    setList(rows.map((r, n) => `<div class="rrow${R.tab === 'queue' && r.i === R.idx && R.mode === 'queue' ? ' now' : ''}" data-n="${n}">${r.thumb ? `<img src="${esc(r.thumb)}" alt="" loading="lazy">` : '<i></i>'}<span><b>${esc(r.title)}</b><small>${esc(r.by || '')}${r.kind === 'playlist' ? ' · playlist' : ''}</small></span>${r.kind === 'video' && R.tab !== 'queue' ? '<button data-a="add" title="Add to queue">+</button>' : ''}${R.tab === 'queue' ? '<button data-a="del" title="Remove">✕</button>' : ''}</div>`).join(''));
    R.rows = rows;
  }
  function ui() {
    const playing = R.state === 1;
    $('.rb').classList.toggle('on', playing);
    let title = R.title, by = R.by || '';
    if (R.mode === 'playlist' && R.ready) { try { const d = R.player.getVideoData(); title = d.title || 'Playlist'; by = d.author || ''; } catch {} }
    $('.rtitle').textContent = title || 'Nothing playing'; $('.rsub').textContent = by || (title ? '' : 'Search a song, or paste a YouTube / YouTube Music link');
    $('.rt').textContent = playing && title ? ' ' + (title.length > 26 ? title.slice(0, 25) + '…' : title) : '';
    $('[data-a=play]').textContent = playing ? '⏸' : '▶';
    $('[data-a=mute]').textContent = st.muted || !st.vol ? '🔇' : st.vol < 40 ? '🔉' : '🔊';
    $('.rvolr').value = st.muted ? 0 : st.vol;
    $('[data-a=shuffle]').classList.toggle('on', st.shuffle); $('[data-a=repeat]').classList.toggle('on', st.repeat);
  }
  setInterval(() => {
    if (!R.ready || (R.state !== 1 && panel.classList.contains('closed'))) return;
    try {
      const d = R.player.getDuration() || 0, c = R.player.getCurrentTime() || 0, pos = $('.rpos');
      if (!R.seeking) { pos.max = Math.max(1, Math.floor(d)); pos.value = Math.floor(c); }
      $('.rcur').textContent = fmt(c); $('.rdur').textContent = fmt(d);
      if (R.mode === 'playlist') ui();
    } catch {}
  }, 500);

  root.addEventListener('click', e => {
    setTimeout(() => { const t = document.activeElement; if (t && root.contains(t) && t.tagName !== 'INPUT') t.blur(); window.focus(); }, 0);
    const tab = e.target.closest('[data-t]'); if (tab) { R.tab = tab.dataset.t; return renderList(); }
    const a = e.target.closest('[data-a]')?.dataset.a, row = e.target.closest('.rrow');
    if (row && R.rows) {
      const r = R.rows[+row.dataset.n];
      if (a === 'add') { R.queue.push(r); toast(`🎵 Added: ${esc(r.title)}`); if (R.mode !== 'queue' || R.idx < 0) { R.mode = 'queue'; R.idx = R.queue.length - 1; playCurrent(); } return; }
      if (a === 'del') { R.queue.splice(r.i, 1); if (r.i < R.idx) R.idx--; else if (r.i === R.idx) { R.idx--; R.queue.length ? step(1, true) : R.player?.stopVideo(); } return renderList(); }
      if (R.tab === 'queue') { R.idx = r.i; R.mode = 'queue'; playCurrent(); return renderList(); }
      return r.kind === 'playlist' ? playPlaylist(r.id) : playQueue(R.rows.filter(x => x.kind === 'video'), R.rows.filter(x => x.kind === 'video').indexOf(r));
    }
    ({
      toggle: () => { const open = panel.classList.toggle('closed') === false; if (open) { ensurePlayer().catch(() => {}); renderList(); } },
      play: toggle, next: () => step(1), prev: () => step(-1), back: () => seekBy(-10), fwd: () => seekBy(10), mute,
      shuffle: () => { st.shuffle = !st.shuffle; save(st); try { R.mode === 'playlist' && R.player.setShuffle(st.shuffle); } catch {} ui(); },
      repeat: () => { st.repeat = !st.repeat; save(st); try { R.mode === 'playlist' && R.player.setLoop(st.repeat); } catch {} ui(); },
      cog: () => { $('.rset').hidden = !$('.rset').hidden; },
    })[a]?.();
  });
  $('.rsearch').addEventListener('submit', e => { e.preventDefault(); submit($('.rq').value); });
  $('.rvolr').addEventListener('input', e => setVol(+e.target.value));
  $('.rpos').addEventListener('input', e => { R.seeking = true; $('.rcur').textContent = fmt(+e.target.value); });
  $('.rpos').addEventListener('change', e => { R.seeking = false; R.ready && R.player.seekTo(+e.target.value, true); });
  $('.rkey').value = st.key; $('.rkey').addEventListener('change', e => { st.key = e.target.value.trim(); save(st); toast(st.key ? '🎵 API key saved on this device' : '🎵 API key removed'); });
  $('.rduck').checked = st.duck; $('.rduck').addEventListener('change', e => { st.duck = e.target.checked; save(st); onPlaying(R.state === 1 && st.duck); });
  // keep typing in the radio from reaching the game, and its mouse clicks from steering
  root.addEventListener('keydown', e => e.stopPropagation());
  addEventListener('keydown', e => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    const f = { KeyR: () => root.querySelector('.rb').click(), KeyP: toggle, KeyN: () => step(1), KeyB: () => step(-1), Equal: () => setVol(st.vol + 10), Minus: () => setVol(st.vol - 10) }[e.code];
    if (f) { e.preventDefault(); e.stopPropagation(); f(); }
  }, true);
  ui();
  return Object.assign(R, { submit, step, toggle, setVol, playQueue, playPlaylist, root });
}
