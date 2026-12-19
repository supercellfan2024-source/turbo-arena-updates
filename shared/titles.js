// Titles are earned, never bought. The server decides what is unlocked from its own stats;
// clients only display them. `u` has: wins, losses, goals, assists, saves, mvps, playtime (s), mmr, placements, rewards (count), username.
export const TITLES = [
  { id: 'rookie', name: 'Rookie', desc: 'Play your first match', ok: u => u.wins + u.losses >= 1 },
  { id: 'winner', name: 'Winner', desc: 'Win 1 match', ok: u => u.wins >= 1 },
  { id: 'striker', name: 'Striker', desc: 'Score 25 goals', ok: u => u.goals >= 25 },
  { id: 'goalmachine', name: 'Goal Machine', desc: 'Score 150 goals', ok: u => u.goals >= 150 },
  { id: 'sniper', name: 'Sniper', desc: 'Score 500 goals', ok: u => u.goals >= 500 },
  { id: 'playmaker', name: 'Playmaker', desc: 'Make 50 assists', ok: u => u.assists >= 50 },
  { id: 'wall', name: 'The Wall', desc: 'Make 50 saves', ok: u => u.saves >= 50 },
  { id: 'guardian', name: 'Guardian', desc: 'Make 250 saves', ok: u => u.saves >= 250 },
  { id: 'mvp', name: 'MVP', desc: 'Be MVP 10 times', ok: u => u.mvps >= 10 },
  { id: 'veteran', name: 'Veteran', desc: 'Win 50 matches', ok: u => u.wins >= 50 },
  { id: 'legend', name: 'Living Legend', desc: 'Win 250 matches', ok: u => u.wins >= 250 },
  { id: 'grinder', name: 'Grinder', desc: 'Play 10 hours', ok: u => u.playtime >= 36000 },
  { id: 'gold', name: 'Gold Class', desc: 'Reach Gold rank (850 MMR)', ok: u => !u.placements && u.mmr >= 850 },
  { id: 'diamond', name: 'Diamond Mind', desc: 'Reach Diamond rank (1150 MMR)', ok: u => !u.placements && u.mmr >= 1150 },
  { id: 'champion', name: 'Champion', desc: 'Reach Champion rank (1300 MMR)', ok: u => !u.placements && u.mmr >= 1300 },
  { id: 'supersonic', name: 'Supersonic', desc: 'Reach Supersonic Legend (1600 MMR)', ok: u => !u.placements && u.mmr >= 1600 },
  { id: 'season', name: 'Season Veteran', desc: 'Earn a season reward', ok: u => u.rewards >= 1 },
  { id: 'admin', name: 'Dev', desc: 'Game staff', ok: u => !!u.staff },
];
export const TITLE_BY_ID = Object.fromEntries(TITLES.map(t => [t.id, t]));
export const unlockedTitles = u => TITLES.filter(t => t.ok(u)).map(t => t.id);
