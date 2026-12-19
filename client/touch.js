// On-screen controls for phones and tablets (Android app and mobile browsers).
// Buttons feed input.touch, which Input.read() merges with keyboard and gamepad.
export const isTouch = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

export function initTouch(input, onPress, settings = {}) {
  if (!isTouch()) return;
  input.touch = { s: 0, t: 0, j: false, b: false, d: false, roll: 0 };
  const root = document.createElement('div'); root.id = 'touch'; root.hidden = true;
  const down = new Map(); // pointerId -> button definition
  const defs = [
    ['left', '◀', 'tl', t => (t.s = -1)], ['right', '▶', 'tr', t => (t.s = 1)],
    ['gas', 'GAS', 'gas', t => (t.t = 1)], ['brake', 'BRK', 'brk', t => (t.t = -1)],
    ['jump', 'JUMP', 'jmp', t => (t.j = true), () => { input.taps = Math.min(2, input.taps + 1); }],
    ['boost', 'BOOST', 'bst', t => (t.b = true)], ['drift', 'DRIFT', 'drf', t => (t.d = true)],
    ['rl', '⟲', 'rl', t => (t.roll = -1)], ['rr', '⟳', 'rr', t => (t.roll = 1)],
  ];
  const apply = () => {
    const t = input.touch; t.s = 0; t.t = 0; t.j = false; t.b = false; t.d = false; t.roll = 0;
    for (const d of down.values()) d[3](t);
  };
  for (const d of defs) {
    const el = document.createElement('div'); el.className = `tb ${d[2]}`; el.textContent = d[1];
    el.addEventListener('pointerdown', e => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch {} down.set(e.pointerId, d); el.classList.add('on'); d[4]?.(); apply(); if (settings.haptics !== false) navigator.vibrate?.(8); });
    const up = e => { down.delete(e.pointerId); if (![...down.values()].includes(d)) el.classList.remove('on'); apply(); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    root.append(el);
  }
  const small = [['⏸', 'pause', 'tp'], ['🎥', 'ballCam', 'tc'], ['💬', 'chat', 'tq']];
  let q = 0;
  for (const [txt, act, cls] of small) {
    const el = document.createElement('div'); el.className = `tb ${cls}`; el.textContent = txt;
    el.addEventListener('pointerdown', e => { e.preventDefault(); onPress(act === 'chat' ? `chat${(q++ % 4) + 1}` : act); });
    root.append(el);
  }
  root.addEventListener('contextmenu', e => e.preventDefault());
  document.body.append(root);
  // shown only while a match is running and not paused behind a menu
  setInterval(() => { const on = input.playing && !document.querySelector('#ui .panel, #ui .menu'); if (root.hidden === on) root.hidden = !on; if (!on) { down.clear(); apply(); root.querySelectorAll('.on').forEach(e => e.classList.remove('on')); } }, 250);
}
