// Vehicle and ball physics. Runs identically on the server (authoritative) and client (prediction).
import { ARENA, BALL, CAR, GRAVITY, DT, SUBSTEPS, HOOP, NET } from './constants.js';
import { V, add, sub, mul, dot, cross, len, norm, clamp, lerp, addTo, Q, qAxis, qMul, qNorm, qConj, rot, qIntegrate } from './math.js';
import { sdf, normal, PADS, setSealed } from './arena.js';

export const NO_INPUT = Object.freeze({ t: 0, s: 0, j: false, b: false, d: false, roll: 0 });
export function cleanInput(i) {
  const n = v => (Number.isFinite(v) ? clamp(v, -1, 1) : 0);
  return i ? { t: n(i.t), s: n(i.s), roll: n(i.roll), j: !!i.j, b: !!i.b, d: !!i.d } : { ...NO_INPUT };
}

export function newCar(id, team) {
  return {
    id, team, p: V(0, CAR.rideHeight, 0), q: Q(), v: V(), w: V(), boost: 33, ground: true,
    jumped: false, dbl: false, air: 0, flip: 0, flipAxis: V(1, 0, 0), jHeld: false, boosting: false,
    drift: false, stuck: 0, low: 0, steer: 0, demo: 0,
  };
}
export const newBall = () => ({ p: V(0, BALL.radius + 2, 0), v: V(), w: V() });
export const newPads = () => PADS.map(() => 0); // seconds until available

export function placeCar(c, x, z, yaw) {
  Object.assign(c, { p: V(x, CAR.rideHeight, z), q: qAxis(V(0, 1, 0), yaw), v: V(), w: V(), ground: true,
    jumped: false, dbl: false, air: 0, flip: 0, jHeld: false, boosting: false, stuck: 0, low: 0, steer: 0, demo: 0 });
}

function stepCar(c, inp, dt, opts) {
  const up = rot(c.q, V(0, 1, 0));
  let fwd = rot(c.q, V(0, 0, 1));
  let d = sdf(c.p);
  const n = normal(c.p);
  const upDot = dot(up, n);
  const wasGround = c.ground;
  // once on a surface the car holds on to it (hysteresis); the ceiling needs speed
  const vAway = dot(c.v, n);
  c.ground = wasGround
    ? d < CAR.rideHeight + 0.8 && upDot > 0.25 && vAway < 9 && (n.y > -0.3 || len(c.v) > 14)
    : d < CAR.rideHeight + 0.25 && upDot > 0.45 && vAway < 4.5;
  if (c.ground && !wasGround && c.air > 0.05) { c.jumped = false; c.dbl = false; c.flip = 0; }
  const jumpPressed = inp.j && !c.jHeld;
  c.jHeld = inp.j;

  addTo(c.v, V(0, -GRAVITY, 0), dt);
  // progressive steering: ramps in quickly, centres even faster
  const want = inp.s || 0, rate = (Math.abs(want) < Math.abs(c.steer) || want * c.steer < 0 ? 12 : 4.5) * dt;
  c.steer += clamp(want - c.steer, -rate, rate);

  if (c.ground) {
    c.jumped = false; c.dbl = false; c.air = 0; c.flip = 0;
    // grip: velocity follows the surface (keeping its speed on curves) and the car rides at a fixed height
    const vn = dot(c.v, n), speed = len(c.v);
    const tang = sub(c.v, mul(n, vn)), tl = len(tang);
    c.v = vn < 0 && tl > 2 && -vn < speed * 0.6 ? mul(tang, speed / tl) : tang;
    addTo(c.v, n, clamp((CAR.rideHeight - d) * 14, -9, 9));
    // engine help against gravity while climbing, so walls do not stall the car
    if (n.y < 0.7 && inp.t) c.v.y += GRAVITY * 0.6 * dt;
    // the body turns with the surface immediately instead of lagging behind the ramp
    const axis = cross(up, n), sin = len(axis);
    if (sin > 1e-4) {
      c.q = qNorm(qMul(qAxis(mul(axis, 1 / sin), Math.asin(Math.min(1, sin)) * (1 - Math.exp(-30 * dt))), c.q));
      fwd = rot(c.q, V(0, 0, 1));
    }

    const f = norm(sub(fwd, mul(n, dot(fwd, n))));
    const right = cross(f, n);
    let vf = dot(c.v, f), vr = dot(c.v, right);
    const t = inp.t;
    if (t > 0) {
      if (vf < -0.5) vf += CAR.brake * t * dt;
      else if (vf < CAR.maxDrive) vf += CAR.accel * t * (1 - 0.75 * clamp(vf / CAR.maxDrive, 0, 1)) * dt; // strong off the line
    } else if (t < 0) {
      if (vf > 0.5) vf += CAR.brake * t * dt;
      else if (vf > -CAR.maxReverse) vf += CAR.accel * 0.7 * t * dt;
    } else if (!inp.b) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 5 * dt);
    const before = vr;
    vr *= Math.exp(-(inp.d ? 1.5 : lerp(14, 10.5, clamp(Math.abs(vf) / CAR.maxSpeed, 0, 1))) * dt); // a touch of slip at speed: carves instead of snapping
    // gripping turns keep momentum instead of scrubbing it off
    if (!inp.d && t > 0) vf += Math.sign(vf) * Math.abs(before - vr) * 0.3;
    c.drift = inp.d && Math.abs(vr) > 2.5;
    c.v = add(add(mul(f, vf), mul(right, vr)), mul(n, dot(c.v, n)));

    // steering: tight at low speed, stable at high speed; powerslide turns much harder
    const k = clamp(Math.abs(vf) / CAR.maxSpeed, 0, 1);
    const turn = Math.min(Math.abs(vf) / 6, 1) * lerp(3.0, 1.55, Math.pow(k, .65)) * (inp.d ? 1.55 : 1);
    const yaw = -c.steer * turn * (vf >= -0.5 ? 1 : -1);
    const wYaw = lerp(dot(c.w, n), yaw, 1 - Math.exp(-(inp.d ? 8 : 12) * dt));
    c.w = mul(n, wYaw);

    if (jumpPressed) {
      addTo(c.v, n, CAR.jump - Math.min(dot(c.v, n), 0));
      c.jumped = true; c.ground = false; c.air = 0.001;
    }
  } else {
    c.air += dt;
    c.drift = false;
    // landing assist: with the stick released, line the wheels up with the surface you are about to hit
    if (d < 5 && c.flip <= 0 && !inp.roll && !inp.d && c.air > 0.25 && ((vAway < -1 && (!inp.t || (d < 3 && upDot < 0.7))) || (d < 2.2 && upDot < 0.85 && vAway < 2))) { // close to the ground, throttle no longer pitches the car
      const axis = cross(up, n), sin = len(axis);
      if (sin > 0.02) c.q = qNorm(qMul(qAxis(mul(axis, 1 / sin), Math.min(Math.atan2(sin, dot(up, n)), 4.5 * dt)), c.q));
    }
    const right = rot(c.q, V(-1, 0, 0));
    // holding jump just after take-off gains height
    if (c.jumped && !c.dbl && inp.j && c.air < 0.2) addTo(c.v, up, CAR.jumpHold * dt);
    if (c.flip > 0) {
      c.flip -= dt;
      // flip cancel: pulling against the flip slows its rotation
      const pitching = dot(c.flipAxis, right);
      const cancel = pitching * inp.t > 0.3 ? 0.15 : 1;
      c.w = mul(c.flipAxis, (Math.PI * 2) / CAR.flipTime * cancel);
      c.v.y *= Math.exp(-5 * dt);
      if (c.flip <= 0) c.w = mul(c.w, 0.05);
    } else {
      // aerial control with real angular momentum: torque builds spin, release damps it
      const roll = inp.roll || (inp.d ? inp.s : 0);
      const yawIn = inp.d ? 0 : inp.s;
      let wr = dot(c.w, right), wu = dot(c.w, up), wf = dot(c.w, fwd);
      const spin = (w, input, torque, max) => (input ? clamp(w + input * torque * dt, -max, max) : w * Math.exp(-5.5 * dt));
      const gate = vAway < -1 && upDot < 0.5 ? clamp((d - 1.8) / 1.4, 0, 1) : 1; // no nose-diving into the surface just before landing
      wr = spin(wr, -inp.t * (c.touch ? 0 : gate), 17, 5.2); // pitching is off while resting on the nose or tail, or the car could never settle
      wu = spin(wu, -yawIn, 14, 4.6);
      wf = spin(wf, roll, 30, 6.2);
      c.w = add(add(mul(right, wr), mul(up, wu)), mul(fwd, wf));
    }
    if (jumpPressed) {
      const flipped = d < 1.9 && up.y < 0.5;
      if (flipped) { // recover after landing on roof or side
        const flat = norm(V(fwd.x, 0, fwd.z));
        c.q = qAxis(V(0, 1, 0), Math.atan2(flat.x, flat.z));
        c.v.y = 6; c.w = V(); c.p.y += 0.3;
      } else if (!c.dbl && (!c.jumped || c.air < 1.6)) { // driving off a wall keeps your dodge
        c.dbl = true;
        const fl = norm(V(fwd.x, 0, fwd.z)), rl = V(-fl.z, 0, fl.x);
        const dir = add(mul(fl, inp.t), mul(rl, inp.s));
        if (len(dir) > 0.3) {
          const dn = norm(dir);
          addTo(c.v, dn, CAR.flip);
          c.v.y = Math.max(c.v.y * 0.45, 1.5);
          c.flipAxis = norm(cross(V(0, 1, 0), dn));
          c.flip = CAR.flipTime;
        } else c.v.y = Math.max(c.v.y, 0) + CAR.doubleJump;
      }
    }
  }

  c.boosting = inp.b && c.boost > 0;
  if (c.boosting) {
    fwd = rot(c.q, V(0, 0, 1));
    addTo(c.v, fwd, (c.ground ? CAR.boostAccel : CAR.boostAirAccel) * dt);
    if (!opts.infiniteBoost) c.boost = Math.max(0, c.boost - CAR.boostUse * dt);
  }
  const sp = len(c.v);
  if (sp > CAR.maxSpeed) c.v = mul(c.v, CAR.maxSpeed / sp);
  if (!c.ground) c.v = mul(c.v, 1 - 0.05 * dt); // air resistance

  c.q = qIntegrate(c.q, c.w, dt);
  addTo(c.p, c.v, dt);

  // hard contact with the arena: centre, nose and tail must stay inside
  let touching = null;
  for (const [oz, r] of [[0, 0.45], [1.5, 0.35], [-1.5, 0.35]]) {
    const off = oz ? rot(c.q, V(0, 0, oz)) : V();
    const pt = add(c.p, off);
    const dd = sdf(pt);
    if (dd < r) {
      const nn = normal(pt);
      // on the wheels, the curve under nose and tail is not an obstacle; only real walls are
      if (c.ground && oz && dot(nn, n) > 0.5) continue;
      addTo(c.p, nn, r - dd);
      const vn = dot(c.v, nn);
      if (vn < 0) addTo(c.v, nn, -vn * (c.ground || upDot > 0.45 ? 1 : 1.15));
      // resting on roof or side: slow down
      if (!c.ground && !oz) c.v = mul(c.v, 1 - 0.8 * dt);
      touching = nn;
    }
  }
  // gravity tips a car resting on its nose, tail or side back onto its wheels
  c.touch = !c.ground && !!touching;
  // hanging just above the floor on its nose or tail with the throttle held: after a moment the car is put back on its wheels
  c.low = !c.ground && c.flip <= 0 && d < 2.4 && upDot < 0.92 && n.y > 0.5 ? c.low + dt : Math.max(0, c.low - dt);
  if (c.low > 0.7) {
    const f = rot(c.q, V(0, 0, 1)), yaw = Math.atan2(f.x, f.z);
    c.q = qAxis(V(0, 1, 0), yaw); c.w = V(); c.low = 0;
  }
  if (!c.ground && touching && c.flip <= 0) {
    const tilt = cross(rot(c.q, V(0, 1, 0)), touching);
    c.w = add(mul(c.w, 1 - 4 * dt), mul(len(tilt) > 0.1 ? tilt : rot(c.q, V(0, 0, 1)), 40 * dt));
    c.stuck += dt;
    if (c.stuck > 0.8) { // never leave a player helpless on the roof
      const f = rot(c.q, V(0, 0, 1));
      c.q = qAxis(V(0, 1, 0), Math.atan2(f.x, f.z));
      c.v.y = 5; c.w = V(); c.stuck = 0;
    }
  } else c.stuck = Math.max(0, c.stuck - 0.5 * dt); // decays rather than resets, so a car bouncing on its nose is still rescued
}

// sphere against an axis-aligned box (backboard, net); returns true when it hit
function ballBox(b, min, max, rest) {
  const R = BALL.radius;
  const c = V(clamp(b.p.x, min.x, max.x), clamp(b.p.y, min.y, max.y), clamp(b.p.z, min.z, max.z));
  const d = sub(b.p, c), l = len(d);
  if (l >= R) return false;
  let n, pen;
  if (l > 1e-6) { n = mul(d, 1 / l); pen = R - l; }
  else { n = V(0, 0, b.v.z >= 0 ? -1 : 1); pen = R; } // centre inside the box: push out along the net's thin axis
  addTo(b.p, n, pen);
  const vn = dot(b.v, n);
  if (vn < 0) addTo(b.v, n, -(1 + rest) * vn);
  return true;
}
// sphere against the hoop's rim (a torus lying flat)
function ballRim(b, cz) {
  const qx = b.p.x, qz = b.p.z - cz, rd = Math.hypot(qx, qz);
  if (rd < .5) return; // dead centre of the ring: nowhere near the rim
  const near = V(qx / rd * HOOP.r, HOOP.y, cz + qz / rd * HOOP.r);
  const d = sub(b.p, near), l = len(d), need = BALL.radius + HOOP.tube;
  if (l >= need || l < 1e-6) return;
  const n = mul(d, 1 / l);
  addTo(b.p, n, need - l);
  const vn = dot(b.v, n);
  if (vn < 0) addTo(b.v, n, -(1 + .55) * vn);
}
function ballRules(b, rules) {
  if (rules === 'hoops') {
    for (const s of [1, -1]) {
      const cz = s * HOOP.z;
      ballRim(b, cz);
      const zb = cz + s * (HOOP.r + .9); // backboard sits behind the ring, toward the end wall
      ballBox(b, V(-HOOP.boardW, HOOP.y - 1.5, zb - HOOP.boardT / 2), V(HOOP.boardW, HOOP.y - 1.5 + HOOP.boardH + 2.5, zb + HOOP.boardT / 2), .6);
    }
  } else if (rules === 'volley') {
    ballBox(b, V(-ARENA.halfW, 0, -NET.t / 2), V(ARENA.halfW, NET.h, NET.t / 2), .3);
  }
}

export function stepBall(b, dt, rules = 'soccer') {
  addTo(b.v, V(0, -GRAVITY, 0), dt);
  b.v = mul(b.v, 1 - BALL.drag * dt);
  addTo(b.p, b.v, dt);
  const d = sdf(b.p);
  if (d < BALL.radius) {
    const n = normal(b.p);
    addTo(b.p, n, BALL.radius - d);
    const vn = dot(b.v, n);
    if (vn < 0) {
      const tang = sub(b.v, mul(n, vn));
      const bounce = -vn > 1.2 ? -vn * BALL.restitution : 0;
      // surface friction: strong on impact, gentle while rolling
      const keep = bounce ? 1 - BALL.friction * clamp(-vn / 20, 0.05, 1) : 1 - 0.35 * dt;
      b.v = add(mul(tang, keep), mul(n, bounce));
      b.w = mul(cross(n, tang), 1 / BALL.radius);
    }
  }
  if (rules !== 'soccer') ballRules(b, rules);
  const sp = len(b.v);
  if (sp > BALL.maxSpeed) b.v = mul(b.v, BALL.maxSpeed / sp);
}

// Sphere against the car's oriented box, resolved with impulses.
function carBall(c, b) {
  const local = rot(qConj(c.q), sub(b.p, c.p));
  const h = CAR.half;
  const cl = V(clamp(local.x, -h.x, h.x), clamp(local.y, -h.y, h.y), clamp(local.z, -h.z, h.z));
  const diff = sub(local, cl);
  const dist = len(diff);
  if (dist >= BALL.radius) return false;
  const n = dist > 1e-4 ? rot(c.q, mul(diff, 1 / dist)) : norm(sub(b.p, c.p));
  const pen = BALL.radius - dist;
  const inv = 1 / BALL.mass + 1 / CAR.mass;
  addTo(b.p, n, pen * (1 / BALL.mass) / inv);
  addTo(c.p, n, -pen * (1 / CAR.mass) / inv);
  const rel = sub(b.v, c.v);
  const vn = dot(rel, n);
  if (vn < 0) {
    const j = -(1.25) * vn / inv;
    addTo(b.v, n, j / BALL.mass);
    addTo(c.v, n, -j / CAR.mass);
    // arcade "power hit" away from the car centre; flips hit harder
    const dir = sub(b.p, c.p); dir.y *= 0.4;
    const extra = Math.min(-vn, 42) * (c.flip > 0 ? 0.45 : 0.25);
    addTo(b.v, norm(dir), extra);
  }
  return true;
}

// A supersonic car driving into an opponent destroys it.
function demolishes(a, b, n) {
  return a.team !== b.team && len(a.v) >= CAR.supersonic && dot(a.v, n) > 28 && dot(sub(a.v, b.v), n) > 20;
}
function demolish(victim, by, demos) {
  Object.assign(victim, { demo: CAR.respawn, v: V(), w: V(), boosting: false, drift: false, flip: 0 });
  demos.push({ by: by.id, id: victim.id, at: { ...victim.p } });
}
function respawn(c) {
  const side = [...c.id].reduce((s, ch) => s + ch.charCodeAt(0), 0) % 2 ? 1 : -1;
  placeCar(c, side * 30, c.team ? 66 : -66, c.team ? Math.PI : 0);
  c.boost = 33;
}

function carCar(a, b, demos) {
  for (const za of [-0.85, 0.85]) for (const zb of [-0.85, 0.85]) {
    const pa = add(a.p, rot(a.q, V(0, 0, za))), pb = add(b.p, rot(b.q, V(0, 0, zb)));
    const d = sub(pb, pa), l = len(d);
    if (l >= 1.9 || l < 1e-4) continue;
    const n = mul(d, 1 / l), pen = 1.9 - l;
    if (demolishes(a, b, n)) return demolish(b, a, demos);
    if (demolishes(b, a, mul(n, -1))) return demolish(a, b, demos);
    addTo(a.p, n, -pen / 2); addTo(b.p, n, pen / 2);
    const vn = dot(sub(b.v, a.v), n);
    if (vn < 0) {
      const j = -1.35 * vn / 2;
      addTo(a.v, n, -j); addTo(b.v, n, j);
    }
  }
}

// Advance the whole world one tick. Returns car ids that touched the ball.
export function stepWorld(world, inputs, opts = {}) {
  const rules = world.rules || 'soccer';
  setSealed(rules !== 'soccer');
  const touches = new Set();
  world.demos = [];
  for (const c of world.cars) if (c.demo > 0 && (c.demo -= DT) <= 0) respawn(c);
  const dt = DT / SUBSTEPS;
  for (let s = 0; s < SUBSTEPS; s++) {
    for (const c of world.cars) if (!(c.demo > 0)) stepCar(c, opts.frozen ? NO_INPUT : inputs[c.id] || NO_INPUT, dt, opts);
    if (!opts.ballFrozen) stepBall(world.ball, dt, rules);
    if (rules === 'volley') for (const c of world.cars) { // each team keeps to its own side of the net
      const lim = NET.t / 2 + 1.6;
      if (c.team === 0 && c.p.z > -lim) { c.p.z = -lim; if (c.v.z > 0) c.v.z = 0; }
      else if (c.team === 1 && c.p.z < lim) { c.p.z = lim; if (c.v.z < 0) c.v.z = 0; }
    }
    for (let i = 0; i < world.cars.length; i++) {
      if (world.cars[i].demo > 0) continue;
      for (let k = i + 1; k < world.cars.length; k++) if (!(world.cars[k].demo > 0) && !(world.cars[i].demo > 0)) carCar(world.cars[i], world.cars[k], world.demos);
      if (!(world.cars[i].demo > 0) && carBall(world.cars[i], world.ball)) touches.add(world.cars[i].id);
    }
  }
  PADS.forEach(([x, z, big], i) => {
    if (world.pads[i] > 0) { world.pads[i] = Math.max(0, world.pads[i] - DT); return; }
    for (const c of world.cars) {
      if (!(c.demo > 0) && c.boost < 100 && c.p.y < 2.5 && Math.hypot(c.p.x - x, c.p.z - z) < (big ? 3.4 : 2.4)) {
        c.boost = Math.min(100, c.boost + (big ? 100 : 12));
        world.pads[i] = big ? 10 : 4;
        break;
      }
    }
  });
  return touches;
}
