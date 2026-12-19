// The arena is one signed distance field: positive inside the playable volume.
// Cars and ball collide with it, which gives curved ramps, walls, ceiling and goals.
import { ARENA } from './constants.js';
import { V, norm } from './math.js';

const { halfW: W, halfL: L, height: H, rampR: R, cornerR: C, goalHalfW: GW, goalH: GH, goalD: GD } = ARENA;

function field(x, y, z) {
  // distance to the vertical walls (rounded rectangle seen from above)
  const qx = Math.abs(x) - (W - C), qz = Math.abs(z) - (L - C);
  const side = C - (Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0));
  const vert = Math.min(y, H - y);
  const a = R - side, b = R - vert;
  return a > 0 && b > 0 ? R - Math.hypot(a, b) : Math.min(side, vert);
}
function goal(x, y, z) {
  const az = Math.abs(z);
  return Math.min(GW - Math.abs(x), y, GH - y, L + GD - az, az - (L - 10));
}
// Hoops and volleyball close the goal mouths: the whole arena becomes one sealed box.
// stepWorld() sets this before it runs (it is synchronous, so concurrent matches never overlap).
let sealed = false;
export const setSealed = v => { sealed = !!v; };
export const sdf = p => sealed ? field(p.x, p.y, p.z) : Math.max(field(p.x, p.y, p.z), goal(p.x, p.y, p.z));

export function normal(p) {
  const e = 0.02;
  return norm(V(
    sdf(V(p.x + e, p.y, p.z)) - sdf(V(p.x - e, p.y, p.z)),
    sdf(V(p.x, p.y + e, p.z)) - sdf(V(p.x, p.y - e, p.z)),
    sdf(V(p.x, p.y, p.z + e)) - sdf(V(p.x, p.y, p.z - e))));
}

// Boost pads: [x, z, big]
export const PADS = [];
for (const x of [-48, 48]) for (const z of [-64, 0, 64]) PADS.push([x, z, true]);
for (const z of [-62, -42, -22, 22, 42, 62]) PADS.push([0, z, false]);
for (const x of [-26, 26]) for (const z of [-54, -32, -10, 10, 32, 54]) PADS.push([x, z, false]);
