// Wall grip: cars must drive from the floor up the walls without launching, snagging or tumbling.
import assert from 'node:assert';
import { newCar, newBall, newPads, placeCar, stepWorld } from '../shared/physics.js';
import { sdf, normal } from '../shared/arena.js';
import { rot, dot, len } from '../shared/math.js';
import { ARENA } from '../shared/constants.js';

const results = [];
const world = () => ({ cars: [newCar('a', 0)], ball: { ...newBall(), p: { x: 0, y: 2.1, z: 0 } }, pads: newPads() });
// approach side walls, end walls and corners at several angles, with and without boost
for (const [x, z, yaw] of [[30, -30, Math.PI / 2], [30, -40, Math.PI / 2 - 0.6], [30, -50, Math.PI / 2 - 1], [-30, 20, -Math.PI / 2], [30, 50, 0], [-35, -55, Math.PI], [30, 60, 0.8], [-30, -60, -2.4]]) {
  for (const boost of [false, true]) {
    const w = world(), c = w.cars[0];
    placeCar(c, x, z, yaw); c.boost = 100;
    let airborne = 0, maxUp = 0, tumbled = 0, onWall = 0;
    for (let k = 0; k < 60 * 3.5; k++) {
      stepWorld(w, { a: { t: 1, s: 0, j: false, b: boost, d: false } }, { ballFrozen: true });
      const n = normal(c.p);
      if (!c.ground) airborne++;
      if (n.y < 0.5 && c.ground) onWall++;
      if (n.y > -0.3 && !c.ground && dot(rot(c.q, { x: 0, y: 1, z: 0 }), n) < 0.4 && sdf(c.p) < 2) tumbled++;
      maxUp = Math.max(maxUp, c.p.y);
    }
    results.push({ start: `${x},${z},${yaw.toFixed(1)}`, boost, airborne, onWall, height: +maxUp.toFixed(1), tumbled });
  }
}
console.table(results);
if (!process.argv.includes('--report')) {
  for (const r of results) {
    assert(r.tumbled < 5, `tumbled: ${JSON.stringify(r)}`);
    assert(r.onWall > 30 && r.height > 8, `did not climb the wall: ${JSON.stringify(r)}`);
  }
  // a car parked sideways on a wall stays attached and slides down instead of dropping
  const w = world(), c = w.cars[0];
  placeCar(c, 40, 0, Math.PI / 2);
  for (let k = 0; k < 130; k++) stepWorld(w, { a: { t: 1, s: 0 } }, { ballFrozen: true });
  assert(c.ground && c.p.y > 8, 'not on the wall');
  let lost = 0;
  for (let k = 0; k < 200; k++) { stepWorld(w, { a: { t: 0, s: 0 } }, { ballFrozen: true }); if (!c.ground) lost++; }
  assert(lost < 5, `fell off the wall when coasting (${lost} ticks airborne)`);
  console.log('✔ cars climb walls, stay attached and never tumble');
}
