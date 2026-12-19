// Offline AI opponents: ball prediction, roles, aiming, boost use, jumps, aerials and unsticking.
import { ARENA, BALL, CAR, HOOP } from './constants.js';
import { V, sub, add, mul, dot, len, norm, clamp, rot, qConj } from './math.js';
import { stepBall, NO_INPUT } from './physics.js';
import { PADS } from './arena.js';

export const LEVELS = {
  easy:   { react: 0.3,  horizon: 1.2, noise: 4,   throttle: 0.7,  boost: false, flip: false, aerial: false },
  normal: { react: 0.12, horizon: 2.2, noise: 1.2, throttle: 0.95, boost: true,  flip: true,  aerial: false },
  hard:   { react: 0.05, horizon: 3,   noise: 0.5, throttle: 1,    boost: true,  flip: true,  aerial: true },
};

export class Bot {
  constructor(id, level = 'normal') {
    this.id = id; this.cfg = LEVELS[level] || LEVELS.normal;
    this.think = 0; this.input = { ...NO_INPUT }; this.stuck = 0; this.reverse = 0; this.jumpT = 0;
  }

  predict(ball, seconds) {
    const sim = { p: { ...ball.p }, v: { ...ball.v }, w: V() };
    const path = [];
    for (let t = 0; t <= seconds; t += 1 / 30) { path.push({ t, p: { ...sim.p } }); stepBall(sim, 1 / 30, this.rules); }
    return path;
  }

  update(match, dt) {
    const c = match.car(this.id);
    this.think -= dt; this.jumpT -= dt;
    if (this.think > 0) return this.input;
    this.think = this.cfg.react;
    const { cars, ball } = match.world;
    this.rules = match.rules;
    const dir = c.team ? -1 : 1; // attacking direction along z
    const gz = match.rules === 'hoops' ? HOOP.z : ARENA.halfL;
    const ownGoal = V(0, 0, -dir * gz), theirGoal = V(0, match.rules === 'hoops' ? HOOP.y : 0, dir * gz);

    // earliest predicted ball position this car could reach
    const path = this.predict(ball, this.cfg.horizon);
    const mine = s => match.rules !== 'volley' || s.p.z * (c.team ? 1 : -1) > 3; // volley: only play balls on our own side
    const hit = path.find(s => mine(s) && s.p.y < 4.5 && len(sub(s.p, c.p)) / 32 <= s.t + 0.15) || path.find(mine) || path[path.length - 1];

    // team coordination: closest to the ball attacks, the rest support and defend
    // rotation: whoever just hit the ball, or is ahead of it, peels off and the next player steps up
    const justHit = m => {
      const t = match.touchLog[match.touchLog.length - 1];
      return t && t.id === m.id && match.tick - t.tick < 100;
    };
    const solo = cars.filter(m => m.team === c.team).length === 1;
    const cost = m => (m.demo > 0 ? 999 : 0) + len(sub(ball.p, m.p)) + (Math.sign(m.p.z - ball.p.z) === dir ? 26 : 0) + (!solo && justHit(m) ? 40 : 0) - Math.min(m.boost, 100) * 0.08;
    const mates = cars.filter(m => m.team === c.team).sort((a, b) => cost(a) - cost(b));
    const role = mates.indexOf(c);
    const danger = ball.p.z * dir < -ARENA.halfL * 0.45;

    let target, urgent = false;
    if (role === 0 || (danger && role === 1)) {
      const aim = norm(sub(theirGoal, hit.p));
      const dist = len(sub(hit.p, c.p));
      target = sub(hit.p, mul(aim, clamp(dist * 0.6, 1.8, 30)));
      // on the wrong side of the ball: loop around it rather than pushing it toward our goal
      if ((c.p.z - hit.p.z) * dir > 1) {
        target = V(hit.p.x + (c.p.x >= hit.p.x ? 10 : -10), 0, hit.p.z - dir * 13);
        if (danger) target = V(hit.p.x * 0.5, 0, hit.p.z - dir * 12);
      }
      urgent = true;
    } else if (role === 1) target = V(ball.p.x * 0.45, 0, clamp(ball.p.z - dir * 30, -66, 66)); // second man waits behind the play
    else target = V(-Math.sign(ball.p.x || 1) * ARENA.goalHalfW * 0.6, 0, ownGoal.z + dir * 10);  // last man: far post

    // grab a nearby boost pad when low and not attacking
    if (!urgent && c.boost < 30) {
      let best = null, bd = 45;
      PADS.forEach(([x, z, big], i) => {
        const d = Math.hypot(c.p.x - x, c.p.z - z) * (big ? 0.6 : 1);
        if (!match.world.pads[i] && d < bd) { bd = d; best = V(x, 0, z); }
      });
      if (best) target = best;
    }
    target = add(target, V((Math.sin(match.tick / 90 + this.id.length) * this.cfg.noise), 0, 0));
    const lastTouch = match.touchLog[match.touchLog.length - 1];
    this.chase = urgent && len(sub(ball.p, c.p)) < 45 && !(lastTouch?.id === this.id && match.tick - lastTouch.tick < 60) ? (this.chase || 0) + Math.max(dt, this.cfg.react) : 0;
    if (this.chase > 5) { target = V(hit.p.x, 0, hit.p.z); if (this.chase > 8) this.chase = 0; }
    target.x = clamp(target.x, -ARENA.halfW + 3, ARENA.halfW - 3);
    target.z = clamp(target.z, -ARENA.halfL + 2, ARENA.halfL - 2);
    if (match.rules === 'volley') target.z = c.team ? clamp(target.z, 6, ARENA.halfL - 2) : clamp(target.z, -ARENA.halfL + 2, -6);

    const local = rot(qConj(c.q), sub(target, c.p));
    const angle = Math.atan2(-local.x, local.z); // positive = target is to the right
    const dist = Math.hypot(local.x, local.z);
    const speed = len(c.v);
    const i = { t: this.cfg.throttle, s: clamp(angle * 2.2, -1, 1), j: false, b: false, d: false, roll: 0 };
    if (!urgent && dist < 6) i.t = speed > 6 ? -0.5 : 0.15;
    // slow down for tight turns so the turning circle never orbits the target
    if (Math.abs(angle) > 0.7 && speed > 11) i.t = Math.abs(angle) > 1.3 ? -0.4 : 0.2;
    // never orbit: if the target sits inside the turning circle, slow down until it does not
    const turnRadius = speed / (2.8 - 0.75 * Math.pow(Math.min(speed, CAR.maxSpeed) / CAR.maxSpeed, .65));
    if (urgent && Math.abs(angle) > 0.2 && dist < 2.8 * turnRadius) i.t = speed > 13 ? -0.7 : Math.min(i.t, 0.4);
    if (Math.abs(angle) > 1.8 && speed > 9) i.d = true;
    if (urgent && Math.abs(angle) > 2.3 && dist < 10) { i.t = -1; i.s = -i.s; }
    i.b = this.cfg.boost && c.boost > 0 && Math.abs(angle) < 0.25 && dist > (urgent ? 12 : 38) && i.t > 0;

    const rel = sub(ball.p, c.p), flat = Math.hypot(rel.x, rel.z);
    const facing = dot(norm(V(rel.x, 0, rel.z)), norm(rot(c.q, V(0, 0, 1))));
    if (c.ground && urgent) {
      if (ball.p.y > 2.8 && ball.p.y < (this.cfg.aerial ? 20 : 7) && flat < 4 + ball.p.y && facing > 0.8 && this.jumpT <= 0) {
        i.j = true; this.jumpT = 1.4;
      } else if (this.cfg.flip && flat < 5.5 && ball.p.y < 3 && facing > 0.9 && speed > 10 && this.jumpT <= 0) {
        i.j = true; this.jumpT = 0.9; this.wantFlip = true;
      }
    } else if (!c.ground) {
      if (this.wantFlip && !c.dbl && c.air > 0.1) { i.j = !c.jHeld; i.t = 1; if (i.j) this.wantFlip = false; }
      else if (this.cfg.aerial && ball.p.y > 4 && c.air < 1.4) {
        const up = rot(qConj(c.q), norm(sub(hit.p, c.p)));
        i.t = clamp(-up.y * 3, -1, 1); i.s = clamp(-up.x * 3, -1, 1);
        i.b = c.boost > 0 && up.z > 0.85;
        if (!c.dbl && c.air > 0.25 && ball.p.y - c.p.y > 2.5 && !i.b) { i.j = !c.jHeld; i.t = 0; i.s = 0; }
      } else { i.t = 0; i.s = 0; }
    }

    // recover when flipped over, back out when stuck
    const upY = rot(c.q, V(0, 1, 0)).y;
    if (!c.ground && upY < 0.4 && c.p.y < 1.6) i.j = !c.jHeld;
    this.stuck = speed < 1.5 && Math.abs(i.t) > 0.3 ? this.stuck + Math.max(dt, this.cfg.react) : 0;
    if (this.stuck > 1.2) { this.reverse = 1; this.stuck = 0; }
    if (this.reverse > 0) { this.reverse -= Math.max(dt, this.cfg.react); i.t = -1; i.s = -i.s; i.b = false; }
    this.input = i;
    return i;
  }
}
