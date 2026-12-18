// Authoritative match sessions. Clients only ever send inputs; the server simulates everything.
import { Match } from '../shared/match.js';
import { cleanInput, NO_INPUT } from '../shared/physics.js';
import { TICK_RATE, SNAPSHOT_EVERY } from '../shared/constants.js';

export function createMatchServer({ stats, send, onEnded, graceMs = 45000, countEmptyMs = 30000 }) {
  const sessions = new Set();
  const byUser = new Map();
  let nextId = 1;

  function create({ playlist, size, stadium, duration, mode, rules = 'soccer', roster, room = null }) {
    const players = roster.map(r => ({ id: String(r.userId), name: r.name, team: r.team, loadout: r.loadout }));
    const s = {
      id: nextId++, playlist, size, stadium, room, mode, players,
      match: new Match(players, { duration, training: mode === 'training', rules }),
      slots: new Map(roster.map(r => [r.userId, { userId: r.userId, team: r.team, queue: [], last: { ...NO_INPUT }, seq: 0, ack: 0, connected: true, goneAt: 0, starved: 0, abandoned: false, left: false }])),
      started: Date.now(), endedAt: 0,
    };
    sessions.add(s);
    for (const r of roster) { byUser.set(r.userId, s); sendStart(s, r.userId, false); }
    return s;
  }

  const sendStart = (s, userId, resumed) => send(userId, {
    t: 'match.start', you: String(userId), players: s.players, stadium: s.stadium, playlist: s.playlist, size: s.size,
    mode: s.mode, rules: s.match.rules, duration: s.match.opts.duration, code: s.room, resumed, seq: s.slots.get(userId).seq,
    snapshot: s.match.snapshot(),
  });
  const broadcast = (s, msg) => { for (const sl of s.slots.values()) if (sl.connected && !sl.left) send(sl.userId, msg); };

  function input(userId, msg) {
    const sl = byUser.get(userId)?.slots.get(userId);
    if (!sl || !Number.isInteger(msg.seq) || msg.seq <= sl.seq) return; // replayed or duplicate
    sl.seq = msg.seq;
    sl.queue.push({ seq: msg.seq, i: cleanInput(msg.i) });
    if (sl.queue.length > 30) sl.queue.shift();
  }

  function disconnect(userId) {
    const sl = byUser.get(userId)?.slots.get(userId);
    if (!sl) return;
    sl.connected = false; sl.goneAt = Date.now(); sl.queue = []; sl.last = { ...NO_INPUT };
    broadcast(byUser.get(userId), { t: 'match.presence', id: String(userId), connected: false });
  }

  function reconnect(userId) {
    const s = byUser.get(userId);
    if (!s) return false;
    const sl = s.slots.get(userId);
    sl.connected = true; sl.goneAt = 0; sl.queue = [];
    sendStart(s, userId, true);
    broadcast(s, { t: 'match.presence', id: String(userId), connected: true });
    return true;
  }

  function leave(userId) {
    const s = byUser.get(userId);
    if (!s) return;
    const sl = s.slots.get(userId);
    sl.left = true; sl.connected = false; sl.goneAt = 0; sl.abandoned = true; sl.last = { ...NO_INPUT };
    byUser.delete(userId);
    broadcast(s, { t: 'match.presence', id: String(userId), connected: false, left: true });
    checkAbsent(s);
  }

  // Only an index into the fixed phrase list travels, so there is no free text to abuse.
  function chat(userId, n) {
    const s = byUser.get(userId), sl = s?.slots.get(userId);
    if (!sl || !Number.isInteger(n) || n < 0 || n > 3 || Date.now() - (sl.chatAt || 0) < 1200) return;
    sl.chatAt = Date.now();
    for (const o of s.slots.values()) if (o.connected && !o.left && (n !== 2 || o.team === sl.team)) send(o.userId, { t: 'match.chat', id: String(userId), n });
  }

  // Typed messages: plain text, short, no control or direction-override characters, one per second.
  function say(userId, text) {
    const s = byUser.get(userId), sl = s?.slots.get(userId);
    if (!sl || typeof text !== 'string' || Date.now() - (sl.chatAt || 0) < 1000) return;
    const clean = text.slice(0, 200).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').trim().slice(0, 80);
    if (!clean) return;
    sl.chatAt = Date.now();
    for (const o of s.slots.values()) if (o.connected && !o.left) send(o.userId, { t: 'match.chat', id: String(userId), text: clean });
  }

  // Forfeit when a whole team is gone; discard the match when nobody is left.
  function checkAbsent(s) {
    if (s.match.phase === 'end') return;
    const now = Date.now();
    const gone = sl => sl.left || (!sl.connected && now - sl.goneAt > graceMs);
    for (const sl of s.slots.values()) if (gone(sl)) sl.abandoned = true;
    const all = [...s.slots.values()];
    if (all.every(sl => !sl.connected && (sl.left || now - sl.goneAt > countEmptyMs))) return destroy(s);
    if (s.mode === 'training') return;
    for (const team of [0, 1]) {
      const members = all.filter(sl => sl.team === team);
      if (members.length && members.every(gone) && all.some(sl => sl.team !== team)) s.match.finish(1 - team);
    }
  }

  function destroy(s) {
    sessions.delete(s);
    for (const id of s.slots.keys()) if (byUser.get(id) === s) byUser.delete(id);
    onEnded?.(s);
  }

  function end(s) {
    const players = [...s.slots.values()].map(sl => ({ userId: sl.userId, team: sl.team, abandoned: sl.abandoned || !sl.connected }));
    const seconds = (Date.now() - s.started) / 1000;
    const { deltas, coins } = stats.record({ playlist: s.playlist, size: s.size, stadium: s.stadium, seconds, players, result: s.match.result });
    broadcast(s, { t: 'match.result', ...s.match.result, deltas, coins, playlist: s.playlist, code: s.room });
    destroy(s);
  }

  function tick(s) {
    const inputs = {};
    for (const sl of s.slots.values()) {
      if (sl.queue.length > 15) sl.queue.splice(0, sl.queue.length - 4); // never build up latency
      const next = sl.queue.shift();
      if (next) { sl.last = next.i; sl.ack = next.seq; sl.starved = 0; }
      else if (++sl.starved > 15) sl.last = { ...NO_INPUT };
      inputs[String(sl.userId)] = sl.last;
    }
    s.match.step(inputs);
    const events = s.match.drainEvents();
    if (events.length) broadcast(s, { t: 'match.events', events, stats: s.match.stats });
    if (s.match.tick % SNAPSHOT_EVERY === 0) {
      const snap = s.match.snapshot();
      for (const sl of s.slots.values()) if (sl.connected) send(sl.userId, { t: 's', s: snap, ack: sl.ack, in: inputs }, true);
    }
    if (s.match.phase === 'end') end(s);
  }

  // fixed-rate loop with catch-up
  let last = performance.now(), acc = 0;
  const step = 1000 / TICK_RATE;
  const timer = setInterval(() => {
    const now = performance.now();
    acc = Math.min(acc + now - last, 250); last = now;
    while (acc >= step) {
      for (const s of [...sessions]) {
        try { tick(s); } catch (e) { console.error('match', s.id, e); destroy(s); }
      }
      acc -= step;
    }
    for (const s of [...sessions]) checkAbsent(s);
  }, 8);

  return {
    create, input, disconnect, reconnect, leave, chat, say,
    resetBall(userId) { const s = byUser.get(userId); if (s?.mode === 'training') s.match.resetBall(); },
    of: userId => byUser.get(userId),
    count: () => sessions.size,
    stop: () => clearInterval(timer),
  };
}
