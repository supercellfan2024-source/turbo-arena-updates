// Five original vehicle designs built from geometry (paint = clearcoat PBR, glass, lights, wheels).
import * as THREE from 'three';

const mat = {
  glass: new THREE.MeshPhysicalMaterial({ color: 0x10304d, metalness: 0.75, roughness: 0.06, clearcoat: 1, envMapIntensity: 1.6 }),
  slat: new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: 0.9, roughness: 0.3 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x14161b, metalness: 0.6, roughness: 0.45 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.92 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xdfe6ee, metalness: 1, roughness: 0.18 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xe9eef5, metalness: 0.55, roughness: 0.3, emissive: 0x2a313b }),
  well: new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.8 }),
  head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xcfe8ff, emissiveIntensity: 2.5 }),
  tail: new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2030, emissiveIntensity: 2 }),
};

// side profiles as [z, y] points; z forward
const DESIGNS = {
  vanguard: { body: [[-1.75,-.25],[1.6,-.28],[1.85,-.08],[1.2,.14],[.35,.2],[-1.0,.26],[-1.75,.2]], cab: [[-1.0,.22],[-.55,.55],[.1,.55],[.75,.18]], w: 1.45, cw: 1.05, wing: .52, fin: false, r: .36, taper: 0.3 },
  comet:    { body: [[-1.6,-.25],[1.5,-.28],[1.9,-.14],[1.5,.0],[.5,.14],[-.6,.2],[-1.7,.34]], cab: [[-.9,.18],[-.4,.5],[.2,.46],[.9,.1]], w: 1.3, cw: .85, wing: 0, fin: true, r: .37, taper: 0.45 },
  bulwark:  { body: [[-1.75,-.25],[1.7,-.25],[1.8,.22],[1.0,.28],[-1.75,.3]], cab: [[-1.2,.28],[-1.05,.72],[.35,.72],[.8,.28]], w: 1.55, cw: 1.35, wing: 0, fin: false, r: .43, taper: 0.08 },
  viper:    { body: [[-1.7,-.22],[1.7,-.3],[1.92,-.2],[.7,.05],[-.3,.2],[-1.7,.22]], cab: [[-.95,.18],[-.6,.42],[-.05,.42],[.55,.1]], w: 1.35, cw: .75, wing: .62, fin: false, r: .35, taper: 0.42 },
  stiletto: { body: [[-1.72,-.25],[1.68,-.3],[1.95,-.22],[.95,.02],[-.15,.17],[-1.2,.3],[-1.74,.25]], cab: [[-1.05,.22],[-.45,.49],[-.05,.47],[.8,.08]], w: 1.58, cw: .98, wing: 0, fin: false, r: .37, taper: .34, round: 5 },
  volt:     { body: [[-1.74,-.22],[1.62,-.28],[1.9,-.06],[1.35,.16],[.45,.22],[-.8,.3],[-1.76,.16]], cab: [[-1.3,.24],[-.55,.66],[.1,.62],[1.05,.16]], w: 1.46, cw: 1.08, wing: 0, fin: false, r: .39, taper: .3, round: 2.8 },
  monarch:  { body: [[-1.74,-.24],[1.64,-.28],[1.9,-.1],[1.62,.14],[.7,.26],[-.5,.28],[-1.76,.3]], cab: [[-.95,.26],[-.4,.6],[.15,.56],[.85,.2]], w: 1.6, cw: 1.0, wing: .46, fin: false, r: .39, taper: .24, round: 2.6 },
  phantom:  { body: [[-1.78,-.24],[1.7,-.3],[2.0,-.24],[1.1,-.0],[-.2,.12],[-1.2,.2],[-1.8,.18]], cab: [[-1.0,.17],[-.4,.4],[.25,.38],[.95,.02]], w: 1.52, cw: .86, wing: 0, fin: false, r: .37, taper: .5 },
  apex:     { body: [[-1.78,-.26],[1.72,-.3],[1.94,-.2],[1.2,.06],[.3,.16],[-1.1,.27],[-1.8,.2]], cab: [[-.95,.2],[-.45,.5],[.12,.5],[.85,.1]], w: 1.62, cw: 1.0, wing: .66, fin: false, r: .38, taper: .3, round: 3 },
  reaper:   { body: [[-1.75,-.24],[1.74,-.28],[1.98,-.12],[1.7,.2],[.8,.3],[-.6,.3],[-1.76,.3]], cab: [[-1.1,.3],[-.7,.62],[-.1,.62],[.5,.3]], w: 1.5, cw: .98, wing: 0, fin: false, r: .4, taper: .16, round: 2.4 },
  tronic:   { body: [[-1.74,-.24],[1.7,-.26],[1.86,.02],[1.6,.26],[-.2,.3],[-1.74,.32]], cab: [[-1.2,.3],[-.6,.66],[.5,.66],[1.1,.28]], w: 1.46, cw: 1.2, wing: 0, fin: false, r: .42, taper: .05 },
  aurora:   { body: [[-1.78,-.2],[1.7,-.26],[1.94,-.12],[1.4,.1],[.2,.2],[-1.3,.26],[-1.8,.12]], cab: [[-1.2,.2],[-.6,.58],[.35,.56],[1.1,.1]], w: 1.44, cw: 1.0, wing: 0, fin: false, r: .37, taper: .36, round: 3.4 },
  nomad:    { body: [[-1.7,-.22],[1.55,-.22],[1.8,.02],[1.55,.24],[.6,.28],[-1.7,.22]], cab: [[-.75,.24],[-.45,.66],[.25,.66],[.65,.26]], w: 1.3, cw: 1.1, wing: .7, fin: false, r: .45, taper: 0.18 },
};

// top and bottom of a side profile at position z
function span(points, z) {
  let lo = Infinity, hi = -Infinity;
  points.forEach(([az, ay], i) => {
    const [bz, by] = points[(i + 1) % points.length];
    if (z < Math.min(az, bz) || z > Math.max(az, bz)) return;
    for (const y of az === bz ? [ay, by] : [ay + (by - ay) * (z - az) / (bz - az)]) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
  });
  return [lo, hi];
}

// A smooth shell: rounded cross-sections lofted along a side profile. half(z, v) is the half width,
// v running from -1 (floor) to 1 (roof), so each design can taper its nose and tuck in its sides.
function loft(points, half, material, round = 3.4) {
  const zs = points.map(p => p[0]), z0 = Math.min(...zs), z1 = Math.max(...zs), N = 56, M = 40;
  const pos = [], index = [], ring = M + 1;
  for (let i = 0; i <= N; i++) {
    const z = z0 + (z1 - z0) * (.5 - .5 * Math.cos(Math.PI * i / N)); // denser at both ends
    let [lo, hi] = span(points, Math.min(z1 - 1e-4, Math.max(z0 + 1e-4, z)));
    const end = Math.max(0, Math.min(1, Math.min(z - z0, z1 - z) / .22)), soft = .55 + .45 * Math.sqrt(1 - (1 - end) ** 2); // rounded ends
    const mid = (lo + hi) / 2, h = Math.max(.02, (hi - lo) / 2) * soft;
    for (let j = 0; j <= M; j++) {
      const a = j / M * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const ux = Math.sign(c) * Math.abs(c) ** (2 / round), uy = Math.sign(sn) * Math.abs(sn) ** (2 / round);
      pos.push(ux * half(z, uy) * soft, mid + uy * h, z);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const p = i * ring + j, q = p + ring;
    index.push(p, p + 1, q, p + 1, q + 1, q);
  }
  for (const [row, front] of [[0, false], [N, true]]) { // end caps with their own vertices, for a crisp edge
    const start = pos.length / 3;
    pos.push(...pos.slice(row * ring * 3, (row + 1) * ring * 3));
    let cy = 0; for (let j = 0; j < M; j++) cy += pos[(row * ring + j) * 3 + 1] / M;
    pos.push(0, cy, pos[row * ring * 3 + 2]);
    const centre = pos.length / 3 - 1;
    for (let j = 0; j < M; j++) front ? index.push(centre, start + j, start + j + 1) : index.push(centre, start + j + 1, start + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// curved wheel arch
function arch(r, material, side) {
  // a fat rounded tube bent over the wheel: reads as a smooth fender from every angle
  const g = new THREE.TorusGeometry(r + .1, .13, 12, 40, Math.PI - .24);
  g.rotateZ(.12); g.scale(1, 1, 1.5); g.rotateY(-Math.PI / 2); g.translate(side * .9, 0, 0);
  return new THREE.Mesh(g, material);
}

// position is baked into the geometry so decals can be painted in car space
const box = (w, h, d, m, x, y, z) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(x, y, z), m);

// decals are drawn by the paint shader, so they wrap correctly on every body
const DECAL_GLSL = {
  stripes: ['step(abs(abs(p.x) - 0.22), 0.11)', 'vec3(0.95)'],
  checker: ['step(0.5, mod(floor(p.x * 3.3) + floor(p.z * 3.3), 2.0)) * step(p.z, -0.2)', 'vec3(0.02)'],
  camo: ['step(0.15, sin(p.x * 5.1 + sin(p.z * 3.7)) * sin(p.z * 4.3 + sin(p.y * 6.0 + p.x * 2.0)))', 'diffuseColor.rgb * 0.35'],
  flames: ['smoothstep(-0.1, 0.0, p.z - 0.55 + 0.45 * abs(sin(p.x * 9.0 + p.y * 7.0)) + 0.2 * sin(p.x * 23.0))', 'mix(vec3(1.0, 0.75, 0.02), vec3(0.85, 0.03, 0.0), clamp((p.z - 0.2) * 0.8, 0.0, 1.0))'],
  tiger: ['step(0.35, sin(p.z * 9.0 + sin(p.y * 9.0 + p.x * 3.0) * 1.7)) * step(abs(sin(p.x * 2.6 + p.z * 1.3)), 0.82)', 'vec3(0.03)'],
  stars: ['step(0.9, fract(sin(dot(floor(p * 7.0), vec3(41.3, 17.7, 63.1))) * 9631.17))', 'vec3(1.0, 0.95, 0.7)'],
  split: ['step(p.y, -0.02 + p.z * 0.06)', 'vec3(0.04)'],
  bolt: ['step(abs(p.y + p.x * 0.3 - 0.12 * (abs(fract(p.z * 1.6) - 0.5) * 4.0 - 1.0)), 0.09)', 'vec3(1.0, 0.85, 0.05)'],
  circuit: ['max(step(0.9, fract(p.x * 4.0)) * step(0.4, fract(p.z * 1.7)), step(0.9, fract(p.z * 3.0 + floor(p.x * 4.0) * 0.37)))', 'vec3(0.1, 1.0, 0.6)'],
  hex: ['step(0.78, abs(sin(p.x * 14.0) * sin(p.z * 8.0 + p.x * 7.0) + cos(p.z * 14.0 + p.y * 3.0) * 0.5))', 'mix(diffuseColor.rgb, vec3(0.0), 0.65)'],
  waves: ['step(0.0, sin(p.z * 10.0 + sin(p.x * 6.0) * 1.2) - 0.5)', 'mix(diffuseColor.rgb, vec3(0.7, 0.95, 1.0), 0.8)'],
  scales: ['step(0.55, abs(sin(p.z * 18.0 + step(0.5, fract(p.x * 4.5)) * 1.6)) * abs(sin(p.x * 18.0)))', 'mix(diffuseColor.rgb, vec3(0.02, 0.25, 0.12), 0.75)'],
  zebra: ['step(0.0, sin(p.z * 13.0 + p.x * 6.0 + sin(p.y * 9.0) * 1.3))', 'vec3(0.96)'],
  hazard: ['step(0.5, fract((p.z + p.x) * 3.2)) * step(p.z, 0.4)', 'vec3(1.0, 0.8, 0.0)'],
  galaxy: ['1.0', 'mix(vec3(0.03, 0.0, 0.14), vec3(0.45, 0.05, 0.6), 0.5 + 0.5 * sin(p.z * 2.3 + sin(p.x * 3.1) * 2.0)) + step(0.985, fract(sin(dot(floor(p * 22.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453))'],
};
function addDecal(material, name) {
  const d = DECAL_GLSL[name];
  if (!d) return;
  material.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec3 vCar;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position;');
    sh.fragmentShader = 'varying vec3 vCar;\n' + sh.fragmentShader.replace('#include <color_fragment>',
      `#include <color_fragment>\n{ vec3 p = vCar; diffuseColor.rgb = mix(diffuseColor.rgb, ${d[1]}, clamp(${d[0]}, 0.0, 1.0)); }`);
  };
  material.customProgramCacheKey = () => 'decal-' + name;
}

function wheel(style, r, accent) {
  const g = new THREE.Group(), spin = new THREE.Group();
  const R = r - .16;                      // nothing may reach past this radius: the tire's inner edge is r-.14
  const tire = new THREE.Mesh(new THREE.TorusGeometry(r - .07, .07, 10, 24), mat.tire);
  tire.rotation.y = Math.PI / 2;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(R + .02, R + .02, .16, 28), mat.well);
  barrel.rotation.z = Math.PI / 2;
  spin.add(tire, barrel);
  const glow = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.2 });
  const ringGeo = new THREE.TorusGeometry(R, .015, 8, 28);
  // a spoke runs from radius r0 to r1 at angle a; `pitch` twists it around its own length (fan blades)
  const spoke = (side, a, r0, r1, thick, wide, mt, pitch = 0) => {
    const arm = new THREE.Group(); arm.rotation.x = a;
    const m = new THREE.Mesh(new THREE.BoxGeometry(thick, r1 - r0, wide), mt);
    m.position.y = (r0 + r1) / 2; m.rotation.y = pitch; arm.add(m); arm.position.x = side; spin.add(arm);
  };
  const cap = (side, rad, mt) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, .04, 20), mt);
    c.rotation.z = Math.PI / 2; c.position.x = side; spin.add(c);
  };
  for (const side of [-.085, .085]) {
    const ring = new THREE.Mesh(ringGeo, glow); ring.rotation.y = Math.PI / 2; ring.position.x = side; spin.add(ring);
    if (style === 'sport' || style === 'spoke') {
      const n = style === 'sport' ? 5 : 10;
      for (let i = 0; i < n; i++) spoke(side, i / n * Math.PI * 2, .04, R, .025, style === 'sport' ? .075 : .03, mat.rim);
      cap(side * 1.08, .06, mat.rim);
    } else if (style === 'turbine') {
      for (let i = 0; i < 12; i++) spoke(side, i / 12 * Math.PI * 2, .06, R - .03, .015, .085, mat.rim, .7);
      const inner = new THREE.Mesh(new THREE.TorusGeometry(.06, .012, 8, 20), glow); inner.rotation.y = Math.PI / 2; inner.position.x = side; spin.add(inner);
      cap(side * 1.12, .055, glow);
    } else if (style === 'saw') {
      const n = 14; for (let i = 0; i < n; i++) spoke(side * 1.05, i / n * Math.PI * 2, R * .72, R + .01, .03, .07, mat.rim, .55);
      const dd = new THREE.Mesh(new THREE.CylinderGeometry(R * .74, R * .74, .03, 24), mat.well); dd.rotation.z = Math.PI / 2; dd.position.x = side; spin.add(dd);
      cap(side * 1.1, .07, glow);
    } else if (style === 'mesh') {
      for (const k of [.3, .5, .7, .9]) { const h = new THREE.Mesh(new THREE.TorusGeometry(R * k, .012, 6, 28), mat.rim); h.rotation.y = Math.PI / 2; h.position.x = side; spin.add(h); }
      for (let i = 0; i < 12; i++) spoke(side, i / 12 * Math.PI * 2, .03, R, .012, .02, mat.rim);
      cap(side * 1.1, .05, glow);
    } else if (style === 'gear') {
      const n = 10; for (let i = 0; i < n; i++) spoke(side * 1.05, i / n * Math.PI * 2, R * .82, R + .005, .04, .09, mat.rim);
      const dd = new THREE.Mesh(new THREE.CylinderGeometry(R * .84, R * .84, .03, 24), mat.well); dd.rotation.z = Math.PI / 2; dd.position.x = side * 1.02; spin.add(dd);
      for (let i = 0; i < 5; i++) spoke(side * 1.1, i / 5 * Math.PI * 2, .05, R * .8, .03, .06, glow);
      cap(side * 1.15, .06, mat.rim);
    } else if (style === 'orbit') {
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2, ball = new THREE.Mesh(new THREE.SphereGeometry(.05, 10, 8), glow); ball.position.set(side * 1.1, Math.cos(a) * R * .62, Math.sin(a) * R * .62); spin.add(ball); spoke(side, a + Math.PI / 2 * 0, .04, R * .6, .02, .03, mat.rim); }
      for (const k of [.82, .4]) { const h = new THREE.Mesh(new THREE.TorusGeometry(R * k, .018, 8, 28), mat.rim); h.rotation.y = Math.PI / 2; h.position.x = side * 1.05; spin.add(h); }
    } else if (style === 'lotus') {
      for (let i = 0; i < 8; i++) { spoke(side * 1.05, i / 8 * Math.PI * 2, .05, R * .95, .02, .11, mat.rim, .35); spoke(side * 1.15, i / 8 * Math.PI * 2 + Math.PI / 8, .04, R * .62, .02, .07, glow, -.35); }
      cap(side * 1.2, .05, mat.rim);
    } else if (style === 'blade' || style === 'star') {
      const n = style === 'blade' ? 3 : 5;
      for (let i = 0; i < n; i++) spoke(side * 1.1, i / n * Math.PI * 2 + (style === 'blade' ? .35 : 0), .04, R - .02, .025, style === 'blade' ? .1 : .06, style === 'star' ? glow : mat.rim, style === 'blade' ? .3 : 0);
      cap(side * 1.12, .055, mat.rim);
    } else if (style === 'halo') {
      for (const k of [.72, .42]) { const h = new THREE.Mesh(new THREE.TorusGeometry(R * k, .022, 8, 28), glow); h.rotation.y = Math.PI / 2; h.position.x = side * 1.1; spin.add(h); }
      spoke(side * 1.1, 0, -R, R, .025, .045, mat.rim); spoke(side * 1.1, Math.PI / 2, -R, R, .025, .045, mat.rim);
    } else {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(R - .01, R - .01, .025, 28), mat.rim);
      d.rotation.z = Math.PI / 2; d.position.x = side; spin.add(d);
      spoke(side * 1.1, 0, -R * .8, R * .8, .03, .05, glow);
    }
  }
  g.add(spin); g.userData.spin = spin;
  return g;
}

let _glowTex;
function glowTex() { // soft round falloff, so the underglow has no visible edge
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(.45, 'rgba(255,255,255,.35)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return (_glowTex = new THREE.CanvasTexture(c));
}

export function buildCar(loadout, teamColor) {
  const d = DESIGNS[loadout.car] || DESIGNS.vanguard;
  const paint = new THREE.MeshPhysicalMaterial({ color: loadout.paint, metalness: 0.35, roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.3, specularIntensity: 0.4, envMapIntensity: 0.6 });
  addDecal(paint, loadout.decal);
  const accentColor = teamColor ?? new THREE.Color(loadout.paint).getHex();
  const accent = new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 1.6 });
  const car = new THREE.Group();
  const zs = d.body.map(p => p[0]), rear = Math.min(...zs), nose = Math.max(...zs), H = d.w / 2;
  // body: narrower at nose and tail, waisted where the wheels sit, tucked in toward the top
  const bodyHalf = (z, v) => {
    const taper = 1 - d.taper * smooth(.5, nose, z) - .12 * smooth(-1.1, rear, z);
    const waist = Math.max(...[1.15, -1.15].map(w => 1 - smooth(d.r * .7, d.r + .3, Math.abs(z - w))));
    return Math.min(H * taper * (1 - .1 * Math.max(0, v)), v < .5 ? H - (H - .7) * waist : H);
  };
  car.add(loft(d.body, bodyHalf, paint, d.round));
  // glass canopy with a painted roof and pillar
  const roof = d.cab[1][1], cz0 = d.cab[0][0], cz1 = d.cab[3][0], rz = (d.cab[1][0] + d.cab[2][0]) / 2;
  const cabHalf = (z, v) => d.cw / 2 * (1 - .3 * Math.max(0, v)) * (1 - .18 * smooth(rz, cz1, z));
  car.add(loft(d.cab, cabHalf, mat.glass, 2.8));
  const r0 = d.cab[1][0] - .08, r1 = d.cab[2][0] + .08;
  car.add(loft([[r0, roof - .06], [r1, roof - .06], [r1 - .08, roof + .035], [r0 + .08, roof + .035]], () => d.cw * .34, paint, 3));
  for (const s of [-1, 1]) {
    car.add(box(.1, .11, 1.5, mat.trim, s * .73, -.24, 0));                     // side skirt
    car.add(box(.03, .045, 1.45, accent, s * .785, -.22, 0));                   // team light strip
    for (const z of [1.15, -1.15]) { const f = arch(d.r, paint, s); f.geometry.translate(0, -.55 + d.r, z); car.add(f); }
    const hz = nose - .16, [lo, hi] = span(d.body, hz);
    car.add(box(.26, .065, .1, mat.head, s * bodyHalf(hz, 0) * .6, lo + (hi - lo) * .72, hz + .03));
    car.add(box(.36, .075, .06, mat.tail, s * .4, span(d.body, rear + .08)[1] - .12, rear - .005));
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(.13, .16, .26, 20, 1, true), mat.chrome);
    noz.rotation.x = Math.PI / 2; noz.position.set(s * .3, -.1, Math.max(-1.8, rear - .02)); car.add(noz);
    const core = new THREE.Mesh(new THREE.CircleGeometry(.11, 20), accent);
    core.rotation.y = Math.PI; core.position.set(s * .3, -.1, Math.max(-1.8, rear - .02) - .1); car.add(core);
  }
  car.add(box(bodyHalf(nose - .2, -.5) * 1.8, .05, .3, mat.trim, 0, span(d.body, nose - .2)[0] - .02, nose - .14)); // front splitter
  car.add(box(1.0, .1, .22, mat.trim, 0, -.24, rear + .12));                                                       // rear diffuser
  const top = z => span(d.body, z)[1];
  if (loadout.car === 'stiletto') {
    for (const s of [-1, 1]) {
      car.add(box(.07, .2, .6, mat.trim, s * .76, .02, -.45));                                   // side intakes
      car.add(box(.28, .03, .05, accent, s * .36, top(1.35) + .02, 1.35));                       // nose blades
    }
    for (let i = 0; i < 4; i++) car.add(box(.62, .03, .09, mat.trim, 0, top(-1.1 - i * .14) + .015, -1.1 - i * .14)); // engine louvres
    car.add(box(1.36, .05, .14, mat.trim, 0, top(-1.68) + .04, -1.68));                           // ducktail
  }
  if (loadout.car === 'volt') {
    car.add(box(.72, .045, .05, mat.head, 0, top(1.72) - .04, 1.75), box(1.05, .05, .05, mat.tail, 0, top(-1.68), -1.75)); // light bars
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) car.add(box(.03, .03, .36, accent, s * .755, -.1 + i * .075, -.3 - i * .14)); // charge lines
    car.add(box(.07, .012, .5, accent, 0, d.cab[1][1] + .045, -.2));
  }
  if (loadout.car === 'monarch') {
    for (const [a, b] of [[.9, 1.6], [-1.65, -.95]]) for (let i = 0; i < 6; i++) { const z = a + (b - a) * (i + .5) / 6; car.add(box(.07, .035, (b - a) / 6 + .02, mat.chrome, 0, top(z) + .005, z)); } // spine
    for (const s of [-1, 1]) {
      car.add(box(.05, .05, 1.25, mat.chrome, s * .775, .07, -.15));                             // shoulder line
      car.add(box(.2, .1, .34, mat.trim, s * .3, top(-.95) + .05, -.95));                         // engine scoops
    }
  }
  if (loadout.car === 'phantom') {
    for (const s of [-1, 1]) { car.add(box(.05, .05, 1.5, mat.trim, s * .76, -.12, .15)); car.add(box(.3, .02, .5, accent, s * .5, top(1.5) + .01, 1.45)); }
    car.add(box(1.5, .035, .5, mat.trim, 0, top(-1.5) + .02, -1.55));                               // stealth deck lid
    car.add(box(.9, .03, .03, accent, 0, top(1.9) - .02, 1.92));                                     // single slit lamp
  }
  if (loadout.car === 'apex') {
    car.add(box(1.8, .04, .3, mat.trim, 0, d.wing - .05, -1.62), box(1.7, .035, .5, paint, 0, -.2, nose + .02));
    for (const s of [-1, 1]) { car.add(box(.04, .26, .6, mat.trim, s * .88, .02, 1.0)); car.add(box(.05, .1, .5, mat.chrome, s * .6, top(-1.0) + .04, -1.0)); }
    car.add(box(.06, .28, .9, accent, 0, top(-1.1) + .14, -1.3));                                    // shark fin
  }
  if (loadout.car === 'reaper') {
    car.add(box(.5, .14, .9, mat.trim, 0, top(1.1) + .07, 1.1));                                      // hood scoop
    car.add(box(.38, .04, .6, mat.head, 0, top(1.1) + .16, 1.2));
    for (const s of [-1, 1]) { car.add(new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, 1.1, 10).rotateX(Math.PI / 2).translate(s * .78, -.2, -.15), mat.chrome)); car.add(new THREE.Mesh(new THREE.CylinderGeometry(.075, .075, .12, 10).rotateX(Math.PI / 2).translate(s * .78, -.2, -.74), mat.trim)); }
    car.add(box(1.3, .05, .22, mat.trim, 0, top(-1.72) + .06, -1.76));                              // spoiler lip
  }
  if (loadout.car === 'tronic') {
    for (let i = 0; i < 5; i++) car.add(box(1.42 - i * .02, .012, .012, accent, 0, -.2 + i * .12, nose - .02));
    car.add(box(.05, .6, .05, accent, 0, d.cab[1][1] + .05, d.cab[1][0] + .12));
    for (const s of [-1, 1]) { car.add(box(.012, .05, 2.3, accent, s * (d.w / 2 + .005), .06, -.1)); car.add(box(.012, .05, 2.3, accent, s * (d.w / 2 + .005), -.12, -.1)); }
    car.add(box(1.2, .05, .06, mat.tail, 0, top(-1.7) - .02, -1.78));
  }
  if (loadout.car === 'aurora') {
    for (const s of [-1, 1]) { car.add(box(.03, .07, 2.2, accent, s * .74, .1, -.1)); car.add(box(.03, .05, 2.2, accent, s * .74, -.1, -.1)); }
    car.add(box(.8, .03, .03, accent, 0, top(1.88) - .02, 1.9), box(1.1, .03, .03, mat.tail, 0, top(-1.78), -1.79));
  }
  if (d.wing) {
    car.add(box(1.7, .06, .42, paint, 0, d.wing, -1.6), box(1.72, .03, .06, accent, 0, d.wing, -1.83));
    for (const s of [-.55, .55]) car.add(box(.07, d.wing - .05, .14, mat.trim, s, (d.wing + .05) / 2, -1.6));
    for (const s of [-.86, .86]) car.add(box(.05, .2, .5, paint, s, d.wing + .02, -1.6)); // end plates
  }
  if (d.fin) car.add(loft([[-1.7, .2], [-1.72, .8], [-1.4, .74], [-.45, .14]], () => .055, paint, 2.5));
  if (loadout.car === 'bulwark') { car.add(box(1.6, .16, .16, mat.trim, 0, -.18, nose + .02), box(.9, .09, .12, mat.head, 0, roof + .14, rz + .3)); }
  if (loadout.car === 'nomad') for (const s of [-.6, .6]) car.add(box(.06, .06, 1.0, mat.trim, s * .75, roof + .08, rz), box(.06, .12, .06, mat.trim, s * .75, roof, rz - .35), box(.06, .12, .06, mat.trim, s * .75, roof, rz + .35));

  // ---- detail pass shared by every design ----
  const cabBase = d.cab[0][1], cabZ0 = d.cab[0][0], cabZ1 = d.cab[3][0];
  for (const s of [-1, 1]) {
    // chrome beltline under the windows and window-base trim
    car.add(box(.02, .022, cabZ1 - cabZ0 - .1, mat.chrome, s * (d.cw / 2 + .006), cabBase + .005, (cabZ0 + cabZ1) / 2));
    // door shut lines and a handle
    for (const z of [d.cab[1][0] - .12, d.cab[2][0] + .38]) { const [lo, hi] = span(d.body, z); car.add(box(.012, (hi - lo) * .55, .012, mat.trim, s * (bodyHalf(z, 0) + .004), lo + (hi - lo) * .5, z)); }
    const dz = d.cab[1][0] + .2, [dlo, dhi] = span(d.body, dz);
    car.add(box(.014, .02, .16, mat.chrome, s * (bodyHalf(dz, 0) + .006), dlo + (dhi - dlo) * .66, dz));
    // bigger LED headlights with a daytime-running strip, and a full-width style tail light
    const hz2 = nose - .2, [hlo, hhi] = span(d.body, hz2), hx = s * bodyHalf(hz2, 0) * .62;
    car.add(box(.16, .05, .08, accent, hx + s * .14, hlo + (hhi - hlo) * .6, hz2 + .06));
  }
  { // front grille and rear light bar
    const gz = nose - .12, [glo, ghi] = span(d.body, gz), gw = bodyHalf(gz, 0) * .8;
    car.add(box(gw, (ghi - glo) * .3, .05, mat.trim, 0, glo + (ghi - glo) * .3, gz + .035));
    for (let i = 0; i < 3; i++) car.add(box(gw * .94, .012, .06, mat.slat, 0, glo + (ghi - glo) * (.2 + i * .09), gz + .04));
    const [rlo, rhi] = span(d.body, rear + .12);
    car.add(box(d.w * .62, .028, .05, mat.tail, 0, rlo + (rhi - rlo) * .72, rear + .02));
  }
  // soft neon underglow in the team colour
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(d.w * 2.1, (nose - rear) * 1.5), new THREE.MeshBasicMaterial({ color: accentColor, map: glowTex(), transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.set(0, -.5, (nose + rear) / 2); glow.userData.noShadow = true; car.add(glow);

  const wheels = [];
  for (const [x, z] of [[.88, 1.15], [-.88, 1.15], [.88, -1.15], [-.88, -1.15]]) {
    const w = wheel(loadout.wheels, d.r, accentColor);
    w.position.set(x, -.55 + d.r, z); car.add(w); wheels.push(w);
  }
  car.traverse(o => { if (o.isMesh && !o.userData.noShadow) o.castShadow = true; });
  // everything lives in a rig so the view can lean the body in corners and dip it under braking
  const rig = new THREE.Group(); [...car.children].forEach(ch => rig.add(ch)); car.add(rig);
  car.userData = { wheels, spin: 0, rig };
  return car;
}
