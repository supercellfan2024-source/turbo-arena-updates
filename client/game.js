// A running match on the client. Offline it is authoritative; online it predicts and reconciles.
import { Match, applySnapshot } from '/shared/match.js';
import { stepWorld, NO_INPUT } from '/shared/physics.js';
import { Bot } from '/shared/bots.js';
import { DT } from '/shared/constants.js';

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const mag = a => Math.hypot(a.x, a.y, a.z);

export class Game {
  constructor({ players, you, stadium, opts, bots, online, net, seq = 0, snapshot }, { view, audio, input, onEvent }) {
    Object.assign(this, { players, you, stadium, view, audio, input, onEvent, online, net, setup: { players, you, stadium, opts, bots } });
    this.match = new Match(players, opts);
    this.bots = (bots || []).map(b => new Bot(b.id, b.level));
    this.acc = 0; this.seq = seq; this.pending = []; this.others = {}; this.offsets = new Map(); this.prev = new Map();
    this.tape = []; this.replay = null;
    this.ballCam = true; this.paused = false; this.lastInput = NO_INPUT; this.done = false;
    view.loadStadium(stadium, opts?.rules);
    for (const p of players) view.addCar(p.id, p.loadout, p.team, p.name);
    audio.startMatch(); audio.playMusic('match');
    if (online) { applySnapshot(this.match.world, snapshot); this.apply(snapshot); }
    else this.events(this.match.drainEvents());
  }

  get world() { return this.match.world; }

  apply(s) { Object.assign(this.match, { phase: s.ph, phaseT: s.pt, time: s.tm, overtime: s.ot, score: s.sc, tick: s.k }); }

  // ---- online: rewind to the server state, then replay inputs it has not processed yet ----
  snapshot(msg) {
    const before = this.visual();
    applySnapshot(this.world, msg.s); this.apply(msg.s);
    this.others = msg.in;
    this.pending = this.pending.filter(p => p.seq > msg.ack).slice(-40);
    for (const p of this.pending) this.predict(p.i);
    this.prev.clear();
    const after = this.visual(true);
    for (const [id, pos] of before) {
      const err = sub(pos, after.get(id) || pos);
      this.offsets.set(id, mag(err) < 8 ? err : { x: 0, y: 0, z: 0 }); // teleport on large corrections
    }
  }
  predict(mine) {
    const frozen = this.match.phase === 'countdown';
    stepWorld(this.world, { ...this.others, [this.you]: mine }, { frozen, ballFrozen: frozen || this.match.phase === 'goal', infiniteBoost: this.match.opts.training });
  }
  visual(raw) {
    const out = new Map(), add = (id, p) => { const o = raw ? null : this.offsets.get(id); out.set(id, o ? { x: p.x + o.x, y: p.y + o.y, z: p.z + o.z } : { ...p }); };
    for (const c of this.world.cars) add(c.id, c.p);
    add('ball', this.world.ball.p);
    return out;
  }

  remember() {
    for (const c of this.world.cars) this.prev.set(c.id, { p: { ...c.p }, q: c.q });
    this.prev.set('ball', { p: { ...this.world.ball.p } });
  }

  tick() {
    const mine = this.paused && !this.online ? NO_INPUT : this.paused ? NO_INPUT : this.input.read();
    const car = this.match.car(this.you);
    if (this.replay && !this.online && this.replay.t > .2 && mine.j && !this.lastInput.j) { this.replay = null; this.match.phaseT = 0; }
    if (mine.j && !this.lastInput.j && car && (car.ground || !car.dbl) && this.match.phase !== 'countdown') this.audio.jump();
    this.lastInput = mine;
    this.remember();
    const v0 = car ? { ...car.v } : null;
    if (this.online) {
      this.seq++;
      this.net.send({ t: 'in', seq: this.seq, i: mine });
      this.pending.push({ seq: this.seq, i: mine });
      if (this.pending.length > 60) this.pending.shift();
      if (this.match.phase !== 'end') this.predict(mine);
    } else {
      const inputs = { [this.you]: mine };
      for (const b of this.bots) inputs[b.id] = b.update(this.match, DT);
      this.lastInputs = inputs;
      this.match.step(inputs);
      this.events(this.match.drainEvents());
    }
    if (v0 && car) {
      const dv = mag(sub(car.v, v0)), st = this.fxState || (this.fxState = { boost: car.boost, ground: car.ground, flip: 0 });
      if (dv > 6 && this.match.phase === 'play') this.audio.bump(dv);
      if (this.match.phase === 'play') {
        if (car.boost - st.boost >= 10) this.audio.pad(car.boost - st.boost >= 50);
        if (car.ground && !st.ground && v0.y < -6) this.audio.land(-v0.y);
        if (car.flip > 0 && !st.flip) this.audio.flip();
      }
      st.boost = car.boost; st.ground = car.ground; st.flip = car.flip;
    }
    if (this.match.phase === 'play') this.record();
  }

  // the last four seconds of play, kept for the goal replay
  record() {
    const w = this.world;
    this.tape.push({
      cars: w.cars.map(c => ({ id: c.id, p: { ...c.p }, q: { ...c.q }, v: { ...c.v }, boosting: c.boosting, drift: c.drift, ground: c.ground, boost: c.boost, steer: c.steer, demo: c.demo })),
      ball: { p: { ...w.ball.p }, v: { ...w.ball.v }, w: { ...w.ball.w } }, pads: w.pads.slice(),
    });
    if (this.tape.length > 240) this.tape.shift();
  }

  // returns the recorded frame to show, or null when the live game should be drawn
  playReplay(dt) {
    const r = this.replay;
    if (!r) return null;
    if (r.t >= 0 && !['goal', 'end'].includes(this.match.phase)) { this.replay = null; return null; }
    const left = r.frames.length - 1 - r.t * 60;
    r.t += r.t >= 0 && left < 48 ? dt * .4 : dt; // slow motion into the goal
    if (r.t < 0) return null;
    if (!r.shown) { r.shown = true; this.view.startReplay(); this.onEvent({ type: 'replay', scorer: r.scorer }); }
    const i = Math.min(r.frames.length - 1, Math.floor(r.t * 60));
    if (i === r.frames.length - 1 && !r.boom) { r.boom = true; this.view.goalEffect(r.at, r.team, r.style); this.audio.hit(30); }
    return r.frames[i];
  }

  events(list) {
    for (const e of list) {
      if (e.type === 'count') this.audio.count(e.n);
      if (e.type === 'countdown') this.audio.count(3);
      if (e.type === 'shot' && e.id !== this.you) this.audio.shot();
      if (e.type === 'go') this.audio.go();
      if (e.type === 'touch') { this.audio.hitAt(e.speed, this.world.ball.p, this.world.cars.find(c => c.id === this.you)); this.view.impact(this.world.ball.p, e.speed); }
      if (e.type === 'goal') {
        const style = this.players.find(p => p.id === e.scorer)?.loadout.goal;
        this.audio.goal(style); this.buzz([60, 40, 160]); this.view.goalEffect(e.at, e.team, style);
        if (!this.match.opts.training && this.tape.length > 60) this.replay = { frames: this.tape.slice(), t: -1.6, at: e.at, team: e.team, style, scorer: e.scorer };
      }
      if (e.type === 'countdown') { this.tape = []; this.replay = null; }
      if (e.type === 'save') this.audio.save();
      if (e.type === 'demo') { if (e.id === this.you || e.by === this.you) this.buzz(220); this.audio.demo(); this.view.demoEffect(e.at); }
      if (e.type === 'end') this.done = true;
      this.onEvent(e);
    }
  }

  frame(dt) {
    if (!(this.paused && !this.online) && this.match.phase !== 'end') {
      this.acc = Math.min(this.acc + dt, .25);
      while (this.acc >= DT) { this.tick(); this.acc -= DT; }
    }
    const a = this.acc / DT, decay = Math.exp(-12 * dt);
    for (const o of this.offsets.values()) { o.x *= decay; o.y *= decay; o.z *= decay; }
    const blend = (id, cur) => {
      const p = this.prev.get(id)?.p || cur, o = this.offsets.get(id) || { x: 0, y: 0, z: 0 };
      const jump = mag(sub(cur, p)) > 9;
      const q = jump ? 1 : a;
      return { x: p.x + (cur.x - p.x) * q + o.x, y: p.y + (cur.y - p.y) * q + o.y, z: p.z + (cur.z - p.z) * q + o.z };
    };
    const past = this.playReplay(dt);
    if (past) {
      const ball = { ...past.ball, hidden: !!this.replay.boom };
      this.view.update({ cars: past.cars, ball, pads: past.pads, me: this.you, replay: this.replay }, dt);
      this.audio.update(past.cars.find(c => c.id === this.you), NO_INPUT, dt);
      return;
    }
    const inputs = this.online ? { ...this.others, [this.you]: this.lastInput } : this.lastInputs || {};
    const cars = this.world.cars.map(c => ({ id: c.id, p: blend(c.id, c.p), q: c.q, v: c.v, boosting: c.boosting, drift: c.drift, ground: c.ground, boost: c.boost, steer: c.steer, demo: c.demo }));
    const ball = { ...this.world.ball, p: blend('ball', this.world.ball.p), hidden: this.world.ball.hidden || this.match.phase === 'goal' };
    this.view.update({ cars, ball, pads: this.world.pads, me: this.you, ballCam: this.ballCam }, dt);
    this.audio.update(cars.find(c => c.id === this.you), this.lastInput, dt, cars.filter(c => c.id !== this.you));
  }

  // rebuild the visuals after a graphics change
  reloadVisuals() {
    this.view.loadStadium(this.stadium);
    for (const p of this.players) this.view.addCar(p.id, p.loadout, p.team, p.name);
  }
  resetCar() {
    if (this.online || !this.match.opts.training) return;
    const c = this.match.car(this.you);
    Object.assign(c, { p: { x: c.p.x * .9, y: 1, z: c.p.z * .9 }, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, boost: 100 });
    if (this.match.opts.shooting) this.match.launchShot();
  }
  resetBall() {
    if (!this.match.opts.training) return;
    if (this.online) this.net.send({ t: 'match.resetBall' });
    else if (this.match.opts.shooting) this.match.launchShot();
    else this.match.resetBall();
  }
  buzz(p) { if (this.input?.settings?.haptics !== false) navigator.vibrate?.(p); }
  destroy() { this.audio.stopMatch(); this.view.clear(); }
}
