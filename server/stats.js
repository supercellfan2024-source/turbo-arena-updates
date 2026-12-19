// Profiles, match history, MMR, seasons and leaderboards. Only the server writes these.
import { rankName, cleanLoadout } from '../shared/constants.js';
import { byId, rotation, DAY_MS } from '../shared/shop.js';
import { UserError } from './auth.js';
import { unlockedTitles } from '../shared/titles.js';
import { dailyChallenges } from '../shared/challenges.js';

export function createStats(db, { seasonDays = 90 } = {}) {
  const seasonMs = seasonDays * 86400000;
  const meta = (k, d) => db.get('SELECT v FROM meta WHERE k=?', k)?.v ?? (db.run('INSERT INTO meta VALUES(?,?)', k, String(d)), String(d));
  meta('season', 1); meta('seasonStart', Date.now());

  function rollSeason(now = Date.now()) {
    let season = Number(meta('season', 1));
    const start = Number(meta('seasonStart', now));
    if (now - start < seasonMs) return { season, endsAt: start + seasonMs };
    for (const u of db.all('SELECT id,mmr,placements,season_wins,season_losses FROM users WHERE season_wins+season_losses>0')) {
      if (u.placements === 0) db.run('INSERT OR REPLACE INTO rewards VALUES(?,?,?)', u.id, season, `Season ${season} ${rankName(u.mmr)}`);
    }
    db.run('UPDATE users SET mmr = CAST(1000 + (mmr-1000)*0.5 AS INTEGER), placements=5, season_wins=0, season_losses=0');
    season++;
    db.run('UPDATE meta SET v=? WHERE k=?', String(season), 'season');
    db.run('UPDATE meta SET v=? WHERE k=?', String(now), 'seasonStart');
    return { season, endsAt: now + seasonMs };
  }

  const admins = (process.env.TURBO_ADMINS || 'FluxIsTheGoat').toLowerCase().split(',').map(x => x.trim());
  // titles are unlocked from stats the server owns, so they appear in `owned` as title:<id>
  const titlesOf = id => {
    const u = db.get('SELECT * FROM users WHERE id=?', id); if (!u) return [];
    const rewards = db.get('SELECT COUNT(*) n FROM rewards WHERE user=?', id).n;
    return unlockedTitles({ wins: u.wins, losses: u.losses, goals: u.goals, assists: u.assists, saves: u.saves, mvps: u.mvps, playtime: u.playtime, mmr: u.mmr, placements: u.placements, rewards, staff: admins.includes(u.username.toLowerCase()) }).map(t => `title:${t}`);
  };
  const DAYMS = 86400000;
  const challengesOf = id => {
    const day = Math.floor(Date.now() / DAYMS);
    return dailyChallenges(day).map(c => { const r = db.get('SELECT progress,done FROM challenge_progress WHERE user=? AND day=? AND id=?', id, day, c.id); return { ...c, progress: r?.progress || 0, done: !!r?.done }; });
  };
  // called inside the match-end transaction; returns the coins earned from completed challenges
  const addChallengeProgress = (id, day, gained) => {
    let coins = 0;
    for (const c of dailyChallenges(day)) {
      const add = gained[c.stat] || 0; if (!add) continue;
      const r = db.get('SELECT progress,done FROM challenge_progress WHERE user=? AND day=? AND id=?', id, day, c.id);
      if (r?.done) continue;
      const progress = Math.min(c.target, (r?.progress || 0) + add), done = progress >= c.target ? 1 : 0;
      db.run('INSERT INTO challenge_progress(user,day,id,progress,done) VALUES(?,?,?,?,?) ON CONFLICT(user,day,id) DO UPDATE SET progress=?, done=?', id, day, c.id, progress, done, progress, done);
      if (done) coins += c.reward;
    }
    if (coins) db.run('UPDATE users SET coins=coins+? WHERE id=?', coins, id);
    return coins;
  };
  const owned = id => [...db.all('SELECT item FROM inventory WHERE user=?', id).map(r => r.item), ...titlesOf(id)];
  const loadoutOf = u => cleanLoadout(JSON.parse(u.loadout || '{}'), owned(u.id));
  const publicUser = u => u && ({
    id: u.id, username: u.username, avatar: u.avatar, region: u.region, loadout: loadoutOf(u),
    coins: u.coins, mmr: u.mmr, placements: u.placements, rank: rankName(u.mmr, u.placements),
    wins: u.wins, losses: u.losses, seasonWins: u.season_wins, seasonLosses: u.season_losses,
    goals: u.goals, assists: u.assists, saves: u.saves, mvps: u.mvps, playtime: u.playtime,
  });
  const user = id => db.get('SELECT * FROM users WHERE id=?', id);

  return {
    rollSeason, publicUser, user, owned,
    setLoadout(id, loadout) { db.run('UPDATE users SET loadout=? WHERE id=?', JSON.stringify(cleanLoadout(loadout, owned(id))), id); },
    // the server is the only thing that moves coins
    buy(id, itemId, now = Date.now()) {
      const it = Object.hasOwn(byId, itemId) ? byId[itemId] : null;
      if (!it) throw new UserError('Unknown item');
      if (it.kind !== 'car' && !rotation(now).items.includes(it.id)) throw new UserError('That item is not in today\'s shop');
      if (owned(id).includes(it.id)) throw new UserError('You already own that');
      const r = db.run('UPDATE users SET coins=coins-? WHERE id=? AND coins>=?', it.price, id, it.price);
      if (!r.changes) throw new UserError('Not enough coins');
      db.run('INSERT INTO inventory VALUES(?,?,?)', id, it.id, now);
      return it;
    },
    dailyBonus(id, now = Date.now()) {
      const day = Math.floor(now / DAY_MS);
      return db.run('UPDATE users SET coins=coins+200, bonus_day=? WHERE id=? AND bonus_day<?', day, id, day).changes ? 200 : 0;
    },
    profile(id) {
      const u = user(id);
      if (!u) return null;
      const history = db.all(`SELECT m.ts,m.playlist,m.size,m.stadium,m.score0,m.score1,p.team,p.goals,p.assists,p.saves,p.score,p.mvp,p.won,p.mmr_delta
        FROM match_players p JOIN matches m ON m.id=p.match WHERE p.user=? ORDER BY m.id DESC LIMIT 20`, id);
      const rewards = db.all('SELECT season,title FROM rewards WHERE user=? ORDER BY season DESC', id);
      const position = u.placements ? null : db.get('SELECT COUNT(*)+1 n FROM users WHERE placements=0 AND mmr>?', u.mmr).n;
      return { ...publicUser(u), owned: owned(id), challenges: challengesOf(id), history, rewards, position, season: rollSeason() };
    },
    leaderboard(scope, meId) {
      const me = user(meId);
      let rows;
      if (scope === 'friends') rows = db.all(`SELECT * FROM users WHERE id=? OR id IN (SELECT b FROM friends WHERE a=? AND status='friend') ORDER BY mmr DESC LIMIT 100`, meId, meId);
      else if (scope === 'region') rows = db.all('SELECT * FROM users WHERE placements=0 AND region=? ORDER BY mmr DESC, wins DESC LIMIT 100', me.region);
      else rows = db.all('SELECT * FROM users WHERE placements=0 ORDER BY mmr DESC, wins DESC LIMIT 100');
      return rows.map(u => ({ ...publicUser(u), coins: undefined }));
    },
    // players: [{userId, team, abandoned}], result from the authoritative Match
    record({ playlist, size, stadium, seconds, players, result }) {
      rollSeason();
      const { winner, mvp, score, stats } = result;
      const counted = playlist === 'casual' || playlist === 'ranked'; // private games never change career stats
      const deltas = {};
      if (playlist === 'ranked' && winner !== null) {
        const avg = t => { const l = players.filter(p => p.team === t).map(p => user(p.userId).mmr); return l.reduce((a, b) => a + b, 0) / l.length; };
        const mmr = [avg(0), avg(1)];
        for (const p of players) {
          const u = user(p.userId);
          const won = p.team === winner && !p.abandoned;
          const expected = 1 / (1 + 10 ** ((mmr[1 - p.team] - mmr[p.team]) / 400));
          const k = u.placements > 0 ? 64 : 32;
          const d = Math.round(k * ((won ? 1 : 0) - expected));
          deltas[p.userId] = Math.max(d, -u.mmr);
        }
      }
      // coins: only for matches that lasted a minute with both teams; private games are capped per day
      const coins = {};
      const day = Math.floor(Date.now() / DAY_MS);
      const real = seconds >= 60 && players.some(p => p.team === 0) && players.some(p => p.team === 1);
      db.raw.exec('BEGIN');
      try {
        const id = Number(db.run('INSERT INTO matches(ts,playlist,size,stadium,score0,score1,winner) VALUES(?,?,?,?,?,?,?)',
          Date.now(), playlist, size, stadium, score[0], score[1], winner).lastInsertRowid);
        for (const p of players) {
          const s = stats[String(p.userId)];
          const won = winner !== null && p.team === winner && !p.abandoned ? 1 : 0;
          const isMvp = mvp === String(p.userId) && !p.abandoned ? 1 : 0;
          const d = deltas[p.userId] || 0;
          db.run('INSERT INTO match_players VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, p.userId, p.team, s.goals, s.assists, s.saves, s.shots, s.score, isMvp, won, d);
          db.run('UPDATE users SET playtime=playtime+? WHERE id=?', Math.round(seconds), p.userId);
          if (real && !p.abandoned) {
            let c = counted ? 100 + won * 100 + s.goals * 25 + s.saves * 15 + isMvp * 50 : 40 + won * 20;
            if (!counted) {
              const u = user(p.userId), used = u.private_day === day ? u.private_coins : 0;
              c = Math.min(c, 400 - used);
              db.run('UPDATE users SET private_day=?, private_coins=? WHERE id=?', day, used + c, p.userId);
            }
            db.run('UPDATE users SET coins=coins+? WHERE id=?', c, p.userId);
            coins[p.userId] = c;
          }
          if (!counted) continue;
          const lost = winner !== null && !won ? 1 : 0;
          if (real && !p.abandoned) { const bonus = addChallengeProgress(p.userId, day, { goals: s.goals, saves: s.saves, assists: s.assists, wins: won, matches: 1, mvps: isMvp }); if (bonus) coins[p.userId] = (coins[p.userId] || 0) + bonus; }
          db.run('UPDATE users SET wins=wins+?, losses=losses+?, goals=goals+?, assists=assists+?, saves=saves+?, mvps=mvps+? WHERE id=?',
            won, lost, s.goals, s.assists, s.saves, isMvp, p.userId);
          if (playlist === 'ranked' && winner !== null) db.run(
            'UPDATE users SET mmr=mmr+?, season_wins=season_wins+?, season_losses=season_losses+?, placements=MAX(placements-1,0) WHERE id=?',
            d, won, lost, p.userId);
        }
        db.raw.exec('COMMIT');
      } catch (e) { db.raw.exec('ROLLBACK'); throw e; }
      return { deltas, coins };
    },
  };
}
