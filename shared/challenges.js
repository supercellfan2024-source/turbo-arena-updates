// Daily challenges: three a day, chosen from the day number so server and clients agree.
// Progress is counted only by the server from finished, real matches.
export const POOL = [
  { id: 'g3', text: 'Score 3 goals', stat: 'goals', target: 3, reward: 150 },
  { id: 'g6', text: 'Score 6 goals', stat: 'goals', target: 6, reward: 300 },
  { id: 's3', text: 'Make 3 saves', stat: 'saves', target: 3, reward: 150 },
  { id: 's6', text: 'Make 6 saves', stat: 'saves', target: 6, reward: 300 },
  { id: 'a2', text: 'Make 2 assists', stat: 'assists', target: 2, reward: 150 },
  { id: 'w1', text: 'Win a match', stat: 'wins', target: 1, reward: 150 },
  { id: 'w3', text: 'Win 3 matches', stat: 'wins', target: 3, reward: 350 },
  { id: 'p3', text: 'Play 3 matches', stat: 'matches', target: 3, reward: 120 },
  { id: 'p5', text: 'Play 5 matches', stat: 'matches', target: 5, reward: 220 },
  { id: 'm1', text: 'Be the MVP of a match', stat: 'mvps', target: 1, reward: 250 },
];
export const BY_ID = Object.fromEntries(POOL.map(c => [c.id, c]));
export function dailyChallenges(day) {
  let x = (day * 2654435761) >>> 0; const rnd = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pool = [...POOL], out = [], used = new Set();
  while (out.length < 3 && pool.length) { const c = pool.splice(Math.floor(rnd() * pool.length), 1)[0]; if (!used.has(c.stat)) { used.add(c.stat); out.push(c); } }
  return out;
}
