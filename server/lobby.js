// Lobby service (private rooms), friends, parties and the matchmaking queue.
import { randomInt } from 'node:crypto';
import { STADIUMS, RULES } from '../shared/constants.js';
import { UserError } from './auth.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function createLobby({ db, stats, matches, send, online, mmWindow = 150 }) {
  const rooms = new Map();    // code -> room
  const roomOf = new Map();   // userId -> code
  const parties = new Map();  // userId -> party {leader, members:Set}
  const queue = [];           // {ids, playlist, size, mmr, region, since}

  const u = id => stats.user(id);
  const nameOf = id => u(id).username;
  const busy = id => matches.of(id) ? 'in a match' : queue.some(e => e.ids.includes(id)) ? 'in the queue' : null;

  /* ---------- friends ---------- */
  const friendIds = id => db.all("SELECT b FROM friends WHERE a=? AND status='friend'", id).map(r => r.b);
  const statusOf = id => !online(id) ? 'offline' : matches.of(id) ? 'in match' : roomOf.has(id) ? 'in lobby' : queue.some(e => e.ids.includes(id)) ? 'searching' : 'online';
  function friendList(id) {
    const friends = friendIds(id).map(f => {
      const x = u(f), room = rooms.get(roomOf.get(f));
      return { id: f, username: x.username, avatar: x.avatar, status: statusOf(f), room: room && online(f) ? room.code : null };
    });
    const requests = db.all("SELECT a FROM friends WHERE b=? AND status='pending'", id).map(r => ({ id: r.a, username: nameOf(r.a) }));
    send(id, { t: 'friends', friends, requests });
  }
  const notifyFriends = id => { for (const f of friendIds(id)) if (online(f)) friendList(f); };

  function friendAdd(me, username) {
    const other = db.get('SELECT id FROM users WHERE username=?', String(username));
    if (!other) throw new UserError('No player with that name');
    if (other.id === me) throw new UserError('That is you');
    const mine = db.get('SELECT status FROM friends WHERE a=? AND b=?', me, other.id);
    if (mine) throw new UserError(mine.status === 'friend' ? 'Already friends' : 'Request already sent');
    if (db.get("SELECT 1 FROM friends WHERE a=? AND b=? AND status='pending'", other.id, me)) return friendAnswer(me, other.id, true);
    db.run("INSERT INTO friends VALUES(?,?,'pending')", me, other.id);
    if (online(other.id)) { friendList(other.id); send(other.id, { t: 'notice', text: `${nameOf(me)} sent you a friend request` }); }
    send(me, { t: 'notice', text: 'Friend request sent' });
  }
  function friendAnswer(me, from, accept) {
    const req = db.get("SELECT 1 FROM friends WHERE a=? AND b=? AND status='pending'", from, me);
    if (!req) throw new UserError('That request no longer exists');
    if (accept) {
      db.run("UPDATE friends SET status='friend' WHERE a=? AND b=?", from, me);
      db.run("INSERT OR REPLACE INTO friends VALUES(?,?,'friend')", me, from);
    } else db.run('DELETE FROM friends WHERE a=? AND b=?', from, me);
    friendList(me); if (online(from)) friendList(from);
  }
  function friendRemove(me, other) {
    db.run('DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)', me, other, other, me);
    friendList(me); if (online(other)) friendList(other);
  }

  /* ---------- parties ---------- */
  const invites = new Map(); // `${to}:${from}` -> expiry
  function sendParty(p) {
    for (const id of p.members) send(id, { t: 'party', leader: p.leader, members: [...p.members].map(m => ({ id: m, username: nameOf(m), online: online(m) })) });
  }
  function partyInvite(me, to) {
    if (!friendIds(me).includes(to) || !online(to)) throw new UserError('You can only invite friends who are online');
    const p = parties.get(me);
    if (p && p.leader !== me) throw new UserError('Only the party leader can invite');
    if (p && p.members.size >= 3) throw new UserError('Party is full');
    invites.set(`${to}:${me}`, Date.now() + 60000);
    send(to, { t: 'invite', kind: 'party', from: me, username: nameOf(me) });
    send(me, { t: 'notice', text: `Party invite sent to ${nameOf(to)}` });
  }
  function partyAccept(me, from) {
    if (!(invites.get(`${me}:${from}`) > Date.now())) throw new UserError('Invite expired');
    invites.delete(`${me}:${from}`);
    if (busy(me) || busy(from)) throw new UserError('Cannot join while searching or in a match');
    partyLeave(me);
    let p = parties.get(from);
    if (!p) { p = { leader: from, members: new Set([from]) }; parties.set(from, p); }
    if (p.members.size >= 3) throw new UserError('Party is full');
    p.members.add(me); parties.set(me, p);
    sendParty(p);
  }
  function partyLeave(me) {
    const p = parties.get(me);
    if (!p) return;
    cancelQueue(me);
    p.members.delete(me); parties.delete(me);
    send(me, { t: 'party', leader: null, members: [] });
    if (p.members.size < 2) {
      for (const id of p.members) { parties.delete(id); send(id, { t: 'party', leader: null, members: [] }); }
      return;
    }
    if (p.leader === me) p.leader = p.members.values().next().value;
    sendParty(p);
  }
  function partyKick(me, other) {
    const p = parties.get(me);
    if (!p || p.leader !== me || !p.members.has(other) || other === me) throw new UserError('Only the leader can remove members');
    partyLeave(other);
  }

  /* ---------- private rooms ---------- */
  const cleanSettings = (s = {}, prev = { size: 1, stadium: 'neon', duration: 300, mode: 'match', rules: 'soccer' }) => ({
    size: [1, 2, 3].includes(s.size) ? s.size : prev.size,
    stadium: STADIUMS.includes(s.stadium) ? s.stadium : prev.stadium,
    duration: [60, 180, 300, 600].includes(s.duration) ? s.duration : prev.duration,
    mode: ['match', 'training'].includes(s.mode) ? s.mode : prev.mode,
    rules: RULES.includes(s.rules) ? s.rules : (prev.rules || 'soccer'),
  });
  function sendRoom(room) {
    const members = [...room.members].map(([id, m]) => ({ id, username: nameOf(id), avatar: u(id).avatar, team: m.team, ready: m.ready, connected: online(id), inMatch: !!matches.of(id) }));
    for (const id of room.members.keys()) send(id, { t: 'room', code: room.code, host: room.host, settings: room.settings, members });
  }
  const smallerTeam = room => { const n = [0, 0]; for (const m of room.members.values()) n[m.team]++; return n[1] < n[0] ? 1 : 0; };
  function createRoom(me, settings) {
    if (busy(me)) throw new UserError(`You are already ${busy(me)}`);
    leaveRoom(me);
    let code;
    do code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); while (rooms.has(code));
    const room = { code, host: me, settings: cleanSettings(settings), members: new Map(), touched: Date.now() };
    rooms.set(code, room);
    addMember(room, me);
    followLeader(me, room);
  }
  function addMember(room, id) {
    room.members.set(id, { team: smallerTeam(room), ready: false });
    roomOf.set(id, room.code);
    sendRoom(room); notifyFriends(id);
  }
  function followLeader(me, room) {
    const p = parties.get(me);
    if (p?.leader !== me) return;
    for (const id of p.members) if (id !== me && online(id) && !busy(id) && room.members.size < 6) { leaveRoom(id); addMember(room, id); }
  }
  function joinRoom(me, code) {
    const room = rooms.get(String(code).trim().toUpperCase());
    if (!room) throw new UserError('No room with that code');
    if (room.members.has(me)) return sendRoom(room);
    if (busy(me)) throw new UserError(`You are already ${busy(me)}`);
    if (room.members.size >= 6) throw new UserError('Room is full');
    leaveRoom(me);
    addMember(room, me);
    followLeader(me, room);
  }
  function leaveRoom(me) {
    const room = rooms.get(roomOf.get(me));
    if (!room) return;
    room.members.delete(me); roomOf.delete(me);
    send(me, { t: 'room', code: null });
    if (!room.members.size) rooms.delete(room.code);
    else { if (room.host === me) room.host = room.members.keys().next().value; sendRoom(room); }
    notifyFriends(me);
  }
  function myRoom(me, hostOnly) {
    const room = rooms.get(roomOf.get(me));
    if (!room) throw new UserError('You are not in a room');
    if (hostOnly && room.host !== me) throw new UserError('Only the host can do that');
    room.touched = Date.now();
    return room;
  }
  const roomActions = {
    ready(me, m) { const r = myRoom(me); r.members.get(me).ready = !!m.ready; sendRoom(r); },
    team(me, m) { const r = myRoom(me); const x = r.members.get(me); x.team = m.team === 1 ? 1 : 0; x.ready = false; sendRoom(r); },
    settings(me, m) { const r = myRoom(me, true); r.settings = cleanSettings(m.settings, r.settings); for (const x of r.members.values()) x.ready = false; sendRoom(r); },
    kick(me, m) {
      const r = myRoom(me, true);
      if (m.user === me || !r.members.has(m.user)) throw new UserError('Cannot kick that player');
      leaveRoom(m.user);
      send(m.user, { t: 'notice', text: 'The host removed you from the room' });
    },
    invite(me, m) {
      const r = myRoom(me);
      if (!friendIds(me).includes(m.user) || !online(m.user)) throw new UserError('You can only invite friends who are online');
      send(m.user, { t: 'invite', kind: 'room', from: me, username: nameOf(me), code: r.code });
      send(me, { t: 'notice', text: `Invite sent to ${nameOf(m.user)}` });
    },
    start(me) {
      const r = myRoom(me, true);
      const { size, stadium, duration, mode, rules } = r.settings;
      const list = [...r.members];
      if (list.some(([id]) => matches.of(id) || !online(id))) throw new UserError('Someone is still in a match or disconnected');
      if (list.some(([id, x]) => id !== me && !x.ready)) throw new UserError('Waiting for everyone to be ready');
      const count = t => list.filter(([, x]) => x.team === t).length;
      if (count(0) > size || count(1) > size) throw new UserError(`Each team can have at most ${size}`);
      if (mode === 'match' && (!count(0) || !count(1))) throw new UserError('Both teams need at least one player');
      for (const x of r.members.values()) x.ready = false;
      matches.create({ playlist: 'private', size, stadium, duration, mode, rules, room: r.code, roster: list.map(([id, x]) => rosterEntry(id, x.team)) });
      sendRoom(r);
      for (const [id] of list) notifyFriends(id);
    },
  };

  /* ---------- matchmaking ---------- */
  const rosterEntry = (id, team) => { const x = u(id); return { userId: id, team, name: x.username, loadout: stats.publicUser(x).loadout }; };
  function joinQueue(me, m) {
    const playlist = m.playlist === 'ranked' ? 'ranked' : 'casual';
    const size = [1, 2, 3].includes(m.size) ? m.size : 1;
    const rules = playlist === 'casual' && RULES.includes(m.rules) ? m.rules : 'soccer'; // ranked is soccer only
    const p = parties.get(me);
    if (p && p.leader !== me) throw new UserError('Only the party leader can start matchmaking');
    const ids = p ? [...p.members] : [me];
    if (ids.length > size) throw new UserError(`Your party is too big for ${size}v${size}`);
    for (const id of ids) {
      if (!online(id)) throw new UserError(`${nameOf(id)} is offline`);
      if (busy(id)) throw new UserError(`${nameOf(id)} is already ${busy(id)}`);
    }
    for (const id of ids) leaveRoom(id);
    const users = ids.map(u);
    queue.push({ ids, playlist, size, rules, region: users[0].region, mmr: users.reduce((a, x) => a + x.mmr, 0) / users.length, since: Date.now() });
    for (const id of ids) { send(id, { t: 'queue', state: 'searching', playlist, size, rules }); notifyFriends(id); }
    matchmake();
  }
  function cancelQueue(me) {
    const i = queue.findIndex(e => e.ids.includes(me));
    if (i < 0) return;
    const [e] = queue.splice(i, 1);
    for (const id of e.ids) { send(id, { t: 'queue', state: 'idle' }); notifyFriends(id); }
  }
  // Split entries into two full teams without breaking parties, with the closest average rating.
  function balance(entries, size) {
    let best = null;
    for (let mask = 0; mask < 1 << entries.length; mask++) {
      const a = entries.filter((_, i) => mask & (1 << i)), b = entries.filter((_, i) => !(mask & (1 << i)));
      const n = l => l.reduce((s, e) => s + e.ids.length, 0);
      if (n(a) !== size || n(b) !== size) continue;
      const diff = Math.abs(a.reduce((s, e) => s + e.mmr * e.ids.length, 0) - b.reduce((s, e) => s + e.mmr * e.ids.length, 0));
      if (!best || diff < best.diff) best = { a, b, diff };
    }
    return best;
  }
  function matchmake() {
    const now = Date.now();
    for (const anchor of [...queue]) {
      if (!queue.includes(anchor)) continue;
      const wait = e => (now - e.since) / 1000;
      const window = e => mmWindow + wait(e) * 15;
      const pool = queue.filter(e => e.playlist === anchor.playlist && e.size === anchor.size && e.rules === anchor.rules &&
        (e === anchor || (e.region === anchor.region || wait(anchor) > 20) &&
          (anchor.playlist === 'casual' || Math.abs(e.mmr - anchor.mmr) <= Math.max(window(anchor), window(e)))))
        .sort((a, b) => (a === anchor ? -1 : b === anchor ? 1 : Math.abs(a.mmr - anchor.mmr) - Math.abs(b.mmr - anchor.mmr))).slice(0, 10);
      // grow the candidate set until a valid split that includes the anchor exists
      let found = null;
      const pick = (start, chosen, count) => {
        if (found || count > anchor.size * 2) return;
        if (count === anchor.size * 2) { found = balance(chosen, anchor.size); return; }
        for (let i = start; i < pool.length; i++) pick(i + 1, [...chosen, pool[i]], count + pool[i].ids.length);
      };
      pick(1, [anchor], anchor.ids.length);
      if (!found) continue;
      const roster = [];
      [found.a, found.b].forEach((team, t) => team.forEach(e => {
        queue.splice(queue.indexOf(e), 1);
        for (const id of e.ids) { roster.push(rosterEntry(id, t)); send(id, { t: 'queue', state: 'found' }); }
      }));
      matches.create({ playlist: anchor.playlist, size: anchor.size, duration: 300, mode: 'match', rules: anchor.rules, roster, stadium: STADIUMS[randomInt(STADIUMS.length)] });
      for (const r of roster) notifyFriends(r.userId);
    }
  }

  return {
    friendList, friendAdd, friendAnswer, friendRemove, notifyFriends,
    partyInvite, partyAccept, partyLeave, partyKick,
    createRoom, joinRoom, leaveRoom, roomActions,
    joinQueue, cancelQueue, matchmake,
    onConnect(id) {
      const room = rooms.get(roomOf.get(id));
      if (room) sendRoom(room);
      const p = parties.get(id);
      if (p) sendParty(p);
      friendList(id); notifyFriends(id);
    },
    onDisconnect(id) {
      cancelQueue(id);
      const p = parties.get(id);
      if (p) sendParty(p);
      const room = rooms.get(roomOf.get(id));
      if (room) sendRoom(room);
      notifyFriends(id);
    },
    afterMatch(session) {
      const room = rooms.get(session.room);
      if (room) { room.touched = Date.now(); sendRoom(room); }
      for (const id of session.slots.keys()) notifyFriends(id);
    },
    // drop players who never came back, and empty rooms
    cleanup(offlineSince, graceMs) {
      const now = Date.now();
      for (const id of [...roomOf.keys()]) if (!online(id) && !matches.of(id) && now - (offlineSince.get(id) ?? now) > graceMs) leaveRoom(id);
      for (const id of [...parties.keys()]) if (!online(id) && now - (offlineSince.get(id) ?? now) > graceMs) partyLeave(id);
      for (const [k, exp] of invites) if (exp < now) invites.delete(k);
    },
    counts: () => ({ rooms: rooms.size, queued: queue.reduce((s, e) => s + e.ids.length, 0) }),
  };
}
