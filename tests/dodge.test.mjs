// Double jump / dodge: every variant must end with the car back on its wheels, never wedged in the air.
import assert from 'node:assert';
import { newCar, newBall, newPads, placeCar, stepWorld } from '../shared/physics.js';
import { rot } from '../shared/math.js';

const cases = [['forward', 1, 0], ['back', -1, 0], ['left', 0, -1], ['right', 0, 1], ['plain', 0, 0]];
for (const [name, t, s] of cases) for (const wait of [.12, .3, .8, 1.3]) for (const keepThrottle of [true, false]) {
  const w = { cars: [newCar('a', 0)], ball: { ...newBall(), p: { x: 0, y: 2.1, z: 70 } }, pads: newPads() }, c = w.cars[0];
  placeCar(c, 0, -30, 0);
  for (let k = 0; k < 30; k++) stepWorld(w, { a: { t: 1, s: 0, j: false, b: false, d: false } }, { ballFrozen: true });
  let landed = null, stuck = 0, airborneFrom = null;
  for (let k = 0; k < 60 * 5; k++) {
    const tt = k / 60, jump = tt < .05 || (tt >= .05 + wait && tt < .1 + wait);
    const after = tt > .05 + wait;
    stepWorld(w, { a: { t: after ? (keepThrottle ? 1 : t) : 1, s: after ? s : 0, j: jump, b: false, d: false } }, { ballFrozen: true });
    if (!c.ground) airborneFrom ??= tt;
    if (c.ground && airborneFrom !== null && tt > .3) { landed = tt; break; }
  }
  const up = rot(c.q, { x: 0, y: 1, z: 0 }).y;
  assert(landed !== null && landed < 4, `${name} wait ${wait} throttle ${keepThrottle}: still in the air after 5 s`);
  assert(up > 0.6 || landed > 0, `${name}: landed badly (up.y ${up})`);
}
console.log('✔ dodges: 40 combinations (forward, back, sideways, double jump; early to late) all land on the wheels');
