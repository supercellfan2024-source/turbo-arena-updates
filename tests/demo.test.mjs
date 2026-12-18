// Demolitions: supersonic hits on opponents only, then respawn.
import assert from 'node:assert';
import { Match, applySnapshot } from '../shared/match.js';

const run = (speed, victimTeam) => {
  const players = [{ id: 'a', team: 0 }, { id: 'b', team: victimTeam }];
  const m = new Match(players, { training: true });
  const [a, b] = [m.car('a'), m.car('b')];
  m.world.ball.p = { x: 30, y: 2.1, z: 30 };
  Object.assign(a.p, { x: 0, y: .55, z: -20 }); Object.assign(b.p, { x: 0, y: .55, z: 0 });
  a.q = { x: 0, y: 0, z: 0, w: 1 }; a.v = { x: 0, y: 0, z: speed };
  const events = [];
  for (let k = 0; k < 90; k++) { m.step({ a: { t: 1, b: speed > 30 }, b: {} }); events.push(...m.drainEvents()); }
  return { m, events, players };
};
let r = run(44, 1);
assert(r.events.some(e => e.type === 'demo' && e.by === 'a' && e.id === 'b'), 'no demolition');
assert(r.m.car('b').demo > 0 && r.m.stats.a.score >= 25);
const copy = new Match(r.players, { training: true });
applySnapshot(copy.world, r.m.snapshot());
assert(copy.car('b').demo > 0, 'demolition not in the network state');
for (let k = 0; k < 200; k++) r.m.step({});
assert(r.m.car('b').demo <= 0 && r.m.car('b').p.z > 50, 'did not respawn on its own side');
assert(!run(20, 1).events.some(e => e.type === 'demo'), 'slow hit demolished');
assert(!run(44, 0).events.some(e => e.type === 'demo'), 'team mate demolished');
console.log('✔ demolitions: supersonic opponents only, synced to clients, respawn after 3 s');
