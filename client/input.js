// Keyboard (rebindable) and gamepad input, merged into one action state.
export const DEFAULT_BINDS = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  jump: ['Space'], boost: ['ShiftLeft', 'ShiftRight'], drift: ['ControlLeft', 'KeyX'], rollLeft: ['KeyQ'], rollRight: ['KeyE'],
  ballCam: ['KeyC'], reset: ['KeyR'], resetBall: ['KeyT'], pause: ['Escape'],
  scoreboard: ['Tab'], chat1: ['Digit1'], chat2: ['Digit2'], chat3: ['Digit3'], chat4: ['Digit4'], say: ['Enter'],
};
export const LABELS = { forward: 'Accelerate', back: 'Brake / Reverse', left: 'Steer left', right: 'Steer right', jump: 'Jump', boost: 'Boost', drift: 'Drift / air roll', rollLeft: 'Roll left', rollRight: 'Roll right', ballCam: 'Ball camera', reset: 'Reset car (training)', resetBall: 'Reset ball (training)', pause: 'Pause', scoreboard: 'Scoreboard (hold)', chat1: 'Chat: Nice shot!', chat2: 'Chat: Great save!', chat3: 'Chat: I got it!', chat4: 'Chat: Sorry!', say: 'Write a message' };

export class Input {
  constructor(settings, onPress) {
    this.settings = settings; this.held = new Set(); this.padPrev = []; this.onPress = onPress;
    this.capturing = null; this.playing = false; this.taps = 0; this.jumpPrev = false;
    addEventListener('keydown', e => {
      if (this.capturing) { e.preventDefault(); const f = this.capturing; this.capturing = null; return f(e.code); }
      if (e.target.tagName === 'INPUT' && e.code !== 'Escape') return;
      if (e.target.tagName === 'BUTTON' && e.target.closest?.('#radio')) e.target.blur(); // a focused radio button must not eat Space/Enter
      if (this.playing) e.preventDefault();
      if (!e.repeat) for (const [a, keys] of Object.entries(this.settings.binds)) if (keys.includes(e.code.replace(/^Numpad(?=\d|Enter)(Enter)?/, (m, enter) => enter || 'Digit'))) this.onPress(a);
      if (!e.repeat && this.settings.binds.jump.includes(e.code)) this.taps = Math.min(2, this.taps + 1);
      this.held.add(e.code);
    });
    addEventListener('keyup', e => this.held.delete(e.code));
    // mouse buttons are bindable too: Mouse0 left, Mouse1 middle, Mouse2 right, Mouse3/4 side buttons
    addEventListener('mousedown', e => {
      const code = 'Mouse' + e.button;
      if (this.capturing) { e.preventDefault(); const f = this.capturing; this.capturing = null; return f(code); }
      if (!this.playing || e.target.closest?.('button, input, a, select, #radio')) return;
      e.preventDefault();
      for (const [a, keys] of Object.entries(this.settings.binds)) if (keys.includes(code)) this.onPress(a);
      if (this.settings.binds.jump.includes(code)) this.taps = Math.min(2, this.taps + 1);
      this.held.add(code);
    });
    addEventListener('mouseup', e => this.held.delete('Mouse' + e.button));
    addEventListener('contextmenu', e => { if (this.playing || this.capturing) e.preventDefault(); });
    addEventListener('blur', () => this.held.clear());
  }
  down(a) { return this.settings.binds[a].some(k => this.held.has(k)); }
  pad() { return [...(navigator.getGamepads?.() || [])].find(g => g && g.connected); }
  // polled once per frame for one-shot gamepad buttons
  poll() {
    const g = this.pad();
    if (!g) return;
    for (const [i, a] of [[9, 'pause'], [3, 'ballCam'], [8, 'reset'], [12, 'resetBall'], [14, 'chat1'], [13, 'chat2'], [15, 'chat3']]) {
      const on = !!g.buttons[i]?.pressed;
      if (on && !this.padPrev[i]) this.onPress(a);
      this.padPrev[i] = on;
    }
  }
  read() {
    const b = a => (this.down(a) ? 1 : 0);
    const i = { t: b('forward') - b('back'), s: b('right') - b('left'), roll: b('rollRight') - b('rollLeft'), j: !!b('jump'), b: !!b('boost'), d: !!b('drift') };
    const tc = this.touch;
    if (tc) { i.s ||= tc.s; i.t ||= tc.t; i.roll ||= tc.roll; i.j ||= tc.j; i.b ||= tc.b; i.d ||= tc.d; }
    const g = this.pad();
    if (g) {
      const dz = v => (Math.abs(v) < .15 ? 0 : v);
      const trig = (g.buttons[7]?.value || 0) - (g.buttons[6]?.value || 0);
      const stickY = -dz(g.axes[1] || 0);
      i.s ||= dz(g.axes[0] || 0); i.t ||= trig || stickY;
      i.j ||= !!g.buttons[0]?.pressed; i.b ||= !!g.buttons[1]?.pressed; i.d ||= !!g.buttons[2]?.pressed;
      i.roll ||= (g.buttons[5]?.pressed ? 1 : 0) - (g.buttons[4]?.pressed ? 1 : 0);
    }
    // a press shorter than one frame is still delivered, as its own press after a release
    if (this.taps > 0) {
      if (!this.jumpPrev) { i.j = true; this.taps--; } else i.j = false;
    }
    this.jumpPrev = i.j;
    return i;
  }
}
