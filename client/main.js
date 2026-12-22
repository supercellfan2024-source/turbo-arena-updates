// UI manager, menus, lobby screens, HUD and the main loop.
import { CARS, CAR_NAMES, PAINTS, WHEELS, BOOSTS, STADIUMS, STADIUM_NAMES, DECALS, GOAL_FX, DEFAULT_LOADOUT, PROTOCOL, cleanLoadout, QUICK_CHAT, SHOP_CARS, RULES, RULE_NAMES, RULE_HINTS } from '/shared/constants.js';
import { ITEMS, SLOTS, RARITY, byId, rotation } from '/shared/shop.js';
import { View } from './render/view.js';
import { initTouch, isTouch } from './touch.js';
import { bannerStyle } from './banners.js';
import { TITLES, TITLE_BY_ID } from '/shared/titles.js';
import { Input, DEFAULT_BINDS, LABELS } from './input.js';
import { Audio_ } from './audio.js';
import { Net } from './net.js';
import { Game } from './game.js';
import { setLanguage, watchText } from './i18n.js';
import { createRadio } from './radio.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('turbo.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('turbo.' + k, JSON.stringify(v)); } catch {} },
};

const keyName = k => /^Mouse\d$/.test(k) ? ['Mouse Left', 'Mouse Middle', 'Mouse Right', 'Mouse Back', 'Mouse Forward'][+k[5]] || k : k;
const settings = { v: 2, volume: .8, music: .6, sfx: .9, quality: isTouch() ? 'low' : 'high', autoRes: isTouch(), shake: true, names: true, touchOpacity: 1, lefty: false, haptics: true, motionBlur: false, camDistance: 11, camHeight: 4.1, camFov: 68, fullscreen: false, ...store.get('settings', {}) };
if (settings.camDistance < 10) settings.camDistance = 11; // bigger field, wider camera
settings.binds = { ...DEFAULT_BINDS, ...settings.binds };
settings.lang ??= navigator.language?.startsWith('es') ? 'es' : 'en';
settings.showFps ??= false;
settings.showChat ??= true;
let shownQuality = settings.quality;
const saveSettings = () => {
  store.set('settings', settings); applyTouch(); view.applySettings(); audio.applySettings(); setLanguage(settings.lang);
  if (settings.quality !== shownQuality) { shownQuality = settings.quality; if (game) game.reloadVisuals(); else view.clear(); }
  $('#fps').hidden = !settings.showFps;
};
const toggleFullscreen = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast('Press F11 for fullscreen'));
};
addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) navigator.keyboard?.lock?.().catch(() => {}); // keeps Ctrl+W and Esc in the game
  else navigator.keyboard?.unlock?.();
  if (screen === 'settings' || screen === 'main') render();
});

const view = new View($('#game'), settings);
const audio = new Audio_(settings);
function applyTouch() { const t = document.getElementById('touch'); if (!t) return; t.style.setProperty('--to', settings.touchOpacity); t.classList.toggle('lefty', !!settings.lefty); }
const input = new Input(settings, onPress);
initTouch(input, a => onPress(a), settings); applyTouch();

let loadout = cleanLoadout(store.get('loadout', DEFAULT_LOADOUT));
let isAdmin = false, adminData = null, adminUnlocked = false;
let me = null, meta = { avatars: [], regions: [] }, game = null, screen = 'main', params = {};
let friends = { friends: [], requests: [] }, party = { leader: null, members: [] }, room = null, queue = null, board = null, profile = null;
let online = false, dragX = 0, lastResult = null, preview = null;

addEventListener('pointerdown', () => { audio.start(); if (!game) audio.playMusic('menu'); }, { capture: true });
addEventListener('keydown', () => audio.start(), { once: true });
addEventListener('beforeunload', e => { if (game) e.preventDefault(); }); // guards Ctrl+W while driving

function toast(html, actions = [], ms = 4500) {
  const d = document.createElement('div'); d.className = 'toast'; d.innerHTML = html;
  for (const [label, fn] of actions) { const b = document.createElement('button'); b.className = 'btn small'; b.textContent = label; b.onclick = () => { fn(); d.remove(); }; d.append(' ', b); }
  $('#toasts').append(d); setTimeout(() => d.remove(), actions.length ? 45000 : ms);
}

const radio = createRadio({ onPlaying: on => audio.duck(on), toast: html => toast(html) });

/* ---------------- Android over-the-air updates ---------------- */
// The APK is a shell: newer game files are downloaded into the phone's cache and served by sw.js, no reinstall needed.
const native = !!window.Capacitor?.isNativePlatform?.() || new URLSearchParams(location.search).has('ota');
if (native && 'serviceWorker' in navigator) (async () => {
  try {
    await navigator.serviceWorker.register('/sw.js');
    const { checkOta } = await import('/ota.js');
    const v = await checkOta();
    if (v) toast(`📲 Turbo Arena updated to v${v}.`, [['Restart now', () => location.reload()]]);
  } catch (e) { console.warn('OTA', e); }
})();

/* ---------------- network ---------------- */
const serverCfg = await fetch('/server.json', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}));
const net = new Net(onMessage, up => { online = up; if (game?.online) status(up ? '' : 'Connection lost — reconnecting…'); else render(); }, serverCfg.url || '');

function onMessage(m) {
  switch (m.t) {
    case 'auth': case 'me':
      if (me && m.profile && m.profile.coins < me.coins - 0 && m.profile.owned?.length > me.owned?.length) { audio.coin(); audio.buy(); }
      if (me?.challenges && m.profile?.challenges && m.profile.id === me.id) { const was = me.challenges.filter(c => c.done).length, now = m.profile.challenges.filter(c => c.done).length; if (now > was && now - was < 4 && me.challenges[0]?.id === m.profile.challenges[0]?.id) { audio.unlock(); toast(`🎯 Daily challenge complete! +${m.profile.challenges.filter(c => c.done).reduce((a, c) => a + c.reward, 0) - me.challenges.filter(c => c.done).reduce((a, c) => a + c.reward, 0)} coins`); } }
      if (me && m.profile && m.profile.id === me.id) { const fresh = (m.profile.owned || []).filter(x => x.startsWith('title:') && !me.owned?.includes(x)); if (fresh.length && me.owned) { audio.unlock(); toast(`🏅 New title unlocked: <b>${esc(titleName(fresh[0].slice(6)))}</b>`); } }
      me = m.profile; if (m.avatars) meta = { avatars: m.avatars, regions: m.regions }; if (m.admin !== undefined) isAdmin = !!m.admin; loadout = cleanLoadout(me.loadout, me.owned); store.set('loadout', loadout);
      if (screen === 'auth') go('main'); else render(); break;
    case 'admin.data':
      adminData = m; adminUnlocked = true;
      if (screen === 'admin') { const el = $('#adminlive'); if (el) el.innerHTML = adminLive(); else render(); }
      break;
    case 'loggedOut': me = null; isAdmin = false; adminUnlocked = false; adminData = null; room = null; queue = null; party = { leader: null, members: [] }; go('main'); break;
    case 'kicked': toast(esc(m.text)); me = null; endGame(); go('main'); break;
    case 'error':
      if (m.req === 'resume') { me = null; render(); }
      audio.error();
      if (['login', 'register'].includes(m.req)) { const e = $('#err'); if (e) e.textContent = m.text; } else toast(esc(m.text));
      break;
    case 'notice': toast(esc(m.text)); break;
    case 'proto': if (m.v !== PROTOCOL) toast(m.v > PROTOCOL ? '⚠️ This server is newer than your game. Update the game (or the Android app) to play online without glitches.' : '⚠️ This server runs an older version than your game.', [], 15000); break;
    case 'friends': friends = m; if (screen === 'social' || screen === 'room') render(); break;
    case 'party': party = m; render(); break;
    case 'room': room = m.code ? m : null; if (room && !game) go('room'); else if (!room && screen === 'room') go('main'); else render(); break;
    case 'queue': queue = m.state === 'searching' ? { ...m, since: Date.now() } : null; if (m.state === 'found') toast('Match found!'); render(); break;
    case 'invite':
      toast(`<b>${esc(m.username)}</b> invited you to ${m.kind === 'party' ? 'a party' : 'a private room'}`,
        [['Join', () => net.send(m.kind === 'party' ? { t: 'party.accept', user: m.from } : { t: 'room.join', code: m.code })], ['Ignore', () => {}]]);
      audio.ui(); break;
    case 'leaderboard': board = m; if (screen === 'leaderboard') render(); break;
    case 'profile':
      profile = m.profile;
      if (me && m.profile.id === me.id) me = m.profile;
      if (screen === 'profile' || screen === 'main') render(); break;
    case 'match.start':
      if (m.resumed && Date.now() - leftIntent < 20000) { net.send({ t: 'match.leave' }); break; } // you walked out on purpose; never drag you back in
      leftIntent = 0; startedAt = Date.now(); startOnline(m); break;
    case 'match.none': // the server has no match for this account (it ended, or the server restarted)
      if (game?.online && !lastResult && Date.now() - startedAt > 10000) { toast('That match no longer exists'); endGame(); go(room ? 'room' : 'main'); }
      break;
    case 's': if (game?.online) game.snapshot(m); break;
    case 'match.events': if (game?.online) { if (m.stats) game.match.stats = m.stats; game.events(m.events); } break;
    case 'match.chat': if (game?.online) chatLine(m.id, m.n, m.text); break;
    case 'match.presence': if (game?.online) { const p = game.players.find(x => x.id === m.id); if (p && m.id !== game.you) toast(`${esc(p.name)} ${m.connected ? 'reconnected' : m.left ? 'left the match' : 'disconnected'}`); } break;
    case 'match.result': if (game?.online) showEnd(m); net.send({ t: 'profile' }); break;
  }
}

/* ---------------- match control ---------------- */
function beginGame(cfg) {
  endGame(); lastResult = null;
  game = new Game(cfg, { view, audio, input, onEvent });
  input.playing = true; $('#hud').hidden = false; $('#banner').textContent = ''; $('#feed').textContent = ''; status('');
  closeSay(); for (const id of ['#chat', '#points', '#tab']) $(id).textContent = ''; $('#replay').hidden = true;
  const training = game.match.opts.training;
  const rh = RULE_HINTS[game.match.rules];
  $('#hint').textContent = `${rh ? rh + ' · ' : ''}ESC pause · C ball camera · Tab scores · 1-4 quick chat · Enter write${training ? ' · R reset car · T reset ball' : ''}`;
  go('game');
  if (settings.fullscreen) document.documentElement.requestFullscreen?.().catch(() => {});
}
function startOnline(m) {
  if (m.resumed) toast('Rejoined your match');
  queue = null;
  beginGame({ players: m.players, you: m.you, stadium: m.stadium, online: true, net, seq: m.seq, snapshot: m.snapshot,
    opts: { duration: m.duration, training: m.mode === 'training', rules: m.rules } });
  game.playlist = m.playlist;
}
function startOffline({ size = 1, oppSize = size, level = 'normal', stadium, duration = 300, training = false, shooting = false, rules = 'soccer' }) {
  const pick = (kind, free, i) => { const all = [...free, ...ITEMS.filter(x => x.kind === kind).map(x => x.value)]; return all[(i * 5 + 2) % all.length]; };
  const botLoad = i => ({ car: [...CARS, ...SHOP_CARS][(i * 3 + 2) % (CARS.length + SHOP_CARS.length)], paint: PAINTS[(i + 2) % PAINTS.length], wheels: pick('wheels', WHEELS, i), boost: pick('boost', BOOSTS, i), decal: pick('decal', DECALS, i), goal: pick('goal', GOAL_FX, i) });
  const players = [{ id: 'me', name: me?.username || 'You', team: 0, loadout }], bots = [];
  if (!training) {
    for (let i = 1; i < size; i++) bots.push({ id: `a${i}`, team: 0 });
    for (let i = 0; i < oppSize; i++) bots.push({ id: `b${i}`, team: 1 });
  }
  bots.forEach((b, i) => { b.level = level; players.push({ id: b.id, name: `Bot ${['Ion', 'Vex', 'Juno', 'Rook', 'Nyx'][i]}`, team: b.team, loadout: botLoad(i + 1) }); });
  beginGame({ players, bots, you: 'me', stadium: stadium || STADIUMS[(Math.random() * 3) | 0], opts: { duration, training, shooting, rules } });
}
function endGame() {
  if (!game) return;
  closeSay(); game.destroy(); game = null; input.playing = false; $('#hud').hidden = true; $('#speed').style.opacity = 0;
  audio.playMusic('menu');
}
let leftIntent = 0, startedAt = 0; // timestamps (ms)
function leaveMatch() {
  if (game?.online) { leftIntent = Date.now(); net.send({ t: 'match.leave' }); }
  endGame(); go(room ? 'room' : 'main');
}
function onPress(action) {
  if (!game) { if (action === 'pause' && screen !== 'main') go('main'); return; }
  if (action === 'pause' && !lastResult) { game.paused = screen === 'settings' ? true : !game.paused; screen = 'game'; render(); }
  if (action === 'ballCam') { game.ballCam = !game.ballCam; feed(`Ball camera ${game.ballCam ? 'on' : 'off'}`); }
  if (game.paused) return;
  if (action === 'reset') game.resetCar();
  if (action === 'resetBall') game.resetBall();
  if (action.startsWith('chat')) quickChat(+action.slice(4) - 1);
  if (action === 'say') openSay();
}

let chatAt = 0;
function chatLine(id, n, text) {
  const p = game?.players.find(x => x.id === id);
  if (!p || !settings.showChat || !(text || QUICK_CHAT[n])) return;
  audio.chat();
  const d = document.createElement('div');
  d.innerHTML = `<b style="color:${p.team ? '#ff9a3d' : '#4aa8ff'}">${esc(p.name)}:</b> <span></span>`;
  const said = d.querySelector('span');
  if (text) said.dataset.raw = '1'; // what players type is shown as written, never translated or read as HTML
  said.textContent = text || QUICK_CHAT[n];
  $('#chat').append(d); while ($('#chat').children.length > 4) $('#chat').firstChild.remove();
  setTimeout(() => d.remove(), 8000); audio.ui();
}
function quickChat(n) {
  if (!game || Date.now() - chatAt < 1200) return;
  chatAt = Date.now();
  if (game.online) return net.send({ t: 'match.chat', n });
  chatLine(game.you, n);
  const current = game, mate = game.players.find(p => p.id !== game.you && p.team === game.match.car(game.you).team);
  if (mate && n !== 2 && !game.match.opts.training) setTimeout(() => { if (game === current) chatLine(mate.id, n === 3 ? 0 : 2); }, 900);
}
const closeSay = () => { $('#say').hidden = true; $('#sayin').value = ''; $('#sayin').blur(); };
function openSay() {
  if (!settings.showChat) return;
  input.held.clear(); // the car must not keep driving while you type
  $('#say').hidden = false; $('#sayin').focus();
}
$('#sayin').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeSay(); } });
$('#sayin').addEventListener('blur', () => { $('#say').hidden = true; });
$('#say').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('#sayin').value.trim().slice(0, 80);
  closeSay();
  if (!game || !text) return;
  if (game.online) net.send({ t: 'match.say', text }); else chatLine(game.you, -1, text);
});
function points(n, label) {
  const d = document.createElement('div');
  d.innerHTML = `<b>+${n}</b> <span>${label}</span>`;
  $('#points').append(d); setTimeout(() => d.remove(), 2200);
}

/* ---------------- HUD ---------------- */
const status = t => { $('#status').textContent = t; };
let feedTimer, bannerTimer;
const feed = t => { $('#feed').textContent = t; clearTimeout(feedTimer); feedTimer = setTimeout(() => { $('#feed').textContent = ''; }, 2500); };
function banner(html, color = '#fff', ms = 1200) {
  const b = $('#banner'); b.innerHTML = html; b.style.color = color; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  clearTimeout(bannerTimer); if (ms) bannerTimer = setTimeout(() => { b.textContent = ''; }, ms);
}
const nameOf = id => esc(game?.players.find(p => p.id === id)?.name || '');
function onEvent(e) {
  if (e.type === 'countdown') banner('3', '#fff', 1000);
  if (e.type === 'count') banner(e.n, '#fff', 1000);
  if (e.type === 'go') banner('GO!', '#22e8ff', 800);
  if (e.type === 'overtime') { banner('OVERTIME', '#ffd23f', 2500); audio.overtime(); audio.playMusic('overtime'); }
  if (e.type === 'save') feed(`${game.players.find(p => p.id === e.id)?.name} made a save!`);
  if (e.type === 'shot' && e.id === game.you) points(10, 'Shot');
  if (e.type === 'save' && e.id === game.you) points(50, 'Save');
  if (e.type === 'demo' && e.by === game.you) points(25, 'Demolition');
  if (e.type === 'goal' && e.scorer === game.you) points(100, 'Goal');
  if (e.type === 'goal' && e.assist === game.you) points(50, 'Assist');
  if (e.type === 'replay') { banner('', '#fff', 0); $('#replay').hidden = false; $('#replayby').textContent = nameOf(e.scorer) ? game.players.find(p => p.id === e.scorer).name : ''; $('#replayskip').hidden = game.online; }
  if (e.type === 'goal') banner(`GOAL!<small>${e.scorer ? nameOf(e.scorer) : ''}${e.assist ? ' · assist ' + nameOf(e.assist) : ''}</small>`, e.team ? '#ff9a3d' : '#4aa8ff', 3000);
  if (e.type === 'demo') {
    if (e.id === game.you) banner('DEMOLISHED', '#ff5a3d', 2600);
    else if (e.by === game.you) feed(`Demolished ${game.players.find(p => p.id === e.id)?.name}!`);
  }
  if (e.type === 'end' && !game.online) showEnd(e);
}
function showEnd(result) {
  lastResult = result; game.paused = false;
  const team = game.players.find(p => p.id === game.you).team;
  audio.end(result.winner === team);
  banner('', '#fff', 0); render();
}
const clockText = m => m.opts.training ? '∞' : (s => `${m.overtime ? '+' : ''}${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`)(m.overtime ? Math.floor(m.time) : Math.ceil(m.time));
function hud() {
  const m = game.match, car = m.car(game.you);
  $('#s0').textContent = m.score[0]; $('#s1').textContent = m.score[1];
  $('#clock').textContent = clockText(m);
  if (!m.opts.training && !m.overtime && m.phase === 'play') { const sec = Math.ceil(m.time); if (sec <= 10 && sec > 0 && sec !== hud.last) { hud.last = sec; audio.tick(sec <= 5); } }
  const b = m.opts.training ? 100 : Math.round(car.boost);
  $('#boost').textContent = b; $('#gauge').style.setProperty('--v', b);
  $('#speed').style.opacity = Math.max(0, Math.min(1, (Math.hypot(car.v.x, car.v.y, car.v.z) - 24) / 10));
  view.stadium?.setInfo(m.score, m.opts.training ? '' : clockText(m), m.phase === 'goal' ? 'GOAL!' : m.overtime ? 'OVERTIME' : '');
  if (!game.replay) $('#replay').hidden = true;
  scoreboard(input.down('scoreboard') || !!input.pad()?.buttons[11]?.pressed);
  ballArrow();
  if (game.online && net.open) status(`${game.playlist.toUpperCase()} · ping ${net.ping} ms`);
}

let tabHtml = '';
function scoreboard(show) {
  const s = game.match.stats;
  const html = !show || lastResult ? '' : `<table><tr><th>Player</th><th>Goals</th><th>Assists</th><th>Saves</th><th>Shots</th><th>Score</th></tr>${[...game.players].sort((a, b) => a.team - b.team || s[b.id].score - s[a.id].score)
    .map(p => `<tr><td style="color:${p.team ? '#ff9a3d' : '#4aa8ff'}">${esc(p.name)}</td><td>${s[p.id].goals}</td><td>${s[p.id].assists}</td><td>${s[p.id].saves}</td><td>${s[p.id].shots}</td><td>${s[p.id].score}</td></tr>`).join('')}</table>`;
  if (html !== tabHtml || $('#tab').innerHTML === '') { $('#tab').innerHTML = html; tabHtml = html; }
}
// without ball camera, an arrow at the screen edge points to an off-screen ball
function ballArrow() {
  const el = $('#arrow'), b = game.world.ball;
  if (game.ballCam || game.replay || b.hidden || game.match.phase === 'goal') { el.hidden = true; return; }
  const v = view.camera.position.clone().set(b.p.x, b.p.y, b.p.z).applyMatrix4(view.camera.matrixWorldInverse);
  const behind = v.z > 0;
  v.applyMatrix4(view.camera.projectionMatrix);
  let x = v.x, y = v.y;
  if (behind) { x = -x; y = -Math.abs(y) - 1; }
  if (!behind && Math.abs(x) < 1 && Math.abs(y) < 1) { el.hidden = true; return; }
  const k = .88 / Math.max(Math.abs(x), Math.abs(y)); x *= k; y *= k;
  el.hidden = false;
  el.style.left = `${(x + 1) * 50}%`; el.style.top = `${(1 - y) * 50}%`;
  el.style.transform = `translate(-50%,-50%) rotate(${Math.atan2(-y * innerHeight, x * innerWidth)}rad)`;
}

function adminLive() {
  const d = adminData; if (!d) return '';
  return `<div class="mute">Online now: ${d.online.length} · Accounts: ${d.totals.accounts} · Banned: ${d.totals.banned}</div>
    <div class="admintable">${d.online.map(p => `<span>${esc(p.username)} · 🪙 ${p.coins} · ${p.mmr} MMR</span>`).join('') || '<span>Nobody else online</span>'}</div>
    <details><summary>Recent actions</summary>${d.log.map(l => `<div class="mute">${new Date(l.at).toLocaleTimeString()} ${esc(l.action)} ${esc(l.detail)}</div>`).join('')}</details>`;
}

/* ---------------- screens ---------------- */
const resetSession = () => { me = null; isAdmin = false; adminUnlocked = false; adminData = null; room = null; queue = null; party = { leader: null, members: [] }; friends = { friends: [], requests: [] }; };
// ---- play with friends: join a friend's server, or open a public link to this PC ----
let hostInfo = null, hostBusy = false;
async function refreshHost() {
  try { const r = await fetch('/api/info', { cache: 'no-store' }); const j = await r.json(); if (JSON.stringify(j) !== JSON.stringify(hostInfo)) { hostInfo = j; if (screen === 'online') render(); } } catch {}
}
setInterval(() => { if (screen === 'online' && !net.server) refreshHost(); }, 2000);
function go(name, p = {}) { if (name === 'online') refreshHost(); if (name !== 'shop') preview = null; screen = name; params = p; render(); }
const btn = (label, act, cls = '', attrs = '') => `<button class="btn ${cls}" data-act="${act}" ${attrs}>${label}</button>`;
const back = (to = 'main') => btn('← Back', `go:${to}`, 'small');
const opts = (list, cur, label = x => x) => list.map(v => `<option value="${v}" ${v == cur ? 'selected' : ''}>${label(v)}</option>`).join('');
const needLogin = () => me ? '' : `<p class="mute">Online features need an account.</p>${btn('Log in / Register', 'go:auth', 'primary')}`;

const has = (kind, value) => !!me?.owned?.includes(`${kind}:${value}`);
// free options plus whatever the player bought, as selectable buttons
const choices = (kind, free) => [...free, ...ITEMS.filter(i => i.kind === kind && has(kind, i.value)).map(i => i.value)]
  .map(v => btn(byId[`${kind}:${v}`]?.name || v, `set:${kind}:${v}`, loadout[kind] === v ? 'on' : '')).join('');
const titleName = id => TITLE_BY_ID[id]?.name || '';
const nameplate = p => `<div class="plate" style="${bannerStyle(p.loadout?.banner)}"><span class="av">${p.avatar}</span><div><b>${esc(p.username)}</b>${titleName(p.loadout?.title) ? `<div class="ttl">${esc(titleName(p.loadout.title))}</div>` : ''}</div></div>`;
const coinTag = () => me ? `<span class="coins">🪙 ${me.coins}</span>` : '';

const screens = {
  shop: () => {
    const rot = rotation();
    const card = id => {
      const i = byId[id], mine = has(i.kind, i.value), equipped = loadout[i.kind] === i.value;
      return `<div class="item" style="border-color:${RARITY[i.rarity]}"><div class="mute">${SLOTS[i.kind]} · <span style="color:${RARITY[i.rarity]}">${i.rarity}</span></div><b>${i.name}</b>${i.kind === 'banner' ? `<div class="bn" style="${bannerStyle(i.value)}"></div>` : ''}<div class="row">
        ${mine ? (equipped ? '<span class="mute">Equipped</span>' : btn('Equip', `set:${i.kind}:${i.value}`, 'small primary')) : btn(`🪙 ${i.price}`, `buy:${i.id}`, 'small primary', me && me.coins >= i.price ? '' : 'disabled')}
        ${i.kind === 'banner' ? '' : btn('Preview', `preview:${i.id}`, 'small')}</div></div>`;
    };
    return `<div class="panel">${back()}<div class="row spread"><h2>Item shop</h2>${coinTag()}</div>
      <p class="mute">New selection in <span id="shoptime"></span>. Cosmetic only, no real money. Earn coins in online matches (casual and ranked pay the most) and from the daily login bonus.</p>
      ${me ? '' : needLogin()}<h3>New cars</h3><div class="items">${SHOP_CARS.map(c => card(`car:${c}`)).join('')}</div><h3>Today's offers</h3><div class="items">${rot.items.map(card).join('')}</div></div>`;
  },
  online: () => {
    const t = hostInfo?.tunnel, linked = !!net.server;
    const where = linked ? `<b>${esc(net.server)}</b> ${online ? '🟢 connected' : '🟠 connecting…'}` : `<b>This PC</b> ${online ? '🟢' : '🟠'}`;
    const host = linked ? `<p class="mute">You are playing on a friend's server. To host your own, switch back to this PC first.</p>`
      : !hostInfo ? '<p class="mute">Loading…</p>'
      : !hostInfo.canTunnel ? '<p class="mute">Open the game on the PC that runs it to create an invite link.</p>'
      : t.status === 'ready' ? `<p>Your link is ready. Friends open it in any browser (nothing to install) or paste it in <i>Join a friend</i>:</p>
          <div class="row"><input id="mylink" readonly value="${esc(t.url)}" style="flex:1">${btn('Copy', 'copylink', 'small primary')}</div>
          <p class="mute">Keep this game open while they play. The link changes every time you create it.</p>${btn('Close link', 'tunnel:0', 'small')}`
      : t.status === 'starting' ? `<div class="row"><div class="spinner"></div><span>${esc(t.step || 'Starting…')}</span></div>`
      : `${t.status === 'error' ? `<div class="error">${esc(t.error)}</div>` : ''}${btn('Create invite link', 'tunnel:1', 'primary')}
         <p class="mute">Free, no account. The first time it downloads a small helper (about 40 MB).</p>`;
    const lan = !linked && hostInfo?.lan?.length ? `<p class="mute">Same Wi-Fi/network: friends can open ${hostInfo.lan.map(esc).join(' or ')}</p>` : '';
    return `<div class="panel narrow">${back()}<h2>Server</h2>
      <p class="mute">Everyone has to be on the <b>same server</b> to see each other. Playing on: ${where}</p>
      <h3>Host (you create the server)</h3>${host}${lan}
      <h3>Join a friend</h3>
      <label class="field">Their link or address<input id="srv" placeholder="https://….trycloudflare.com" value="${esc(linked ? net.server : '')}"></label>
      <div class="row">${btn('Connect', 'srvJoin', 'primary')}${btn('Use this PC', 'srvLocal')}${serverCfg.url ? btn('Official server', 'srvDefault') : ''}</div><div class="error" id="srverr"></div></div>`;
  },
  main: () => `<nav class="menu"><img class="logo" src="/art/logo.png" alt="Turbo Arena">
    ${btn('Play', 'go:play', 'primary')}${btn('Training', 'go:training')}${btn('Shop', 'go:shop')}${btn('Garage', 'go:garage')}${btn('Customization', 'go:custom')}
    ${isAdmin ? btn('🛠 Admin', 'go:admin') : ''}${btn('Settings', 'go:settings')}${btn(document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen', 'fullscreen')}${btn('Exit', 'exit')}</nav>
    <div class="account">${me ? `<b>${me.avatar} ${esc(me.username)}</b> ${coinTag()}<div class="mute">${me.rank} · ${me.mmr} MMR</div>
      <div class="row">${btn('Profile', 'profile', 'small')}${btn(`Friends${friends.requests.length ? ` (${friends.requests.length})` : ''}`, 'social', 'small')}${btn('Leaderboards', 'lb:global', 'small')}${btn('Log out', 'logout', 'small')}</div>`
      : `<div class="mute">${online ? 'Server online' : 'Connecting to server…'}${net.server ? ' · ' + esc(net.server) : ''}</div>${btn('Log in / Register', 'go:auth', 'small primary')}`}
      ${party.members.length ? `<h3>Party</h3>${party.members.map(x => `<div>${x.id === party.leader ? '👑 ' : ''}${esc(x.username)}${me && party.leader === me.id && x.id !== me.id ? ' ' + btn('✕', `pkick:${x.id}`, 'small') : ''}</div>`).join('')}${btn('Leave party', 'pleave', 'small')}` : ''}
      ${room ? `<div>${btn(`Return to room ${room.code}`, 'go:room', 'small primary')}</div>` : ''}</div>`,

  auth: () => `<div class="panel narrow">${back()}<h2>Account</h2>
    <label class="field">Username<input id="user" maxlength="16" autocomplete="username"></label>
    <label class="field">Password (8+ characters)<input id="pass" type="password" maxlength="128" autocomplete="current-password"></label>
    <label class="field">Region (for new accounts)<select id="region">${opts(['NA', 'SA', 'EU', 'AS', 'OC'], 'SA')}</select></label>
    <div class="row">${btn('Log in', 'auth:login', 'primary')}${btn('Create account', 'auth:register')}</div><div class="error" id="err"></div></div>`,

  play: () => {
    const size = params.size || 1;
    return `<div class="panel">${back()}<h2>Play</h2><h3>Team size</h3><div class="row">${[1, 2, 3].map(n => btn(`${n}v${n}`, `size:${n}`, n === size ? 'on' : '')).join('')}</div>
    <h3>Online matchmaking</h3>${me ? `<div class="row">${btn('Casual match', `queue:casual:${size}`, 'primary')}${btn('Ranked match', `queue:ranked:${size}`, 'primary')}${btn('Casual Hoops', `queue:casual:${size}:hoops`)}${btn('Casual Volley', `queue:casual:${size}:volley`)}</div>
      <h3>Private match</h3><div class="row">${btn('Create room', `create:match:${size}`)}<input id="code" maxlength="6" placeholder="ROOM CODE" style="width:140px;text-transform:uppercase">${btn('Join', 'join')}</div>` : needLogin()}
    <h3>Versus AI bots (offline)</h3><div class="row">${['easy', 'normal', 'hard'].map(l => btn(l, `bots:${size}:${l}`)).join('')}</div>
    <h3>Custom match vs bots</h3><div class="row">Your team <select id="c1">${opts([1, 2, 3], size)}</select> Opponents <select id="c2">${opts([1, 2, 3], size)}</select>
      <select id="c3">${opts(['easy', 'normal', 'hard'], 'normal')}</select><select id="c4">${opts(STADIUMS, 'neon', s => STADIUM_NAMES[s])}</select>
      <select id="c5">${opts([60, 180, 300, 600], 300, s => s / 60 + ' min')}</select><select id="c6">${opts(RULES, 'soccer', r => RULE_NAMES[r])}</select>${btn('Start', 'customMatch', 'primary')}</div></div>`;
  },

  training: () => `<div class="panel narrow">${back()}<h2>Training</h2>
    <label class="field">Stadium<select id="tst">${opts(STADIUMS, 'neon', s => STADIUM_NAMES[s])}</select></label>
    <label class="field">Game mode<select id="trules">${opts(RULES, 'soccer', r => RULE_NAMES[r])}</select></label>
    <div class="row">${btn('Free play', 'free', 'primary')}${btn('Shooting practice', 'shoot', 'primary')}</div>
    <h3>Training with friends</h3>${me ? `${btn('Create training room', 'create:training:3')}<p class="mute">Share the room code, or invite friends from the lobby.</p>` : needLogin()}</div>`,

  garage: () => `<div class="panel narrow">${back()}<h2>Garage</h2><p class="mute">Drag the car to rotate it. All cars share one hitbox, so choose by style.</p>
    <h3>Vehicle</h3><div class="row">${choices('car', CARS)}${SHOP_CARS.filter(c => !has('car', c)).map(c => btn(`🔒 ${CAR_NAMES[c]}`, 'go:shop')).join('')}</div>
    ${btn('Paint & wheels →', 'go:custom')}</div>`,

  custom: () => `<div class="panel narrow">${back()}<h2>Customization</h2>
    <h3>Paint</h3><div class="row">${[...PAINTS, ...ITEMS.filter(i => i.kind === 'paint' && has('paint', i.value)).map(i => i.value)].map(p => `<button class="swatch ${loadout.paint === p ? 'on' : ''}" style="background:${p}" data-act="set:paint:${p}" aria-label="${p}"></button>`).join('')}</div>
    <h3>Decal</h3><div class="row">${choices('decal', DECALS)}</div>
    <h3>Wheels</h3><div class="row">${choices('wheels', WHEELS)}</div>
    <h3>Boost</h3><div class="row">${choices('boost', BOOSTS)}</div>
    <h3>Goal explosion</h3><div class="row">${choices('goal', GOAL_FX)}</div>
    <h3>Banner</h3><div class="row">${choices('banner', ['plain'])}</div>
    <h3>Title</h3>${me ? `<div class="row">${btn('None', 'set:title:none', loadout.title === 'none' ? 'on small' : 'small')}${TITLES.map(t => has('title', t.id) ? btn(t.name, `set:title:${t.id}`, loadout.title === t.id ? 'on small' : 'small') : `<span class="locked" title="${esc(t.desc)}">🔒 ${t.name}<small>${esc(t.desc)}</small></span>`).join('')}</div>` : needLogin()}
    <p class="mute">More in the ${btn('Shop', 'go:shop', 'small')}</p>
    ${me ? `<h3>Avatar</h3><div class="row">${meta.avatars.map(a => btn(a, `avatar:${a}`, me.avatar === a ? 'on small' : 'small')).join('')}</div>` : ''}
    ${btn('← Choose vehicle', 'go:garage')}</div>`,

  admin: () => `<div class="panel">${back()}<h2>Admin</h2>${!isAdmin ? '<p class="mute">Not available.</p>' : !adminUnlocked ? `
    <p class="mute">Enter your password to unlock the panel (stays open for 20 minutes).</p>
    <label class="field">Password<input id="apass" type="password" maxlength="128" autocomplete="current-password"></label>${btn('Unlock', 'adm:unlock', 'primary')}` : `
    <div id="adminlive">${adminLive()}</div>
    <h3>Player</h3><label class="field">Username<input id="a-user" maxlength="16" list="a-online"></label>
    <datalist id="a-online">${(adminData?.online || []).map(p => `<option value="${esc(p.username)}">`).join('')}</datalist>
    <h3>Coins</h3><div class="row"><input id="a-amount" type="number" value="1000" style="width:130px">${btn('Add / remove', 'adm:coins:add', 'small')}${btn('Set exactly', 'adm:coins:set', 'small')}${btn('Reset daily bonus', 'adm:bonus', 'small')}</div>
    <h3>Items</h3><div class="row"><select id="a-item"><option value="all">Everything</option>${ITEMS.map(i => `<option value="${i.id}">${i.name} (${SLOTS[i.kind]})</option>`).join('')}</select>${btn('Give', 'adm:give', 'small')}${btn('Take away', 'adm:take', 'small')}</div>
    <h3>Rank</h3><div class="row"><input id="a-mmr" type="number" value="1000" min="0" max="4000" style="width:130px">${btn('Set MMR', 'adm:mmr', 'small')}</div>
    <h3>Moderation</h3><div class="row">${btn('Kick', 'adm:kick', 'small')}${btn('Ban', 'adm:ban', 'small')}${btn('Unban', 'adm:unban', 'small')}</div>
    <h3>Announcement to everyone online</h3><div class="row"><input id="a-text" maxlength="140" placeholder="Message" style="flex:1">${btn('Send', 'adm:announce', 'small primary')}</div>`}</div>`,

  settings: () => `<div class="panel">${game ? btn('← Back', 'go:game', 'small') : back()}<div class="row spread"><h2>Settings</h2>${btn('Server', 'go:online', 'small')}</div>
    ${[['volume', 'Master volume'], ['music', 'Music'], ['sfx', 'Effects']].map(([k, l]) => `<div class="row spread">${l}<input type="range" min="0" max="1" step="0.05" value="${settings[k]}" data-set="${k}"></div>`).join('')}
    <div class="row spread">Camera distance<input type="range" min="7" max="14" step="0.5" value="${settings.camDistance}" data-set="camDistance"></div>
    <div class="row spread">Camera height<input type="range" min="2.5" max="7" step="0.1" value="${settings.camHeight}" data-set="camHeight"></div>
    <div class="row spread">Field of view<input type="range" min="60" max="90" step="1" value="${settings.camFov}" data-set="camFov"></div>
    <div class="row spread">Language<select data-set="lang"><option value="es" ${settings.lang === 'es' ? 'selected' : ''}>Español</option><option value="en" ${settings.lang === 'en' ? 'selected' : ''}>English</option></select></div>
    <div class="row spread">Graphics<select data-set="quality">${opts(['low', 'medium', 'high', 'ultra'], settings.quality)}</select></div>
    <div class="row spread">Screen${btn(document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen', 'fullscreen', 'small')}</div>
    ${isTouch() ? `<div class="row spread">Touch controls opacity<input type="range" min="0.25" max="1" step="0.05" value="${settings.touchOpacity}" data-set="touchOpacity"></div>
    <div class="row spread">Left-handed layout<input type="checkbox" data-set="lefty" ${settings.lefty ? 'checked' : ''}></div>
    <div class="row spread">Vibration<input type="checkbox" data-set="haptics" ${settings.haptics ? 'checked' : ''}></div>` : ''}
    ${native ? `<div class="row spread">Downloaded game update ${btn('Reset to APK version', 'otareset', 'small')}</div>` : ''}
    <div class="row spread">Auto resolution (keeps FPS up on weak devices)<input type="checkbox" data-set="autoRes" ${settings.autoRes ? 'checked' : ''}></div>
    <div class="row spread">Screen shake<input type="checkbox" data-set="shake" ${settings.shake !== false ? 'checked' : ''}></div>
    <div class="row spread">Player name tags<input type="checkbox" data-set="names" ${settings.names !== false ? 'checked' : ''}></div>
    <div class="row spread">Show chat<input type="checkbox" data-set="showChat" ${settings.showChat ? 'checked' : ''}></div>
    <div class="row spread">Show FPS<input type="checkbox" data-set="showFps" ${settings.showFps ? 'checked' : ''}></div>
    <div class="row spread">Motion blur<input type="checkbox" data-set="motionBlur" ${settings.motionBlur ? 'checked' : ''}></div>
    <div class="row spread">Fullscreen in matches (stops Ctrl+W closing the tab in Chrome/Edge)<input type="checkbox" data-set="fullscreen" ${settings.fullscreen ? 'checked' : ''}></div>
    <h3>Key bindings (click, then press a key or mouse button)</h3><table>${Object.keys(LABELS).map(a => `<tr><td>${LABELS[a]}</td><td>${btn(params.capture === a ? 'press a key…' : settings.binds[a].map(keyName).join(' / '), `bind:${a}`, 'small')}</td></tr>`).join('')}</table>
    <div class="row">${btn('Restore defaults', 'defaults', 'small')}</div>
    <p class="mute">Gamepad: RT/LT drive, left stick steer and air pitch, A jump, B boost, X drift, Y ball camera, LB/RB roll, Start pause.</p></div>`,

  room: () => {
    if (!room) return screens.main();
    const host = me.id === room.host, mine = room.members.find(x => x.id === me.id), s = room.settings;
    const sel = (k, list, label) => `<select data-room="${k}" ${host ? '' : 'disabled'}>${opts(list, s[k], label)}</select>`;
    const invitable = friends.friends.filter(f => f.status !== 'offline' && !room.members.some(x => x.id === f.id));
    return `<div class="panel">${btn('← Leave room', 'leaveRoom', 'small')}<h2>${s.mode === 'training' ? 'Training room' : 'Private match'}</h2>
    <div class="row spread"><div><div class="mute">ROOM CODE</div><div class="code">${room.code}</div></div>${btn('Copy', 'copy', 'small')}</div>
    <div class="row">${sel('mode', ['match', 'training'])}${sel('size', [1, 2, 3], n => `${n}v${n}`)}${sel('stadium', STADIUMS, x => STADIUM_NAMES[x])}${sel('duration', [60, 180, 300, 600], x => x / 60 + ' min')}${sel('rules', RULES, r => RULE_NAMES[r])}</div>
    <div class="teams">${['blue', 'orange'].map((c, t) => `<div class="teamcol ${c}"><h3>${c}</h3>${room.members.filter(x => x.team === t).map(x => `<div class="row spread"><span>${x.avatar} ${x.id === room.host ? '👑 ' : ''}${esc(x.username)}</span>
      <span class="mute">${x.inMatch ? 'in match' : !x.connected ? 'disconnected' : x.id === room.host ? 'host' : x.ready ? '✅ ready' : 'not ready'} ${host && x.id !== me.id ? btn('Kick', `kick:${x.id}`, 'small') : ''}</span></div>`).join('')}
      ${mine.team !== t ? btn(`Join ${c}`, `team:${t}`, 'small') : ''}</div>`).join('')}</div>
    <div class="row">${host ? btn('Start match', 'start', 'primary') : btn(mine.ready ? 'Not ready' : 'Ready', `ready:${mine.ready ? 0 : 1}`, 'primary')}</div>
    ${invitable.length ? `<h3>Invite friends</h3><div class="row">${invitable.map(f => btn(`+ ${esc(f.username)}`, `rinvite:${f.id}`, 'small')).join('')}</div>` : ''}</div>`;
  },

  social: () => `<div class="panel">${back()}<h2>Friends</h2><div class="row"><input id="fname" placeholder="Player username" maxlength="16">${btn('Add friend', 'fadd', 'primary')}</div>
    ${friends.requests.length ? `<h3>Requests</h3>${friends.requests.map(r => `<div class="row spread">${esc(r.username)}<span>${btn('Accept', `fans:${r.id}:1`, 'small')} ${btn('Decline', `fans:${r.id}:0`, 'small')}</span></div>`).join('')}` : ''}
    <h3>Your friends</h3>${friends.friends.length ? friends.friends.map(f => `<div class="row spread"><span>${f.status === 'offline' ? '⚫' : '🟢'} ${f.avatar} ${esc(f.username)} <span class="mute">${f.status}</span></span><span>
      ${f.status !== 'offline' ? btn('Party invite', `pinv:${f.id}`, 'small') : ''} ${f.room ? btn('Join lobby', `joinf:${f.room}`, 'small') : ''} ${btn('Profile', `profile:${f.id}`, 'small')} ${btn('Remove', `frm:${f.id}`, 'small')}</span></div>`).join('') : '<p class="mute">No friends yet.</p>'}</div>`,

  leaderboard: () => `<div class="panel">${back()}<h2>Leaderboards</h2><div class="row">${['global', 'region', 'friends'].map(s => btn(s, `lb:${s}`, board?.scope === s ? 'on small' : 'small')).join('')}</div>
    ${board ? `<p class="mute">Season ${board.season.season}, ends ${new Date(board.season.endsAt).toLocaleDateString()}. Placed players appear after 5 ranked matches.</p>
    <table><tr><th>#</th><th>Player</th><th>Rank</th><th>MMR</th><th>Wins</th><th>Goals</th><th>MVP</th></tr>${board.rows.map((r, i) => `<tr class="${r.id === me?.id ? 'me' : ''}"><td>${i + 1}</td><td>${r.avatar} ${esc(r.username)}</td><td>${r.rank}</td><td>${r.mmr}</td><td>${r.wins}</td><td>${r.goals}</td><td>${r.mvps}</td></tr>`).join('')}</table>` : '<p>Loading…</p>'}</div>`,

  profile: () => {
    const p = profile; if (!p) return `<div class="panel">${back()}Loading…</div>`;
    return `<div class="panel">${back()}${nameplate(p)}${p.challenges ? `<h3>Daily challenges</h3>${p.challenges.map(c => `<div class="chal ${c.done ? 'done' : ''}"><span>${c.done ? '✅' : '🎯'} ${esc(c.text)}</span><span class="bar"><i style="width:${Math.round(c.progress / c.target * 100)}%"></i></span><small>${c.progress}/${c.target} · 🪙${c.reward}</small></div>`).join('')}` : ''}<p>${p.rank} · ${p.mmr} MMR · ${p.region}${p.position ? ` · global #${p.position}` : ''}</p>
    <table><tr><th>Wins</th><th>Losses</th><th>Goals</th><th>Assists</th><th>Saves</th><th>MVPs</th><th>Playtime</th></tr>
    <tr><td>${p.wins}</td><td>${p.losses}</td><td>${p.goals}</td><td>${p.assists}</td><td>${p.saves}</td><td>${p.mvps}</td><td>${(p.playtime / 3600) | 0}h ${((p.playtime % 3600) / 60) | 0}m</td></tr></table>
    ${p.rewards.length ? `<h3>Season rewards</h3><p>${p.rewards.map(r => '🏆 ' + r.title).join('<br>')}</p>` : ''}
    <h3>Match history</h3>${p.history.length ? `<table><tr><th>When</th><th>Mode</th><th>Result</th><th>Score</th><th>Goals</th><th>MMR</th></tr>${p.history.map(h => `<tr><td>${new Date(h.ts).toLocaleString()}</td><td>${h.playlist} ${h.size}v${h.size}</td><td>${h.won ? 'Win' : 'Loss'}${h.mvp ? ' ⭐' : ''}</td><td>${h.team ? `${h.score1}-${h.score0}` : `${h.score0}-${h.score1}`}</td><td>${h.goals}</td><td>${h.mmr_delta > 0 ? '+' : ''}${h.mmr_delta || ''}</td></tr>`).join('')}</table>` : '<p class="mute">No matches yet.</p>'}</div>`;
  },

  game: () => {
    if (lastResult) {
      const r = lastResult, team = game.players.find(p => p.id === game.you).team;
      const title = r.winner === null ? 'DRAW' : r.winner === team ? 'VICTORY' : 'DEFEAT';
      const delta = r.deltas?.[game.you];
      return `<div class="panel center"><h2 style="font-size:52px;color:${r.winner === team ? '#22e8ff' : '#ff6b81'}">${title}</h2><p><b>${r.score[0]} – ${r.score[1]}</b>${delta !== undefined ? ` · ${delta >= 0 ? '+' : ''}${delta} MMR` : ''}${r.coins?.[game.you] ? ` · <span class="coins">+${r.coins[game.you]} 🪙</span>` : ''}</p>
      <table><tr><th>Player</th><th>Goals</th><th>Assists</th><th>Saves</th><th>Shots</th><th>Score</th></tr>${game.players.map(p => { const s = r.stats[p.id]; return `<tr class="${p.id === game.you ? 'me' : ''}"><td style="color:${p.team ? '#ff9a3d' : '#4aa8ff'}">${r.mvp === p.id ? '⭐ ' : ''}${esc(p.name)}${titleName(p.loadout?.title) ? ` <small class="mute">${esc(titleName(p.loadout.title))}</small>` : ''}</td><td>${s.goals}</td><td>${s.assists}</td><td>${s.saves}</td><td>${s.shots}</td><td>${s.score}</td></tr>`; }).join('')}</table>
      <div class="row">${game.online ? '' : btn('Rematch', 'restart', 'primary')}${btn(room ? 'Back to room' : 'Main menu', 'quit')}</div></div>`;
    }
    if (!game?.paused) return '';
    return `<div class="panel center narrow"><h2>${game.online ? 'Menu' : 'Paused'}</h2>${game.online ? '<p class="mute">Online matches keep running.</p>' : ''}
      <div class="row">${btn('Resume', 'resume', 'primary')}${game.online ? '' : btn('Restart match', 'restart')}${btn('Settings', 'go:settings')}${btn(game.playlist === 'ranked' ? 'Forfeit match' : 'Leave match', 'quit')}</div></div>`;
  },
};

function render() {
  if (game && !['game', 'settings'].includes(screen)) screen = 'game';
  const ui = $('#ui'), active = document.activeElement, keep = {};
  for (const i of ui.querySelectorAll('input[id]')) keep[i.id] = i.value;
  const scroll = ui.querySelector('.panel')?.scrollTop;
  const queuebar = queue && !game ? `<div class="queuebar"><div class="spinner"></div><span id="qtime"></span>${party.leader && party.leader !== me?.id ? '' : btn('Cancel', 'cancel', 'small')}</div>` : '';
  ui.innerHTML = (screens[screen] || screens.main)() + queuebar;
  for (const [id, v] of Object.entries(keep)) { const i = ui.querySelector('#' + id); if (i) i.value = v; }
  if (active?.id) ui.querySelector('#' + active.id)?.focus();
  if (scroll && ui.querySelector('.panel')) ui.querySelector('.panel').scrollTop = scroll;
}

const val = id => $('#' + id)?.value;
const actions = {
  fullscreen: toggleFullscreen,
  tunnel: async on => { try { const r = await fetch('/api/tunnel?on=' + on, { method: 'POST' }); const j = await r.json(); if (hostInfo && j.tunnel) hostInfo.tunnel = j.tunnel; } catch {} render(); refreshHost(); },
  copylink: () => { const i = $('#mylink'); i?.select(); (navigator.clipboard?.writeText(i.value) || Promise.reject()).then(() => toast('Link copied'), () => document.execCommand('copy')); },
  srvJoin: () => { const a = val('srv'); if (!a || !Net.valid(a)) { const e = $('#srverr'); if (e) e.textContent = 'Paste the link your friend sent you'; return; } resetSession(); net.setServer(a); toast('Connecting…'); go('main'); },
  srvDefault: () => { resetSession(); net.useDefault(); go('settings'); },
  srvLocal: () => { resetSession(); net.setServer(''); go('online'); },
  go: s => go(s),
  exit: () => { window.close(); toast('Close this tab to exit the game.'); },
  auth: kind => net.send({ t: kind, username: val('user'), password: val('pass'), region: val('region') }),
  logout: () => net.send({ t: 'logout' }),
  otareset: async () => { const { resetOta } = await import('/ota.js'); await resetOta(); toast('App files reset — restarting…'); setTimeout(() => location.reload(), 800); },
  adm: (k, v) => {
    const user = val('a-user');
    if (k === 'unlock') { net.send({ t: 'admin.unlock', password: val('apass') }); const p = $('#apass'); if (p) p.value = ''; return; }
    if (k === 'announce') { net.send({ t: 'admin.announce', text: val('a-text') }); $('#a-text').value = ''; return; }
    const msg = { coins: { t: 'admin.coins', user, amount: val('a-amount'), mode: v }, bonus: { t: 'admin.resetBonus', user },
      give: { t: 'admin.give', user, item: val('a-item') }, take: { t: 'admin.take', user, item: val('a-item') }, mmr: { t: 'admin.mmr', user, mmr: val('a-mmr') },
      kick: { t: 'admin.kick', user }, ban: { t: 'admin.ban', user }, unban: { t: 'admin.ban', user, ban: false } }[k];
    if (['kick', 'ban', 'take'].includes(k) && !confirm(`${k} ${user}?`)) return;
    if (msg) net.send(msg);
  },
  size: n => go('play', { size: +n }),
  queue: (playlist, size, rules) => { net.send({ t: 'queue.join', playlist, size: +size, rules }); },
  cancel: () => net.send({ t: 'queue.cancel' }),
  create: (mode, size) => net.send({ t: 'room.create', settings: { mode, size: +size } }),
  join: () => net.send({ t: 'room.join', code: val('code') }),
  joinf: code => net.send({ t: 'room.join', code }),
  leaveRoom: () => { net.send({ t: 'room.leave' }); room = null; go('main'); },
  copy: () => navigator.clipboard?.writeText(room.code).then(() => toast('Code copied'), () => toast('Select the code to copy it')),
  ready: v => net.send({ t: 'room.ready', ready: v === '1' }),
  team: t => net.send({ t: 'room.team', team: +t }),
  kick: id => net.send({ t: 'room.kick', user: +id }),
  start: () => net.send({ t: 'room.start' }),
  rinvite: id => net.send({ t: 'room.invite', user: +id }),
  social: () => { net.send({ t: 'friends.list' }); go('social'); },
  fadd: () => net.send({ t: 'friends.add', username: val('fname') }),
  fans: (id, a) => net.send({ t: 'friends.answer', user: +id, accept: a === '1' }),
  frm: id => net.send({ t: 'friends.remove', user: +id }),
  pinv: id => net.send({ t: 'party.invite', user: +id }),
  pleave: () => net.send({ t: 'party.leave' }),
  pkick: id => net.send({ t: 'party.kick', user: +id }),
  lb: scope => { board = null; net.send({ t: 'leaderboard', scope }); go('leaderboard'); },
  profile: id => { profile = null; net.send({ t: 'profile', user: id ? +id : undefined }); go('profile'); },
  bots: (size, level) => startOffline({ size: +size, level }),
  customMatch: () => startOffline({ size: +val('c1'), oppSize: +val('c2'), level: val('c3'), stadium: val('c4'), duration: +val('c5'), rules: val('c6') }),
  free: () => startOffline({ training: true, stadium: val('tst'), rules: val('trules') }),
  shoot: () => startOffline({ training: true, shooting: true, stadium: val('tst') }),
  set: (k, v) => { audio.equip(); preview = null; loadout = cleanLoadout({ ...loadout, [k]: v }, me?.owned); store.set('loadout', loadout); if (me) net.send({ t: 'profile.set', loadout }); render(); },
  buy: (kind, value) => net.send({ t: 'shop.buy', item: `${kind}:${value}` }),
  preview: (kind, value) => { preview = { ...loadout, [kind]: value }; render(); if (kind === 'goal') view.garageGoal(value, true); else view.garageFxStyle = null; },
  avatar: a => net.send({ t: 'profile.set', avatar: a }),
  bind: a => { go('settings', { capture: a }); input.capturing = code => { if (code !== 'Escape' || a === 'pause') settings.binds[a] = [code]; saveSettings(); go('settings'); }; },
  defaults: () => { settings.binds = { ...DEFAULT_BINDS }; saveSettings(); render(); },
  resume: () => { game.paused = false; render(); },
  restart: () => { const s = game.setup; beginGame(s); },
  quit: () => leaveMatch(),
};

$('#ui').addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const [name, ...args] = b.dataset.act.split(':');
  b.blur(); // so Space does not re-press the button while driving
  audio.start(); audio.ui(); actions[name]?.(...args);
});
$('#ui').addEventListener('change', e => {
  const s = e.target.dataset.set, r = e.target.dataset.room;
  if (s) { settings[s] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value; saveSettings(); }
  if (r) net.send({ t: 'room.settings', settings: { [r]: ['size', 'duration'].includes(r) ? +e.target.value : e.target.value } });
});
$('#ui').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'pass') actions.auth('login');
  if (e.target.id === 'code') actions.join();
  if (e.target.id === 'fname') actions.fadd();
});

// drag to rotate the car in the garage
$('#game').addEventListener('pointermove', e => { if (e.buttons && !game) dragX += e.movementX * .01; });

let last = performance.now(), frames = 0, fpsFrom = performance.now();
function loop(now) {
  frames++;
  if (now - fpsFrom >= 500) { if (settings.showFps) $('#fps').textContent = `${Math.round(frames * 1000 / (now - fpsFrom))} FPS`; frames = 0; fpsFrom = now; }
  const dt = Math.min(.25, (now - last) / 1000); view.adapt(now - last); last = now;
  input.poll();
  if (game) { game.frame(dt); hud(); }
  else {
    view.showGarage(preview || loadout);
    if (!(screen === 'shop' && preview)) view.garageFxStyle = null;
    const st = $('#shoptime');
    if (st) { const left = (rotation().endsAt - Date.now()) / 1000; st.textContent = `${(left / 3600) | 0}h ${((left % 3600) / 60) | 0}m`; }
    view.updateGarage(dt, { drag: dragX, focus: screen === 'garage' || screen === 'custom', boost: screen === 'shop' && !!preview && preview.boost !== loadout.boost }); dragX = 0;
    const q = $('#qtime');
    if (q && queue) q.textContent = `Searching ${queue.playlist}${queue.rules && queue.rules !== 'soccer' ? ' ' + queue.rules : ''} ${queue.size}v${queue.size}… ${((Date.now() - queue.since) / 1000) | 0}s`;
  }
  view.render();
  requestAnimationFrame(loop);
}
watchText();
$('#fps').hidden = !settings.showFps;
render();
setLanguage(settings.lang);
requestAnimationFrame(loop);
window.turbo = { get game() { return game; }, get room() { return room; }, get me() { return me; }, get friends() { return friends; }, net, get view() { return view; }, get actions() { return actions; }, input, radio }; // used by automated tests
