// New game modes: hoops (ring + backboard) and volley (net across the middle). Plain simulation, no network.
import assert from 'node:assert/strict';
import { Match } from '../shared/match.js';
import { stepWorld, stepBall } from '../shared/physics.js';
import { HOOP, NET, BALL } from '../shared/constants.js';
import { V } from '../shared/math.js';
const ok = m => console.log('  ✔', m);
const players = [{ id: 'a', team: 0, name: 'A' }, { id: 'b', team: 1, name: 'B' }];
const play = (m, secs) => { for (let i = 0; i < secs * 60; i++) m.step({}); };

// --- hoops: a ball dropped through the ring scores for the team attacking that end
{
  const m = new Match(players, { rules: 'hoops', training: false });
  play(m, 3.5); assert.equal(m.phase, 'play');
  m.world.ball = { p: V(0, HOOP.y + 8, HOOP.z), v: V(), w: V() };
  play(m, 2);
  assert.deepEqual(m.score, [1, 0]); ok('ball through the +z ring scores for team 0');
  const m2 = new Match(players, { rules: 'hoops' }); play(m2, 3.5);
  m2.world.ball = { p: V(0, HOOP.y + 8, -HOOP.z), v: V(), w: V() }; play(m2, 2);
  assert.deepEqual(m2.score, [0, 1]); ok('ball through the -z ring scores for team 1');
  // rim: ball falling on the rim must not count, and must bounce off it
  const m3 = new Match(players, { rules: 'hoops' }); play(m3, 3.5);
  m3.world.ball = { p: V(HOOP.r, HOOP.y + 6, HOOP.z), v: V(), w: V() }; play(m3, 2.5);
  assert.deepEqual(m3.score, [0, 0]); ok('ball hitting the rim does not score');
  // sealed ends: ball shot at the end wall never leaves
  const m4 = new Match(players, { rules: 'hoops' }); play(m4, 3.5);
  m4.world.ball = { p: V(0, 3, 60), v: V(0, 2, 60), w: V() }; play(m4, 2);
  assert.ok(Math.abs(m4.world.ball.p.z) < 83, 'ball stays inside'); assert.deepEqual(m4.score, [0, 0]); ok('end walls are sealed in hoops (no soccer goal)');
}
// --- volley: net blocks the ball, floor contact scores for the other side, serve alternates to the scorer
{
  const m = new Match(players, { rules: 'volley' }); play(m, 3.5);
  m.world.ball = { p: V(0, 4, -10), v: V(0, 0, 25), w: V() }; // low shot into the net
  for (let i = 0; i < 90; i++) { m.step({}); if (m.phase !== 'play') break; assert.ok(m.world.ball.p.z < NET.t); }
  ok('ball hit into the net does not pass through');
  const m2 = new Match(players, { rules: 'volley' }); play(m2, 3.5);
  m2.world.ball = { p: V(5, NET.h + 16, -20), v: V(0, 0, 26), w: V() }; // lob over the net onto team 1's side
  play(m2, 3);
  play(m2, 6);
  assert.deepEqual(m2.score, [1, 0]); ok('ball over the net landing on the far side scores');
  assert.equal(m2.server, 0); // scorer serves next
  const c0 = m2.world.cars.find(c => c.team === 0), c1 = m2.world.cars.find(c => c.team === 1);
  for (let i = 0; i < 240; i++) m2.step({ a: { t: 1, s: 0 }, b: { t: 1, s: 0 } });
  assert.ok(c0.p.z < 0 && c1.p.z > 0, `cars stay on their side (${c0.p.z.toFixed(1)}, ${c1.p.z.toFixed(1)})`); ok('cars cannot cross the net');
}
// --- soccer untouched: goals are bigger but still score
{
  const m = new Match(players, {}); play(m, 3.5);
  m.world.ball = { p: V(0, 3, 70), v: V(0, 0, 40), w: V() }; play(m, 2);
  assert.deepEqual(m.score, [1, 0]); ok('soccer goal still scores');
}
console.log('MODES OK');
