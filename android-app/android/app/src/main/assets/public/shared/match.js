// Match rules: kickoffs, timer, goals, overtime and statistics. The server owns one per online match.
import { ARENA, BALL, DT, HOOP, RULES } from './constants.js';
import { V, sub, len, norm, addTo } from './math.js';
import { newCar, newBall, newPads, placeCar, stepWorld, stepBall } from './physics.js';
import { setSealed } from './arena.js';

const SPOTS = [[0, -38], [-24, -44], [24, -44]]; // kickoff spots for team 0; team 1 is mirrored

export class Match {
  // players: [{id, name, team, loadout}]; opts: {duration, training, shooting}
  constructor(players, opts = {}) {
    this.opts = { duration: 300, training: false, shooting: false, rules: 'soccer', ...opts };
    if (!RULES.includes(this.opts.rules)) this.opts.rules = 'soccer';
    this.rules = this.opts.rules; this.server = 0; // volley: team that serves next
    this.players = players;
    this.world = { cars: players.map(p => newCar(p.id, p.team)), ball: newBall(), pads: newPads(), rules: this.rules };
    this.stats = Object.fromEntries(players.map(p => [p.id, { goals: 0, assists: 0, saves: 0, shots: 0, score: 0 }]));
    this.score = [0, 0];
    this.time = this.opts.duration;
    this.overtime = false;
    this.tick = 0;
    this.events = [];
    this.touchLog = [];
    this.kickoff();
  }

  car(id) { return this.world.cars.find(c => c.id === id); }

  kickoff() {
    const count = [0, 0];
    for (const c of this.world.cars) {
      const [x, z] = SPOTS[count[c.team]++ % 3];
      placeCar(c, c.team ? -x : x, c.team ? -z : z, c.team ? Math.PI : 0);
      c.boost = this.opts.training ? 100 : 33;
    }
    this.world.ball = newBall();
    if (this.rules === 'volley') { // serve: the ball is thrown up on the serving team's side
      const s = this.server ? 1 : -1;
      this.world.ball = { p: V(0, 3, s * 26), v: V(0, 25, 0), w: V() };
    }
    this.world.pads = newPads();
    this.touchLog = [];
    this.phase = this.opts.training ? 'play' : 'countdown';
    this.phaseT = 3;
    if (this.opts.shooting) this.launchShot();
    if (this.phase === 'countdown') this.events.push({ type: 'countdown' });
  }

  // Shooting practice: serve the ball toward the player from varying angles.
  launchShot() {
    const c = this.world.cars[0];
    const x = (Math.random() - 0.5) * 70;
    placeCar(c, 0, 8, 0);
    c.boost = 100;
    this.world.ball = { p: V(x, 4, 46), v: V(-x * 0.35 + (Math.random() - 0.5) * 8, 7 + Math.random() * 11, -10 - Math.random() * 8), w: V() };
    this.shotT = 0;
  }

  resetBall() {
    const c = this.world.cars[0];
    this.world.ball = { p: V(c.p.x, c.p.y + 5, c.p.z + 8), v: V(), w: V() };
  }

  step(inputs) {
    if (this.phase === 'end') return;
    this.tick++;
    const frozen = this.phase === 'countdown';
    const prevY = this.world.ball.p.y;
    const touches = stepWorld(this.world, inputs, { frozen, ballFrozen: frozen, infiniteBoost: this.opts.training });
    if (frozen) {
      const before = Math.ceil(this.phaseT);
      this.phaseT -= DT;
      if (this.phaseT <= 0) { this.phase = 'play'; this.events.push({ type: 'go' }); }
      else if (Math.ceil(this.phaseT) !== before) this.events.push({ type: 'count', n: Math.ceil(this.phaseT) });
      return;
    }
    for (const id of touches) this.onTouch(id);
    for (const d of this.world.demos) { this.stats[d.by].score += 25; this.events.push({ type: 'demo', ...d }); }
    if (this.phase === 'goal') {
      this.phaseT -= DT;
      if (this.phaseT <= 0) {
        if (this.overtime || this.time <= 0 && this.score[0] !== this.score[1]) this.finish();
        else this.kickoff();
      }
      return;
    }
    const b = this.world.ball;
    if (this.rules === 'soccer') { if (Math.abs(b.p.z) > ARENA.halfL + BALL.radius) return this.goal(b.p.z > 0 ? 0 : 1); }
    else if (this.rules === 'hoops') { // a basket: the ball goes through the ring, from above or from below
      for (const s of [1, -1]) if ((prevY - HOOP.y) * (b.p.y - HOOP.y) <= 0 && prevY !== b.p.y && Math.hypot(b.p.x, b.p.z - s * HOOP.z) < HOOP.r - .6) return this.goal(s > 0 ? 0 : 1);
    } else if (!this.opts.training && b.p.y <= BALL.radius + .12 && this.phase === 'play') { // volley: the ball hit the floor on someone's side
      const team = b.p.z > 0 ? 0 : 1;
      this.server = team; return this.goal(team);
    }
    if (this.opts.shooting) {
      this.shotT += DT;
      if (this.shotT > 9) this.launchShot();
    }
    if (this.opts.training) return;
    if (this.overtime) { this.time += DT; return; }
    this.time = Math.max(0, this.time - DT);
    // play continues at 0:00 until the ball touches the floor
    if (this.time === 0 && b.p.y <= BALL.radius + 0.15) {
      if (this.score[0] === this.score[1]) {
        this.overtime = true;
        this.kickoff();
        this.events.push({ type: 'overtime' });
      } else this.finish();
    }
  }

  onTouch(id) {
    const last = this.touchLog[this.touchLog.length - 1];
    if (last && last.id === id && this.tick - last.tick < 20) { last.tick = this.tick; return; }
    const c = this.car(id), s = this.stats[id];
    const ownZ = c.team ? ARENA.halfL : -ARENA.halfL;
    const threatened = last && last.threat === c.team;
    // does the ball now head into a goal?
    setSealed(this.rules !== 'soccer');
    const sim = { p: { ...this.world.ball.p }, v: { ...this.world.ball.v }, w: V() };
    let threat = null;
    for (let i = 0; i < (this.rules === 'soccer' ? 90 : 0); i++) {
      stepBall(sim, 1 / 30, this.rules);
      if (Math.abs(sim.p.z) > ARENA.halfL + BALL.radius) { threat = sim.p.z > 0 ? 1 : 0; break; }
    }
    if (threatened && threat !== c.team && Math.abs(c.p.z - ownZ) < 45) { s.saves++; s.score += 50; this.events.push({ type: 'save', id }); }
    if (threat !== null && threat !== c.team) { s.shots++; s.score += 10; this.events.push({ type: 'shot', id }); }
    s.score += 2;
    this.touchLog.push({ id, team: c.team, tick: this.tick, threat });
    if (this.touchLog.length > 8) this.touchLog.shift();
    this.events.push({ type: 'touch', id, speed: len(this.world.ball.v) });
  }

  goal(team) {
    this.score[team]++;
    const scorer = [...this.touchLog].reverse().find(t => t.team === team);
    let assist = null;
    if (scorer) {
      this.stats[scorer.id].goals++;
      this.stats[scorer.id].score += 100;
      assist = [...this.touchLog].reverse().find(t => t.team === team && t.id !== scorer.id && scorer.tick - t.tick < 360);
      if (assist) { this.stats[assist.id].assists++; this.stats[assist.id].score += 50; }
    }
    const at = { ...this.world.ball.p };
    for (const c of this.world.cars) { // goal explosion pushes cars away
      const d = sub(c.p, at), l = len(d);
      if (l < 45) { const n = norm(d); n.y = Math.abs(n.y) + 0.4; addTo(c.v, n, (45 - l) * 0.75); c.ground = false; }
    }
    this.events.push({ type: 'goal', team, scorer: scorer?.id ?? null, assist: assist?.id ?? null, at });
    this.world.ball = { p: V(0, -50, 0), v: V(), w: V() };
    this.phase = 'goal';
    this.phaseT = this.opts.training ? 3.2 : 7.4; // time for the goal replay
    this.world.ball.hidden = true;
  }

  finish(forcedWinner = null) {
    this.phase = 'end';
    const winner = forcedWinner ?? (this.score[0] > this.score[1] ? 0 : this.score[1] > this.score[0] ? 1 : null);
    let mvp = null;
    for (const p of this.players) if (p.team === winner && (!mvp || this.stats[p.id].score > this.stats[mvp].score)) mvp = p.id;
    this.result = { winner, mvp, score: [...this.score], stats: this.stats };
    this.events.push({ type: 'end', ...this.result });
  }

  drainEvents() { const e = this.events; this.events = []; return e; }

  // Compact state for the network.
  snapshot() {
    const r = v => Math.round(v * 1000) / 1000;
    const a = o => [r(o.x), r(o.y), r(o.z)];
    const b = this.world.ball;
    return {
      k: this.tick, ph: this.phase, pt: r(this.phaseT), tm: r(this.time), ot: this.overtime, sc: this.score,
      b: [...a(b.p), ...a(b.v), b.hidden ? 1 : 0],
      pads: this.world.pads.map(r),
      c: this.world.cars.map(c => [c.id, ...a(c.p), r(c.q.x), r(c.q.y), r(c.q.z), r(c.q.w), ...a(c.v), ...a(c.w), r(c.boost),
        (c.ground ? 1 : 0) | (c.jumped ? 2 : 0) | (c.dbl ? 4 : 0) | (c.jHeld ? 8 : 0) | (c.boosting ? 16 : 0) | (c.drift ? 32 : 0),
        r(c.air), r(c.flip), ...a(c.flipAxis), r(c.steer), r(Math.max(0, c.demo))]),
    };
  }
}

export function applySnapshot(world, s) {
  const b = s.b;
  world.ball = { p: V(b[0], b[1], b[2]), v: V(b[3], b[4], b[5]), w: world.ball?.w || V(), hidden: !!b[6] };
  world.pads = s.pads.slice();
  for (const a of s.c) {
    const c = world.cars.find(x => x.id === a[0]);
    if (!c) continue;
    c.p = V(a[1], a[2], a[3]); c.q = { x: a[4], y: a[5], z: a[6], w: a[7] };
    c.v = V(a[8], a[9], a[10]); c.w = V(a[11], a[12], a[13]); c.boost = a[14];
    const f = a[15];
    c.ground = !!(f & 1); c.jumped = !!(f & 2); c.dbl = !!(f & 4); c.jHeld = !!(f & 8); c.boosting = !!(f & 16); c.drift = !!(f & 32);
    c.air = a[16]; c.flip = a[17]; c.flipAxis = V(a[18], a[19], a[20]); c.steer = a[21]; c.demo = a[22];
  }
}
