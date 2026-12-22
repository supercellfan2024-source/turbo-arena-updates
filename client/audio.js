// Audio, all synthesised with Web Audio (no sample files): music, engines, boost, impacts, crowd, UI.
// Signal path: every sound -> sfx/music bus -> (dry + short stadium reverb) -> compressor -> out.
import { rot, qConj } from '/shared/math.js';

const hz = n => 440 * 2 ** ((n - 69) / 12);

export class Audio_ {
  constructor(settings) { this.settings = settings; this.ctx = null; this.track = null; }

  start(ctx = null) {
    if (this.ctx) return this.ctx.resume?.();
    const c = this.ctx = ctx || new AudioContext();
    this.master = c.createGain(); this.music = c.createGain(); this.sfx = c.createGain(); this.voice = c.createGain();
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = .004; comp.release.value = .2;
    this.master.connect(comp); comp.connect(c.destination);
    // a short synthetic "stadium" reverb: decaying noise, darker as it fades
    const rl = (c.sampleRate * 1.6) | 0, ir = c.createBuffer(2, rl, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < rl; i++) { const k = 1 - i / rl; lp += ((Math.random() * 2 - 1) * k ** 2.6 - lp) * (.15 + .6 * (1 - k)); d[i] = lp * 3; } }
    this.verb = c.createConvolver(); this.verb.buffer = ir;
    this.verbIn = c.createGain(); this.verbIn.gain.value = .45; this.verbOut = c.createGain(); this.verbOut.gain.value = .5;
    this.verbIn.connect(this.verb); this.verb.connect(this.verbOut); this.verbOut.connect(this.master);
    for (const bus of [this.music, this.sfx, this.voice]) { bus.connect(this.master); bus.connect(this.verbIn); }
    const len = c.sampleRate * 2; this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applySettings();
    this.step = 0; this.next = c.currentTime;
    if (!ctx) this.timer = setInterval(() => this.schedule(), 40);
    if (this.pending) this.playMusic(this.pending);
  }
  applySettings() {
    if (!this.ctx) return;
    const s = this.settings;
    this.master.gain.value = s.volume; this.music.gain.value = this.ducked ? 0 : s.music * .45; this.sfx.gain.value = s.sfx; this.voice.gain.value = s.sfx;
  }
  playMusic(name) { this.pending = name; if (this.track !== name) { this.track = name; this.step = 0; } }

  // ---------- building blocks ----------
  tone(freq, dur, { type = 'sine', gain = .2, at = 0, slide = 0, out = this.sfx, cut = 0, attack = .008, detune = 0, pan = 0, vib = 0 } = {}) {
    const c = this.ctx; if (!c) return;
    const t = at || c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    if (vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 5.5; lg.gain.value = vib; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur + .05); }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    let node = o;
    if (cut) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; o.connect(f); node = f; }
    node.connect(g);
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(out); } else g.connect(out);
    o.start(t); o.stop(t + dur + .02);
  }
  noise(dur, { gain = .2, freq = 1000, q = 1, at = 0, out = this.sfx, type = 'bandpass', attack = .005, sweep = 0, pan = 0 } = {}) {
    const c = this.ctx; if (!c) return;
    const t = at || c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweep), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    s.connect(f); f.connect(g);
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(out); } else g.connect(out);
    s.start(t, Math.random()); s.stop(t + dur + .02);
  }
  // a vowel-ish "ooooh" from a crowd: sawtooth through two formant filters
  vowel(freq, dur, { at = 0, gain = .1, f1 = 600, f2 = 1000 } = {}) {
    const c = this.ctx; if (!c) return;
    const t = at || c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(freq, t); o.frequency.linearRampToValueAtTime(freq * 1.06, t + dur * .7);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + dur * .25); g.gain.linearRampToValueAtTime(0, t + dur);
    for (const f of [f1, f2]) { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 5; o.connect(b); b.connect(g); }
    g.connect(this.voice); o.start(t); o.stop(t + dur + .05);
  }

  duck(on) { this.ducked = !!on; if (this.music) this.music.gain.value = on ? 0 : this.settings.music * .45; } // radio playing: silence the built-in music
  // ---------- music ----------
  // menu: slow dreamy synthwave. match: driving four-on-the-floor. overtime: faster and tenser.
  schedule() {
    const c = this.ctx; if (!c || !this.track) return;
    const T = this.track, menu = T === 'menu', over = T === 'overtime';
    const bpm = menu ? 96 : over ? 148 : 128, s16 = 60 / bpm / 4;
    if (this.next < c.currentTime) this.next = c.currentTime + .05;
    const progs = { menu: [45, 41, 48, 43], match: [40, 36, 43, 38], overtime: [38, 38, 41, 36] };
    const prog = progs[T] || progs.match;
    while (this.next < c.currentTime + .18) {
      const s = this.step % 128, bar = (s / 16) | 0, b16 = s % 16, t = this.next, o = { out: this.music, at: t };
      const root = prog[bar % 4], section = bar >= 4 ? 1 : 0; // second half of the loop is bigger
      const beat = b16 % 4 === 0, offbeat = b16 % 8 === 4;
      if (menu) {
        if (b16 === 0) for (const n of [12, 15, 19, 22]) this.tone(hz(root + n), s16 * 15.5, { ...o, type: 'sawtooth', gain: .03, cut: 900 + bar * 60, attack: .6, detune: (n - 15) * 3 });
        if (b16 % 8 === 0) this.tone(hz(root - 12), s16 * 7, { ...o, type: 'sine', gain: .22, attack: .02 });
        if (b16 === 0 || b16 === 8) this.tone(95, .3, { ...o, slide: 38, gain: .3 });
        if (offbeat) this.noise(.2, { ...o, freq: 1700, gain: .06 });
        if (b16 % 2 === 0) this.noise(.03, { ...o, freq: 9000, gain: b16 % 4 === 2 ? .06 : .025, type: 'highpass' });
        const arp = [12, 19, 24, 22, 19, 15, 24, 19];
        if (b16 % 2 === 0 && (section || b16 % 4 === 0)) this.tone(hz(root + arp[(s / 2 | 0) % 8] + 12), s16 * 2.4, { ...o, type: 'triangle', gain: .045, cut: 3000, pan: Math.sin(s) * .4 });
      } else {
        const kickGain = over ? .62 : .55;
        if (beat) { this.tone(150, .2, { ...o, slide: 42, gain: kickGain }); this.noise(.025, { ...o, freq: 3000, gain: .2 }); }
        if (offbeat) { this.noise(.16, { ...o, freq: 1900, gain: .2, q: .7 }); this.tone(190, .09, { ...o, type: 'triangle', gain: .12, slide: 120 }); } // clap + snare body
        if (b16 % 2 === 0) this.noise(.03, { ...o, freq: 8500, gain: b16 % 4 === 2 ? .13 : .05, type: 'highpass' });
        if (section && b16 % 4 === 3) this.noise(.05, { ...o, freq: 9500, gain: .06, type: 'highpass' });
        // sidechained-feeling bass: sits between the kicks
        if (b16 % 4 !== 0) this.tone(hz(root + (b16 % 8 === 6 ? 12 : 0)), s16 * 1.6, { ...o, type: 'sawtooth', gain: over ? .17 : .15, cut: 650 });
        if (b16 === 0) for (const n of [12, 15, 19]) this.tone(hz(root + n), s16 * 15, { ...o, type: 'triangle', gain: .05, attack: .05 });
        const arp = [24, 27, 31, 36, 31, 27, 34, 31];
        if (bar > 1 && (b16 % 4 !== 1)) this.tone(hz(root + arp[(s % 16) % 8] + (section ? 12 : 0)), s16 * 1.5, { ...o, type: 'square', gain: .03, cut: 2800, pan: (b16 % 8 - 4) / 9 });
        if (section && b16 === 0 && bar % 2 === 0) this.tone(hz(root + 24), s16 * 14, { ...o, type: 'sawtooth', gain: .04, cut: 2200, attack: .3, vib: 6 }); // lead pad
        if (bar % 8 === 7 && b16 >= 12) this.noise(s16, { ...o, freq: 3000 + b16 * 300, gain: .08, type: 'highpass' }); // little riser into the loop
      }
      this.next += s16; this.step++;
    }
  }

  // ---------- match loops ----------
  startMatch() {
    this.stopMatch();
    const c = this.ctx; if (!c) return;
    const gain = (v = 0, out = this.sfx) => { const g = c.createGain(); g.gain.value = v; g.connect(out); return g; };
    const loop = (freq, q, out, type = 'bandpass') => { const s = c.createBufferSource(), f = c.createBiquadFilter(); s.buffer = this.noiseBuf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; s.connect(f); f.connect(out); s.start(); return { s, f }; };
    // own engine: electric turbine growl (two detuned saws + sub) with a rising whine
    const eg = gain(), ef = c.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 500; ef.Q.value = 2; ef.connect(eg);
    const osc = [['sawtooth', 1, -6], ['sawtooth', 1.005, 7], ['square', .5, 0], ['sine', .25, 0]].map(([type, m, dt]) => { const o = c.createOscillator(); o.type = type; o.frequency.value = 50 * m; o.detune.value = dt; o.connect(m < .3 ? eg : ef); o.start(); return { o, m }; });
    const whine = c.createOscillator(), wg = gain(); whine.type = 'sine'; whine.frequency.value = 400; whine.connect(wg); whine.start();
    const bg = gain(), dg = gain(), cg = gain(.05), rg = gain(), wind = gain();
    const nodes = [loop(650, .7, bg).s, loop(140, .8, rg, 'lowpass').s, loop(2600, 4, dg).s, loop(520, .5, cg).s, loop(900, .4, wind).s];
    // two voices for the nearest other cars, panned by where they are around you
    const others = [0, 1].map(() => {
      const g = gain(0, this.sfx), p = c.createStereoPanner ? c.createStereoPanner() : null, f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
      const o1 = c.createOscillator(), o2 = c.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = 60; o2.frequency.value = 30; o1.connect(f); o2.connect(f); o1.start(); o2.start();
      f.connect(g); if (p) { g.disconnect(); g.connect(p); p.connect(this.sfx); }
      return { g, p, f, o1, o2 };
    });
    const sq = { o: c.createOscillator(), g: gain() }; sq.o.type = 'triangle'; sq.o.frequency.value = 1700; sq.o.connect(sq.g); sq.o.start();
    this.live = { squeal: sq, eg, ef, osc, whine, wg, bg, dg, cg, rg, wind, others, on: false, nodes, hype: 0, rpm: 0, air: false, lastPad: 0 };
  }
  update(car, input, dt, others = []) {
    const L = this.live; if (!L || !car) return;
    const t = this.ctx.currentTime, speed = Math.hypot(car.v.x, car.v.y, car.v.z);
    const rpm = 46 + speed * 2.6 + (input.t > 0 ? 10 : 0);
    L.rpm += (rpm - L.rpm) * Math.min(1, dt * 8);
    for (const { o, m } of L.osc) o.frequency.setTargetAtTime(L.rpm * m, t, .05);
    L.ef.frequency.setTargetAtTime(300 + speed * 28 + (input.t ? 350 : 0), t, .08);
    L.eg.gain.setTargetAtTime(.045 + Math.abs(input.t) * .05, t, .08);
    L.whine.frequency.setTargetAtTime(380 + speed * 22, t, .06);
    L.wg.gain.setTargetAtTime(Math.min(.05, speed / 34 * .05), t, .1);
    L.bg.gain.setTargetAtTime(car.boosting ? .4 : 0, t, .03);
    L.rg.gain.setTargetAtTime(car.boosting ? .9 : 0, t, .05);
    if (car.boosting && !L.on) { this.noise(.45, { freq: 600, sweep: 3200, gain: .3, q: .6 }); this.tone(80, .45, { type: 'sawtooth', gain: .16, slide: 260, cut: 900 }); this.tone(55, .5, { gain: .3, slide: 40 }); }
    L.on = car.boosting;
    L.dg.gain.setTargetAtTime(car.drift && car.ground ? .2 : 0, t, .05);
    if (L.squeal) { L.squeal.o.frequency.setTargetAtTime(1500 + speed * 9 + Math.sin(t * 17) * 60, t, .05); L.squeal.g.gain.setTargetAtTime(car.drift && car.ground && speed > 12 ? .018 : 0, t, .06); }
    if (input.b && car.boost < 1 && !car.boosting && t - (L.clickAt || 0) > .25) { L.clickAt = t; this.click(); }
    L.wind.gain.setTargetAtTime(Math.min(.1, Math.max(0, speed - 20) / 30 * .1) * (car.ground ? .6 : 1), t, .15);
    L.hype = Math.max(0, L.hype - dt * .25);
    L.cg.gain.setTargetAtTime(.05 + L.hype * .45, t, .15);
    // other cars: nearest two, louder when close, panned left/right in your own car's frame
    const near = others.filter(o => !(o.demo > 0)).map(o => ({ o, d: Math.hypot(o.p.x - car.p.x, o.p.y - car.p.y, o.p.z - car.p.z) })).sort((a, b) => a.d - b.d);
    L.others.forEach((v, i) => {
      const n = near[i];
      if (!n || n.d > 70) { v.g.gain.setTargetAtTime(0, t, .1); return; }
      const sp = Math.hypot(n.o.v.x, n.o.v.y, n.o.v.z), rel = rot(qConj(car.q), { x: n.o.p.x - car.p.x, y: n.o.p.y - car.p.y, z: n.o.p.z - car.p.z });
      v.o1.frequency.setTargetAtTime(44 + sp * 2.4, t, .08); v.o2.frequency.setTargetAtTime(22 + sp * 1.2, t, .08);
      v.f.frequency.setTargetAtTime(250 + sp * 20, t, .1);
      v.g.gain.setTargetAtTime(Math.max(0, 1 - n.d / 70) ** 2 * .05, t, .1);
      if (v.p) v.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, rel.x / Math.max(6, n.d) * 1.4)), t, .1);
    });
  }
  stopMatch() {
    const L = this.live; if (!L) return;
    for (const n of L.nodes) n.stop(); L.squeal?.o.stop(); L.squeal?.g.disconnect(); for (const { o } of L.osc) o.stop(); L.whine.stop();
    for (const v of L.others) { v.o1.stop(); v.o2.stop(); v.g.disconnect(); }
    for (const g of [L.eg, L.bg, L.dg, L.cg, L.rg, L.wg, L.wind]) g.disconnect();
    this.live = null;
  }
  cheer(v) { if (this.live) this.live.hype = Math.max(this.live.hype, v); }

  // ---------- one-shots ----------
  ui() { this.tone(880, .06, { type: 'triangle', gain: .25 }); this.tone(1320, .08, { type: 'sine', gain: .14, at: this.ctx ? this.ctx.currentTime + .03 : 0 }); }
  hover() { this.tone(1500, .03, { type: 'sine', gain: .08 }); }
  back() { this.tone(520, .09, { type: 'triangle', gain: .25, slide: 340 }); }
  error() { this.tone(180, .16, { type: 'square', gain: .09, cut: 700 }); this.tone(150, .2, { type: 'square', gain: .09, cut: 700, at: this.ctx ? this.ctx.currentTime + .1 : 0 }); }
  coin() { const t = this.ctx?.currentTime || 0; [1318, 1760, 2093].forEach((f, i) => this.tone(f, .22, { type: 'triangle', gain: .1, at: t + i * .07 })); this.noise(.3, { freq: 7000, gain: .05, type: 'highpass', at: t + .1 }); }
  chat() { this.tone(700, .05, { type: 'sine', gain: .2, slide: 1000 }); }
  count(n = 3) { const f = n >= 3 ? 440 : n === 2 ? 494 : 554; this.tone(f, .22, { type: 'square', gain: .13, cut: 3000 }); this.tone(f / 2, .22, { type: 'sine', gain: .2 }); }
  go() { const t = this.ctx?.currentTime || 0; for (const f of [880, 1109, 1319]) this.tone(f, .6, { type: 'sawtooth', gain: .08, cut: 3500, at: t }); this.noise(.5, { freq: 1200, sweep: 6000, gain: .2, q: .4 }); this.tone(110, .4, { gain: .35, slide: 45 }); }
  overtime() { const t = this.ctx?.currentTime || 0; [0, .16, .32].forEach(d => { this.tone(330, .14, { type: 'square', gain: .1, at: t + d, cut: 2500 }); }); this.tone(660, .7, { type: 'sawtooth', gain: .08, at: t + .5, cut: 2500 }); this.cheer(.8); }
  // ball hit: layered thump + snap, pitched by power. Big hits get a bright "zing".
  buy() { const t = this.ctx?.currentTime || 0; [784, 988, 1319, 1568].forEach((f, i) => { this.tone(f, .3, { type: 'triangle', gain: .12, at: t + i * .07 }); this.tone(f * 2, .2, { gain: .03, at: t + i * .07 }); }); this.noise(.5, { freq: 7000, type: 'highpass', gain: .08, at: t + .1, attack: .1 }); }
  equip() { this.tone(660, .07, { type: 'triangle', gain: .2 }); this.tone(990, .1, { type: 'sine', gain: .15, at: (this.ctx?.currentTime || 0) + .06 }); this.noise(.06, { freq: 3500, gain: .08, type: 'highpass' }); }
  unlock() { const t = this.ctx?.currentTime || 0; [523, 659, 784, 1047].forEach((f, i) => this.tone(f, .5, { type: 'sawtooth', gain: .05, cut: 2500, at: t + i * .1 })); this.tone(1568, .8, { gain: .08, at: t + .45, vib: 5 }); }
  tick(final = false) { this.tone(final ? 1400 : 1000, .05, { type: 'square', gain: final ? .12 : .07, cut: 3500 }); if (final) this.tone(700, .08, { type: 'sine', gain: .1 }); }
  click() { this.tone(240, .03, { type: 'square', gain: .05, cut: 1200 }); this.noise(.02, { freq: 2500, gain: .06 }); }
  // a ball touch heard from where you are: quieter with distance, panned to its side
  hitAt(speed, ball, car) {
    if (!car) return this.hit(speed);
    const d = { x: ball.x - car.p.x, y: ball.y - car.p.y, z: ball.z - car.p.z }, dist = Math.hypot(d.x, d.y, d.z), rel = rot(qConj(car.q), d);
    this.hit(speed * Math.max(.25, 1 - dist / 140), Math.max(-.9, Math.min(.9, rel.x / Math.max(10, dist) * 1.5)));
  }
  hit(speed, pan = 0) {
    const g = Math.min(1, speed / 40);
    this.tone(210 - g * 60, .18 + g * .12, { slide: 48, gain: .22 + g * .5, pan });
    this.noise(.06, { freq: 3200, gain: .1 + g * .3, type: 'highpass', pan });
    this.noise(.12 + g * .25, { freq: 900, gain: .12 * g, q: .6, pan }); // body thump, rings longer on hard shots
    this.tone(1200 + g * 900, .09, { type: 'triangle', gain: .05 + g * .12, slide: 500 });
    if (speed > 30) { this.noise(.5, { freq: 3000, sweep: 800, gain: .12 * g, q: 3 }); this.tone(1800, .35, { type: 'sine', gain: .05, slide: 600 }); }
    this.cheer(g * .4);
  }
  bump(speed) { const g = Math.min(1, speed / 25); this.noise(.22, { freq: 380, q: .8, gain: .1 + g * .4 }); this.tone(85, .18, { type: 'square', gain: g * .2, slide: 38, cut: 600 }); }
  jump() { this.noise(.14, { freq: 700, sweep: 1800, gain: .4, attack: .03 }); this.tone(220, .1, { type: 'triangle', gain: .2, slide: 380 }); }
  flip() { this.noise(.35, { freq: 500, sweep: 2600, gain: .55, q: 1.5, attack: .05 }); this.tone(300, .3, { type: 'sawtooth', gain: .12, slide: 700, cut: 1500 }); }
  land(speed = 10) { const g = Math.min(1, speed / 24); this.tone(100, .12, { gain: .08 + g * .25, slide: 45 }); this.noise(.1, { freq: 500, gain: .04 + g * .18 }); }
  pad(big) { const t = this.ctx?.currentTime || 0; const f = big ? [523, 784, 1047] : [880, 1175]; f.forEach((x, i) => this.tone(x, big ? .3 : .15, { type: 'triangle', gain: big ? .11 : .07, at: t + i * .05 })); if (big) this.noise(.3, { freq: 800, sweep: 4500, gain: .1, q: .5 }); }
  demo() {
    this.noise(1.1, { freq: 300, type: 'lowpass', gain: .9 }); this.noise(.4, { freq: 2400, gain: .4 });
    this.tone(130, .7, { type: 'sawtooth', gain: .25, slide: 28, cut: 900 }); this.tone(60, .9, { gain: .6, slide: 25 });
    this.noise(1.2, { freq: 6000, sweep: 900, gain: .12, q: 2, at: (this.ctx?.currentTime || 0) + .08 });
  }
  save() { this.cheer(.6); this.noise(1.2, { freq: 900, gain: .18, attack: .15 }); this.vowel(220, .9, { gain: .09 }); }
  // near miss / shot on goal: the crowd gasps
  shot() { this.cheer(.35); this.vowel(190, .8, { gain: .16, f1: 500, f2: 900 }); this.vowel(240, .8, { gain: .12, f1: 650, f2: 1100, at: (this.ctx?.currentTime || 0) + .05 }); }
  // goal: horn chord, rising sweep, boom, crowd roar; each explosion style adds its own colour
  goal(style = 'classic') {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime;
    this.noise(1.8, { freq: 170, type: 'lowpass', gain: .8 });
    this.tone(70, 1.4, { gain: .7, slide: 30 });
    for (const [f, d] of [[233, 0], [294, .0], [349, 0], [466, 0], [587, .35], [698, .35]]) {
      this.tone(f, 1.7 - d, { type: 'sawtooth', gain: .075, cut: 1900, at: t + d, vib: 4, attack: .03 });
      this.tone(f * 1.005, 1.7 - d, { type: 'square', gain: .03, cut: 1500, at: t + d });
    }
    this.noise(1.1, { freq: 400, sweep: 5200, gain: .2, q: .8, attack: .6 });
    this.noise(4, { freq: 700, q: .4, gain: .35, attack: .5 });
    this.vowel(200, 1.5, { gain: .1, at: t + .2 }); this.vowel(260, 1.5, { gain: .08, at: t + .25, f1: 700, f2: 1200 });
    if (style === 'fireworks') for (let i = 0; i < 9; i++) { const d = .25 + i * .22; this.tone(900 + Math.random() * 500, .5, { slide: 200, gain: .05, at: t + d - .12 }); this.noise(.3, { freq: 3500, gain: .22, at: t + d, type: 'highpass' }); this.noise(.5, { freq: 900, gain: .25, at: t + d, type: 'lowpass' }); }
    else if (style === 'confetti') { for (let i = 0; i < 14; i++) this.noise(.05, { freq: 2200 + Math.random() * 3000, gain: .16, at: t + .1 + i * .05, q: 2 }); this.noise(1.6, { freq: 8000, gain: .08, type: 'highpass', at: t + .4, attack: .3 }); }
    else if (style === 'vortex') { this.noise(2.2, { freq: 300, sweep: 3400, gain: .25, q: 4, attack: .8 }); this.tone(120, 2, { type: 'sawtooth', gain: .12, slide: 900, cut: 1500, vib: 10 }); }
    else if (style === 'supernova') { this.tone(40, 2.4, { gain: .5, slide: 22 }); this.noise(.12, { freq: 5000, gain: .3, type: 'highpass' }); this.noise(2.6, { freq: 150, type: 'lowpass', gain: .5, at: t + .05 }); this.tone(1500, 1.4, { type: 'sine', gain: .06, slide: 4000, at: t + .05 }); }
    else if (style === 'meteor') { for (let i = 0; i < 7; i++) { const d = .1 + i * .16; this.noise(.5, { freq: 2800, sweep: 300, gain: .2, q: 2, at: t + d }); this.tone(90, .5, { gain: .35, slide: 30, at: t + d + .25 }); this.noise(.3, { freq: 200, type: 'lowpass', gain: .4, at: t + d + .27 }); } }
    else if (style === 'lightning') { for (let i = 0; i < 6; i++) { const d = i * .12 + .15; this.noise(.08, { freq: 6000, type: 'highpass', gain: .45, at: t + d }); this.noise(1.1, { freq: 120, type: 'lowpass', gain: .5, at: t + d + .08, attack: .02 }); this.tone(60, .9, { gain: .3, slide: 28, at: t + d + .1 }); } }
    else if (style === 'blackhole') { this.noise(1.2, { freq: 3000, sweep: 120, gain: .3, q: 3, attack: .1 }); this.tone(900, 1.1, { type: 'sine', gain: .12, slide: -800 }); this.tone(34, 2.6, { gain: .6, slide: 18, at: t + 1.1 }); this.noise(.25, { freq: 6000, type: 'highpass', gain: .35, at: t + 1.1 }); this.noise(2, { freq: 200, type: 'lowpass', gain: .5, at: t + 1.1 }); }
    else if (style === 'sakura') { [1047, 1319, 1568, 1976, 2349].forEach((f, i) => this.tone(f, 1.2, { type: 'sine', gain: .07, at: t + .1 + i * .12, vib: 5 })); for (let i = 0; i < 10; i++) this.noise(.25, { freq: 5000, gain: .05, type: 'highpass', at: t + .4 + i * .12, attack: .1 }); }
    else if (style === 'pixel') { [523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => this.tone(f, .09, { type: 'square', gain: .09, at: t + .05 + i * .07, cut: 4000 })); for (let i = 0; i < 12; i++) this.tone(400 + (i * 137) % 1200, .05, { type: 'square', gain: .05, at: t + .6 + i * .06 }); }
    this.cheer(1);
  }
  end(won) {
    const t = this.ctx?.currentTime || 0, notes = won ? [523, 659, 784, 1046, 1319] : [392, 349, 311, 262];
    notes.forEach((f, i) => { this.tone(f, won ? .6 : .7, { type: 'triangle', gain: .16, at: t + i * .15 }); if (won) this.tone(f * 2, .4, { type: 'sine', gain: .04, at: t + i * .15 }); });
    if (won) { this.noise(2, { freq: 900, gain: .2, attack: .4 }); this.vowel(230, 1.6, { gain: .08, at: t + .3 }); }
  }
}
