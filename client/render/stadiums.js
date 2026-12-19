// Three stadium themes: field, physical walls and ceiling, goals, stands, crowd, screens, sky, ambience.
import * as THREE from 'three';
import { ARENA, TEAM_COLORS, HOOP, NET } from '/shared/constants.js';

const { halfW: W, halfL: L, height: H, rampR: R, cornerR: C, goalHalfW: GW, goalH: GH, goalD: GD } = ARENA;

const THEMES = {
  neon:   { sky: [0x05031a, 0x1d0b45], fog: 0x0d0628, grass: ['#0d2240', '#10294c'], line: '#4ff4ff', accent: 0xff2bd6, accent2: 0x22e8ff, sun: 0xbfd4ff, sunI: 1.6, hemi: [0x8c7bff, 0x180a2e], crowd: [0xff2bd6, 0x22e8ff, 0xffe14d, 0xffffff, 0x8a5bff], particle: 0x66eaff },
  sunset: { sky: [0xff9a4d, 0x35245f], fog: 0xc9714f, grass: ['#33702f', '#3b7f36'], line: '#fff3d6', accent: 0xffb13d, accent2: 0xff5e62, sun: 0xffb873, sunI: 2, hemi: [0xffd0a1, 0x4a2b38], crowd: [0xe63946, 0xf4a261, 0xffe8c2, 0x2a9d8f, 0x264653], particle: 0xffd59a },
  cyber:  { sky: [0x010806, 0x02140f], fog: 0x02120d, grass: ['#0b0f16', '#10161f'], line: '#39ff88', accent: 0x39ff88, accent2: 0x9d4dff, sun: 0xcfffe4, sunI: 1.4, hemi: [0x66ffc2, 0x120a22], crowd: [0x39ff88, 0x9d4dff, 0x00b3ff, 0xd0d7e2, 0x222a3a], particle: 0x57ffa0 },
};

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// rounded-rectangle outline with inward normals
function outline(seg = 14) {
  const pts = [];
  const corner = (cx, cz, a0) => { for (let i = 0; i <= seg; i++) { const a = a0 + i / seg * Math.PI / 2; pts.push([cx + Math.cos(a) * C, cz + Math.sin(a) * C, -Math.cos(a), -Math.sin(a)]); } };
  const endXs = [W - C, GW + 6, GW, GW / 2, 0, -GW / 2, -GW, -GW - 6, -(W - C)];
  corner(W - C, L - C, 0);
  for (const x of endXs.slice(1, -1)) pts.push([x, L, 0, -1]);
  corner(-(W - C), L - C, Math.PI / 2);
  for (let z = L - C - 8; z > -(L - C); z -= 8) pts.push([-W, z, 1, 0]);
  corner(-(W - C), -(L - C), Math.PI);
  for (const x of endXs.slice(1, -1).reverse()) pts.push([x, -L, 0, 1]);
  corner(W - C, -(L - C), Math.PI * 1.5);
  for (let z = -(L - C) + 8; z < L - C; z += 8) pts.push([W, z, -1, 0]);
  pts.push(pts[0]);
  return pts;
}
// vertical profile as [inset, height]
function profile() {
  const p = [];
  for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI / 2; p.push([R - R * Math.sin(a), R - R * Math.cos(a)]); }
  p.push([0, GH], [0, H - R]);
  for (let i = 1; i <= 8; i++) { const a = i / 8 * Math.PI / 2; p.push([R - R * Math.cos(a), H - R + R * Math.sin(a)]); }
  p.sort((a, b) => a[1] - b[1]);
  return p;
}

function walls(theme, sealed = false) {
  const out = outline(), prof = profile(), low = [], high = [], lines = [];
  const at = (o, p) => [o[0] + o[2] * p[0], p[1], o[1] + o[3] * p[0]];
  for (let i = 0; i < out.length - 1; i++) for (let j = 0; j < prof.length - 1; j++) {
    const a = at(out[i], prof[j]), b = at(out[i + 1], prof[j]), c = at(out[i + 1], prof[j + 1]), d = at(out[i], prof[j + 1]);
    const goalMouth = !sealed && Math.abs((out[i][0] + out[i + 1][0]) / 2) < GW && Math.abs(out[i][1]) === L && Math.abs(out[i + 1][1]) === L && prof[j + 1][1] <= GH + .01;
    if (!goalMouth) (prof[j + 1][1] <= R + .01 ? low : high).push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const g = new THREE.Group();
  const mesh = (v, m) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); geo.computeVertexNormals(); return new THREE.Mesh(geo, m); };
  const ramp = mesh(low, new THREE.MeshStandardMaterial({ color: new THREE.Color(theme.grass[0]).multiplyScalar(1.4), roughness: .7, metalness: .2, side: THREE.DoubleSide }));
  ramp.receiveShadow = true;
  g.add(ramp, mesh(high, new THREE.MeshBasicMaterial({ color: theme.accent2, transparent: true, opacity: .045, side: THREE.DoubleSide, depthWrite: false })));
  // neon contour lines and ribs make the glass walls and ceiling readable
  const tube = (pts, color, r) => {
    const curve = new THREE.CurvePath();
    for (let i = 0; i < pts.length - 1; i++) curve.add(new THREE.LineCurve3(new THREE.Vector3(...pts[i]), new THREE.Vector3(...pts[i + 1])));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 6, r, 5), new THREE.MeshBasicMaterial({ color })));
  };
  tube(out.map(o => at(o, [0, R])), theme.accent, .12);
  tube(out.map(o => at(o, [0, H - R])), theme.accent2, .12);
  tube(out.map(o => at(o, [R, H])), theme.accent, .1);
  for (let i = 0; i < out.length - 1; i += 4) {
    if (!sealed && Math.abs(out[i][0]) <= GW && Math.abs(out[i][1]) === L) continue;
    for (let j = 0; j < prof.length - 1; j++) lines.push(...at(out[i], prof[j]), ...at(out[i], prof[j + 1]));
  }
  for (let x = -36; x <= 36; x += 12) lines.push(x, H, -L + R, x, H, L - R);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: theme.accent2, transparent: true, opacity: .28 })));
  return g;
}

function floor(theme) {
  const S = 8;
  const tex = canvasTex(2 * W * S, (2 * L + 2 * GD) * S, (c, w, h) => {
    const base = c.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, theme.grass[0]); base.addColorStop(.5, theme.grass[1]); base.addColorStop(1, theme.grass[0]);
    c.fillStyle = base; c.fillRect(0, 0, w, h);
    // mowing stripes: alternating light/dark bands with soft edges and a slight diagonal sheen
    for (let i = 0; i < 20; i++) {
      const y = i * h / 20, g = c.createLinearGradient(0, y, 0, y + h / 20);
      const a = i % 2 ? .13 : 0;
      g.addColorStop(0, `rgba(255,255,255,${a * .4})`); g.addColorStop(.5, `rgba(255,255,255,${a})`); g.addColorStop(1, `rgba(255,255,255,${a * .4})`);
      c.fillStyle = g; c.fillRect(0, y, w, h / 20);
      c.fillStyle = `rgba(0,0,0,${i % 2 ? 0 : .08})`; c.fillRect(0, y, w, h / 20);
    }
    // grass grain at three scales
    for (const [n, sz, al] of [[26000, 1.5, .07], [9000, 3, .06], [900, 14, .035]]) for (let i = 0; i < n; i++) {
      const light = Math.random() < .5; c.fillStyle = light ? `rgba(255,255,255,${Math.random() * al})` : `rgba(0,0,0,${Math.random() * al * 1.4})`;
      c.fillRect(Math.random() * w, Math.random() * h, sz, sz * (1 + Math.random() * 2.5));
    }
    // worn patches in front of the goals and the kick-off spot
    for (const [x, y, r] of [[w / 2, h / 2, 9 * S], [w / 2, GD * S + R * S + 2 * S, 16 * S], [w / 2, h - GD * S - R * S - 2 * S, 16 * S]]) {
      const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(20,14,6,.16)'); g.addColorStop(1, 'rgba(20,14,6,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    c.strokeStyle = theme.line; c.lineWidth = 5; c.shadowColor = theme.line; c.shadowBlur = 14;
    const top = GD * S, len = 2 * L * S, mid = h / 2;
    c.strokeRect(R * S, top + R * S, w - 2 * R * S, len - 2 * R * S);
    c.beginPath(); c.moveTo(R * S, mid); c.lineTo(w - R * S, mid); c.stroke();
    c.beginPath(); c.arc(w / 2, mid, 16 * S, 0, 7); c.stroke();
    for (const [y, d] of [[top + R * S, 1], [top + len - R * S, -1]]) c.strokeRect(w / 2 - 22 * S, y, 44 * S, d * 18 * S);
    [TEAM_COLORS[1], TEAM_COLORS[0]].forEach((col, i) => {
      c.fillStyle = '#' + col.toString(16).padStart(6, '0'); c.globalAlpha = .35;
      c.fillRect(w / 2 - GW * S, i ? top + len - 2 * S : 0, 2 * GW * S, (GD + 2) * S); c.globalAlpha = 1;
    });
  });
  const shape = new THREE.Shape();
  outline().forEach((o, i) => shape[i ? 'lineTo' : 'moveTo'](o[0], -o[1]));
  const g = new THREE.ShapeGeometry(shape);
  const uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + W) / (2 * W), (p.getY(i) + L + GD) / (2 * L + 2 * GD));
  tex.anisotropy = 16; const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: .62, metalness: .06, envMapIntensity: .8 });
  const group = new THREE.Group();
  const main = new THREE.Mesh(g, mat);
  main.rotation.x = -Math.PI / 2; main.receiveShadow = true; group.add(main);
  for (const s of [-1, 1]) { // floor inside the goals
    const pg = new THREE.PlaneGeometry(2 * GW, GD);
    const m = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ color: TEAM_COLORS[s > 0 ? 1 : 0], roughness: .6 }));
    m.rotation.x = -Math.PI / 2; m.position.set(0, .01, s * (L + GD / 2)); m.receiveShadow = true; group.add(m);
  }
  return group;
}

function goals() {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const color = TEAM_COLORS[s > 0 ? 1 : 0];
    const frame = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.8 });
    const bar = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frame); m.position.set(x, y, z); g.add(m); };
    const z = s * L, back = s * (L + GD);
    for (const x of [-GW, GW]) { bar(.35, GH, .35, x, GH / 2, z); bar(.2, GH, .2, x, GH / 2, back); bar(.2, .2, GD, x, GH, s * (L + GD / 2)); }
    bar(2 * GW + .35, .35, .35, 0, GH, z); bar(2 * GW, .2, .2, 0, GH, back);
    const net = [];
    for (let x = -GW; x <= GW; x += 1) net.push(x, 0, back, x, GH, back, x, GH, z, x, GH, back);
    for (let y = 0; y <= GH; y += 1) net.push(-GW, y, back, GW, y, back, -GW, y, z, -GW, y, back, GW, y, z, GW, y, back);
    for (let d = 0; d <= GD; d += 1) { const q = s * (L + d); net.push(-GW, 0, q, -GW, GH, q, GW, 0, q, GW, GH, q, -GW, GH, q, GW, GH, q); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(net, 3));
    g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color, transparent: true, opacity: .5 })));
  }
  return g;
}

// ---- basketball: a ring on a backboard at each end ----
function hoops() {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const color = TEAM_COLORS[s > 0 ? 1 : 0], cz = s * HOOP.z, zb = cz + s * (HOOP.r + .9);
    const glow = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.8 });
    const put = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
    // backboard: glass with a glowing frame and the target square
    put(new THREE.BoxGeometry(2 * HOOP.boardW, HOOP.boardH + 2.5, HOOP.boardT), new THREE.MeshPhysicalMaterial({ color: 0xcfe9ff, transparent: true, opacity: .32, roughness: .1, metalness: .1 }), 0, HOOP.y - 1.5 + (HOOP.boardH + 2.5) / 2, zb);
    const top = HOOP.y - 1.5 + HOOP.boardH + 2.5, bot = HOOP.y - 1.5;
    put(new THREE.BoxGeometry(2 * HOOP.boardW + .5, .4, .8), glow, 0, top, zb); put(new THREE.BoxGeometry(2 * HOOP.boardW + .5, .4, .8), glow, 0, bot, zb);
    for (const x of [-HOOP.boardW, HOOP.boardW]) put(new THREE.BoxGeometry(.4, top - bot, .8), glow, x, (top + bot) / 2, zb);
    put(new THREE.BoxGeometry(6.4, .25, .3), glow, 0, HOOP.y + 3.8, zb - s * .4); put(new THREE.BoxGeometry(6.4, .25, .3), glow, 0, HOOP.y + .4, zb - s * .4);
    for (const x of [-3.2, 3.2]) put(new THREE.BoxGeometry(.25, 3.65, .3), glow, x, HOOP.y + 2.1, zb - s * .4);
    // support pole and arm
    put(new THREE.CylinderGeometry(.55, .75, HOOP.y + 3, 12), new THREE.MeshStandardMaterial({ color: 0x20232e, metalness: .7, roughness: .4 }), 0, (HOOP.y + 3) / 2 - .5, zb + s * 2.2);
    put(new THREE.BoxGeometry(.7, .7, 2.6), new THREE.MeshStandardMaterial({ color: 0x20232e, metalness: .7, roughness: .4 }), 0, HOOP.y + 1.2, zb + s * 1.1);
    // the rim, with a short arm to the board, and the net
    const rim = put(new THREE.TorusGeometry(HOOP.r, HOOP.tube, 10, 48), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff5a00, emissiveIntensity: 1.6 }), 0, HOOP.y, cz);
    rim.rotation.x = Math.PI / 2;
    put(new THREE.BoxGeometry(.7, .4, .9), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff5a00, emissiveIntensity: 1.2 }), 0, HOOP.y, zb - s * .4);
    const net = [], n = 20, depth = 5.5;
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, a2 = (i + 2) / n * Math.PI * 2; net.push(Math.cos(a) * HOOP.r, HOOP.y, cz + Math.sin(a) * HOOP.r, Math.cos(a2) * 2.6, HOOP.y - depth, cz + Math.sin(a2) * 2.6, Math.cos(a2) * HOOP.r, HOOP.y, cz + Math.sin(a2) * HOOP.r, Math.cos(a) * 2.6, HOOP.y - depth, cz + Math.sin(a) * 2.6); }
    for (let k = 1; k <= 4; k++) { const y = HOOP.y - depth * k / 5, r = HOOP.r + (2.6 - HOOP.r) * k / 5; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, a2 = (i + 1) / n * Math.PI * 2; net.push(Math.cos(a) * r, y, cz + Math.sin(a) * r, Math.cos(a2) * r, y, cz + Math.sin(a2) * r); } }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(net, 3));
    g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .75 })));
    // floor marking under each ring
    const mark = new THREE.Mesh(new THREE.RingGeometry(HOOP.r + 7, HOOP.r + 7.4, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .55, side: THREE.DoubleSide }));
    mark.rotation.x = -Math.PI / 2; mark.position.set(0, .06, cz); g.add(mark);
  }
  return g;
}

// ---- volleyball: a net across the middle of the pitch ----
function volleyNet() {
  const g = new THREE.Group(), c0 = TEAM_COLORS[0], c1 = TEAM_COLORS[1];
  const lines = [];
  for (let x = -W; x <= W; x += 2) lines.push(x, 0, 0, x, NET.h, 0);
  for (let y = 0; y <= NET.h; y += 1.4) lines.push(-W, y, 0, W, y, 0);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .8 })));
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, NET.h), new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: .1, side: THREE.DoubleSide, depthWrite: false }));
  sheet.position.set(0, NET.h / 2, 0); g.add(sheet);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(2 * W, .5, .5), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: .8 }));
  tape.position.set(0, NET.h, 0); g.add(tape);
  for (const [x, c] of [[-W + .3, c0], [W - .3, c1]]) { const post = new THREE.Mesh(new THREE.BoxGeometry(.6, NET.h + 1.2, .6), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6 })); post.position.set(x, (NET.h + 1.2) / 2, 0); g.add(post); }
  // team-coloured courts
  [[-1, c0], [1, c1]].forEach(([s, c]) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * W - 8, L - 6), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .07, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(0, .05, s * (L / 2 + 1)); g.add(m); });
  return g;
}

function standsAndCrowd(theme, time, density) {
  const g = new THREE.Group();
  const seats = [];
  const concrete = new THREE.MeshStandardMaterial({ color: 0x1b1d28, roughness: .9 });
  const rows = 10;
  for (let r = 0; r < rows; r++) {
    const off = 5 + r * 2.4, y = 1 + r * 1.7;
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(2.4, y, 2 * L - 14), concrete); side.position.set(s * (W + off), y / 2 - .2, 0); g.add(side);
      const end = new THREE.Mesh(new THREE.BoxGeometry(2 * W - 14, y, 2.4), concrete); end.position.set(0, y / 2 - .2, s * (L + GD + off)); g.add(end);
      for (let z = -L + 8; z <= L - 8; z += 2 / density) seats.push([s * (W + off), y, z + Math.random() * .4]);
      for (let x = -W + 8; x <= W - 8; x += 2 / density) seats.push([x + Math.random() * .4, y, s * (L + GD + off)]);
    }
  }
  const person = new THREE.CapsuleGeometry(.36, .7, 2, 6); person.translate(0, .7, 0);
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = time.t; sh.uniforms.uHype = time.hype;
    sh.vertexShader = 'uniform float uTime; uniform float uHype;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nfloat ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;\ntransformed.y += max(0.0, sin(uTime * (3.0 + uHype * 7.0) + ph)) * (0.12 + uHype * 0.9);');
  };
  const crowd = new THREE.InstancedMesh(person, mat, seats.length);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  seats.forEach((p, i) => { m.makeTranslation(...p); crowd.setMatrixAt(i, m); crowd.setColorAt(i, col.setHex(theme.crowd[(Math.random() * theme.crowd.length) | 0])); });
  crowd.frustumCulled = false;
  g.add(crowd);
  return g;
}

// ultra: real grass blades (or glowing circuit tufts) across the pitch
function turf(theme, time) {
  const blade = new THREE.ConeGeometry(.055, .22, 3); blade.translate(0, .11, 0);
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = time.t;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ntransformed.x += sin(uTime * 2.0 + instanceMatrix[3].x + instanceMatrix[3].z * 0.7) * position.y * 0.35;');
  };
  const N = 60000, mesh = new THREE.InstancedMesh(blade, mat, N), m = new THREE.Matrix4(), col = new THREE.Color();
  const base = [new THREE.Color(theme.grass[0]), new THREE.Color(theme.grass[1])];
  for (let i = 0; i < N; i++) {
    const x = (Math.random() * 2 - 1) * (W - R), z = (Math.random() * 2 - 1) * (L - R);
    m.makeRotationY(Math.random() * 7).setPosition(x, 0, z); mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.copy(base[Math.floor((z + L) / (L / 8)) & 1]).multiplyScalar(1.25 + Math.random() * .7));
  }
  mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}
// ultra: volumetric-looking floodlight shafts from the corners
function beams(theme) {
  const g = new THREE.Group();
  const mat = c => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { c: { value: new THREE.Color(c) } },
    vertexShader: 'varying float a; void main(){ a = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 c; varying float a; void main(){ gl_FragColor = vec4(c * a * a * 0.16, 1.0); }',
  });
  for (const sx of [-1, 1]) for (const sz of [-1, -.33, .33, 1]) {
    const geo = new THREE.ConeGeometry(11, 60, 20, 1, true); geo.translate(0, -30, 0);
    const beam = new THREE.Mesh(geo, mat(sz * sx > 0 ? theme.accent : theme.accent2));
    beam.position.set(sx * (W + 16), 48, sz * L * .85); beam.rotation.z = sx * -.75; beam.rotation.x = sz * -.2; g.add(beam);
  }
  return g;
}

export function buildStadium(name, { density = 1, shadows = 2048, ultra = false, rules = 'soccer' } = {}) {
  const theme = THEMES[name] || THEMES.neon;
  const group = new THREE.Group();
  const time = { t: { value: 0 }, hype: { value: 0 } };
  group.add(floor(theme), walls(theme, rules !== 'soccer'), standsAndCrowd(theme, time, density));
  if (rules === 'soccer') group.add(goals()); else group.add(rules === 'hoops' ? hoops() : volleyNet());

  const sunDir = new THREE.Vector3(name === 'sunset' ? -70 : 30, name === 'sunset' ? 40 : 80, 25).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { a: { value: new THREE.Color(theme.sky[0]) }, b: { value: new THREE.Color(theme.sky[1]) }, glow: { value: new THREE.Color(theme.accent) }, sun: { value: new THREE.Color(theme.sun) }, sd: { value: sunDir }, night: { value: name === 'sunset' ? 0 : 1 }, t: time.t },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 a; uniform vec3 b; uniform vec3 glow; uniform vec3 sun; uniform vec3 sd; uniform float night; uniform float t; varying vec3 d;
      float hash(vec3 p){ p = fract(p * 0.3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash(vec3(i,1.0)), hash(vec3(i+vec2(1,0),1.0)), f.x), mix(hash(vec3(i+vec2(0,1),1.0)), hash(vec3(i+vec2(1,1),1.0)), f.x), f.y); }
      void main(){
        float h = max(d.y, 0.0);
        vec3 c = mix(a, b, smoothstep(0.0, 0.6, h));
        c += glow * 0.35 * exp(-h * 9.0);                                   // horizon glow
        float sdot = max(dot(normalize(d), normalize(sd)), 0.0);
        c += sun * (pow(sdot, 900.0) * 3.0 + pow(sdot, 14.0) * 0.28);        // sun disc + halo
        if (night > .5) { vec3 g = floor(d * 420.0); float s = step(0.9972, hash(g)); c += vec3(s) * (0.5 + 0.5 * sin(t * 2.0 + hash(g + 3.0) * 30.0)) * smoothstep(0.08, 0.4, d.y); }
        vec2 cp = d.xz / (d.y + 0.35) * 2.2 + vec2(t * 0.01, 0.0);
        float cl = smoothstep(0.52, 0.85, noise(cp) * 0.6 + noise(cp * 2.3) * 0.3 + noise(cp * 5.0) * 0.1) * smoothstep(0.02, 0.3, d.y);
        c = mix(c, mix(c, glow + sun * 0.4, 0.5) + 0.05, cl * 0.35);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  group.add(sky);

  const hemi = new THREE.HemisphereLight(theme.hemi[0], theme.hemi[1], 1.3);
  const sun = new THREE.DirectionalLight(theme.sun, theme.sunI);
  sun.position.set(name === 'sunset' ? -70 : 30, name === 'sunset' ? 40 : 80, 25);
  sun.castShadow = shadows > 0; sun.shadow.mapSize.set(shadows || 512, shadows || 512);
  Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 100, bottom: -100, near: 1, far: 300 });
  sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
  const lamps = [[-1, -1], [1, 1]].map(([sx, sz], i) => {
    const l = new THREE.PointLight(i ? theme.accent : theme.accent2, 900, 130, 1.7); l.position.set(sx * 36, 24, sz * 45); group.add(l); return l;
  });
  group.add(hemi, sun);
  // soft light shafts from the roof (cheap additive cones, fading to nothing at the floor)
  const beams = [];
  if (shadows > 0 || density > .5) for (const [sx, sz, col] of [[-1, -1, theme.accent2], [1, -1, theme.accent], [-1, 1, theme.accent], [1, 1, theme.accent2]]) {
    const hgt = H - 2, geo = new THREE.CylinderGeometry(1.2, 15, hgt, 24, 1, true); geo.translate(0, -hgt / 2, 0);
    const cols = []; const pos = geo.attributes.position; for (let i = 0; i < pos.count; i++) { const k = 1 + pos.getY(i) / hgt; cols.push(k, k, k); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, vertexColors: true, transparent: true, opacity: .07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    m.position.set(sx * W * .62, H - 1, sz * L * .5); m.rotation.set(sz * .16, 0, -sx * .12); m.renderOrder = 2; beams.push(m); group.add(m);
  }

  // giant screens: ForgeGUI artwork (when reachable) with the live score on top
  const art = new Image(); art.crossOrigin = 'anonymous';
  const screenCanvas = document.createElement('canvas'); screenCanvas.width = 768; screenCanvas.height = 432;
  const screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace;
  let info = { score: [0, 0], clock: '', banner: '' };
  const paint = () => {
    const c = screenCanvas.getContext('2d');
    const grad = c.createLinearGradient(0, 0, 768, 432);
    grad.addColorStop(0, '#' + theme.accent.toString(16).padStart(6, '0')); grad.addColorStop(1, '#0a0a20');
    c.fillStyle = grad; c.fillRect(0, 0, 768, 432);
    if (art.complete && art.naturalWidth) c.drawImage(art, 0, 0, 768, 432);
    c.fillStyle = 'rgba(0,0,12,.65)'; c.fillRect(0, 290, 768, 142);
    c.textAlign = 'center'; c.font = '900 92px system-ui';
    c.fillStyle = '#4aa8ff'; c.fillText(info.score[0], 150, 392);
    c.fillStyle = '#ff9a3d'; c.fillText(info.score[1], 618, 392);
    c.fillStyle = '#fff'; c.font = '900 58px system-ui'; c.fillText(info.banner || info.clock || 'TURBO ARENA', 384, 380);
    screenTex.needsUpdate = true;
  };
  art.onload = paint; art.src = `/forgegui/${name}`; paint();
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, color: 0xbbbbbb });
  for (const [x, z, ry, w] of [[0, L + GD + 34, Math.PI, 52], [0, -(L + GD + 34), 0, 52], [W + 34, 0, -Math.PI / 2, 52], [-(W + 34), 0, Math.PI / 2, 52]]) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 9 / 16), screenMat); s.position.set(x, 36, z); s.rotation.y = ry; group.add(s);
  }

  // theme scenery
  const spinners = [];
  const glowBox = (w, h, d, color, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color })); m.position.set(x, y, z); group.add(m); return m; };
  const rnd = (a, b) => a + Math.random() * (b - a);
  if (name === 'sunset') {
    const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(36, 40), new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false }));
    sunDisc.position.set(-340, 45, 60); sunDisc.lookAt(0, 20, 0); group.add(sunDisc);
    const rock = new THREE.MeshLambertMaterial({ color: 0x5a3045 });
    for (let i = 0; i < 46; i++) { const a = i / 46 * Math.PI * 2, h = rnd(20, 60); const m = new THREE.Mesh(new THREE.ConeGeometry(rnd(20, 40), h, 5), rock); m.position.set(Math.cos(a) * rnd(230, 300), h / 2 - 4, Math.sin(a) * rnd(230, 300)); group.add(m); }
    const stone = new THREE.MeshStandardMaterial({ color: 0xc98b5e, roughness: .8 });
    for (let z = -L; z <= L; z += 28) for (const s of [-1, 1]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(10, 1, 8, 24, Math.PI), stone); arch.position.set(s * (W + 27), 14, z); arch.rotation.y = Math.PI / 2; group.add(arch);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 16, 10), stone); col.position.set(s * (W + 27), 8, z + 10); group.add(col);
    }
  } else {
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2, d = rnd(210, 340), h = rnd(20, name === 'cyber' ? 110 : 75), x = Math.cos(a) * d, z = Math.sin(a) * d, w = rnd(9, 20);
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshLambertMaterial({ color: 0x120d2c })); b.position.set(x, h / 2, z); group.add(b);
      for (let y = 6; y < h; y += rnd(8, 18)) glowBox(w + .3, .7, w + .3, Math.random() < .5 ? theme.accent : theme.accent2, x, y, z);
    }
  }
  if (name === 'neon') for (const s of [-1, 1]) for (let z = -L; z <= L; z += 22) spinners.push({ m: glowBox(.8, 34, .8, z % 44 ? theme.accent : theme.accent2, s * (W + 27), 17, z), sway: s * rnd(.5, 1) });
  if (name === 'cyber') {
    const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(180, 3), new THREE.MeshBasicMaterial({ color: theme.accent, wireframe: true, transparent: true, opacity: .13 })); group.add(dome);
    spinners.push({ m: dome, spin: .02 });
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(95 + i * 12, .6, 6, 100), new THREE.MeshBasicMaterial({ color: i % 2 ? theme.accent : theme.accent2 }));
      ring.position.y = 55 + i * 9; ring.rotation.x = Math.PI / 2; group.add(ring); spinners.push({ m: ring, wobble: i + 1 });
    }
  }

  const N = ultra ? 2200 : 700, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) pos.set([rnd(-W - 20, W + 20), rnd(1, 55), rnd(-L - 20, L + 20)], i * 3);
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dot = canvasTex(32, 32, c => { c.fillStyle = '#fff'; c.beginPath(); c.arc(16, 16, 14, 0, 7); c.fill(); });
  const motes = new THREE.Points(pg, new THREE.PointsMaterial({ map: dot, alphaTest: .4, color: theme.particle, size: name === 'cyber' ? .16 : .3, transparent: true, opacity: .7, depthWrite: false }));
  group.add(motes);

  if (ultra) {
    group.add(turf(theme, time), beams(theme));
    group.traverse(o => { if (o.material?.map && o.material.roughness > .7) { o.material.roughness = .42; o.material.metalness = .18; } });
  }

  let lastKey = '';
  return {
    group, theme, fog: theme.fog,
    setInfo(score, clock, banner) { const k = `${score}|${clock}|${banner}`; if (k !== lastKey) { lastKey = k; info = { score, clock, banner }; paint(); } },
    cheer(v = 1) { time.hype.value = Math.max(time.hype.value, v); },
    update(dt) {
      time.t.value += dt; time.hype.value = Math.max(0, time.hype.value - dt * .3);
      beams.forEach((m, i) => { m.material.opacity = .055 + .03 * Math.sin(time.t.value * 1.3 + i * 1.7) + time.hype.value * .05; });
      const t = time.t.value;
      lamps.forEach((l, i) => { l.intensity = 320 + Math.sin(t * 2 + i * 3) * 120 + time.hype.value * 2500; });
      for (const s of spinners) {
        if (s.spin) s.m.rotation.y += s.spin * dt;
        if (s.sway) s.m.rotation.z = Math.sin(t * .7 + s.sway * 5) * .25 * s.sway;
        if (s.wobble) s.m.rotation.x = Math.PI / 2 + Math.sin(t * .3 * s.wobble) * .08;
      }
      const vy = name === 'cyber' ? -18 : name === 'neon' ? .8 : .3;
      for (let i = 0; i < N; i++) { let y = pos[i * 3 + 1] + vy * dt; if (y > 45) y = 1; if (y < 0) y = 45; pos[i * 3 + 1] = y; }
      pg.attributes.position.needsUpdate = true;
    },
  };
}
