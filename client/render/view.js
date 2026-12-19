// Renderer: scene, entities, particle effects, chase camera, post-processing.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BALL, CAR, TEAM_COLORS } from '/shared/constants.js';
import { PADS, sdf, normal } from '/shared/arena.js';
import { TITLE_BY_ID } from '/shared/titles.js';
import { buildStadium } from './stadiums.js';
import { buildCar } from './cars.js';

// [particle colour, core colour]
const BOOST_STYLES = {
  plasma: [0x35b6ff, 0xffffff], flame: [0xff7b1f, 0xfff2a0], toxic: [0x5dff55, 0xeaffb0], violet: [0xc055ff, 0xffd0ff],
  ice: [0xa8ecff, 0xffffff], pink: [0xff5fb8, 0xffe0f2], inferno: [0xff2a00, 0xffb000], gold: [0xffc400, 0xfff6c8],
  emerald: [0x00d977, 0xd8ffe9], crimson: [0xd1002f, 0xff9aa8], rainbow: [null, 0xffffff], void: [0x5a18c9, 0x00ffd0],
  sunset: [0xff6a2e, 0xff2f8a], aqua: [0x00e5d0, 0xe0fffb], storm: [0x2a6bff, 0xf4f8ff], magma: [0xff3d00, 0x2b0a00], ghost: [0xe8f0ff, 0x7be0ff],
};
const loadout_is_rainbow = key => key?.includes('"rainbow"');
const hue = t => new THREE.Color().setHSL((t % 1 + 1) % 1, 1, .55);

// two additive cones per nozzle: a hot core inside a coloured flame
function flames(style) {
  const g = new THREE.Group(), mats = [];
  for (const x of [-.3, .3]) for (const [r, len, ci] of [[.2, 1.7, 0], [.1, 1.0, 1]]) {
    const geo = new THREE.ConeGeometry(r, len, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -len / 2);
    const m = new THREE.MeshBasicMaterial({ color: BOOST_STYLES[style][ci] ?? 0xff0000, transparent: true, opacity: ci ? .95 : .7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, -.1, -1.92); g.add(mesh);
    if (!ci) mats.push(m);
  }
  g.visible = false; g.userData.mats = mats;
  return g;
}
const V3 = THREE.Vector3;

export const TIERS = {
  low:    { ratio: () => .8, shadows: 0, bloom: 0, samples: 0, density: .4 },
  medium: { ratio: () => 1, shadows: 1024, bloom: 0, samples: 2, density: .7 },
  high:   { ratio: () => Math.min(devicePixelRatio, 1.5), shadows: 2048, bloom: .3, samples: 4, density: 1 },
  ultra:  { ratio: () => Math.min(Math.max(devicePixelRatio, 1.3), 2), shadows: 4096, bloom: .46, samples: 8, density: 1.6, ultra: true },
};
// ultra colour grade: richer saturation, gentle contrast and a vignette
const GRADE = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; void main(){
    vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(0.299,0.587,0.114));
    c = mix(vec3(l), c, 1.18); c = mix(c, c*c*(3.0-2.0*c), 0.22);
    c *= 1.0 - 0.34 * smoothstep(0.42, 0.95, distance(vUv, vec2(0.5)));
    gl_FragColor = vec4(c, 1.0); }`,
};

class Particles {
  constructor(scene, max = 9000) {
    this.max = max; this.i = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.base = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3); this.grav = new Float32Array(max); this.life = new Float32Array(max); this.full = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, '#fff'); gr.addColorStop(.4, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.1, map: new THREE.CanvasTexture(c), vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.points.frustumCulled = false; scene.add(this.points);
  }
  emit(p, v, color, life, grav = 0) {
    const i = this.i = (this.i + 1) % this.max, c = new THREE.Color(color); this.grav[i] = grav;
    this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set([v.x, v.y, v.z], i * 3); this.base.set([c.r, c.g, c.b], i * 3);
    this.life[i] = this.full[i] = life;
  }
  burst(p, color, n, speed, life, grav = 0, shell = false) {
    n = Math.max(6, Math.round(n * (this.density ?? 1)));
    for (let k = 0; k < n; k++) {
      const v = new V3().randomDirection().multiplyScalar(speed * (shell ? .85 + Math.random() * .15 : .2 + Math.random()));
      this.emit(p, v, typeof color === 'function' ? color() : color, life * (.4 + Math.random()), grav);
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.col.fill(0, i * 3, i * 3 + 3); continue; }
      this.life[i] -= dt;
      const f = Math.max(0, this.life[i] / this.full[i]);
      for (let a = 0; a < 3; a++) { this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt; this.col[i * 3 + a] = this.base[i * 3 + a] * f; this.vel[i * 3 + a] *= 1 - 1.5 * dt; }
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true;
  }
}

function ballMesh() {
  const g = new THREE.Group();
  const geo = new THREE.IcosahedronGeometry(BALL.radius, 5);
  // soccer-style patches: darken vertices near the 12 icosahedron corners
  const corners = new THREE.IcosahedronGeometry(1, 0).attributes.position;
  const dirs = Array.from({ length: corners.count }, (_, i) => new V3().fromBufferAttribute(corners, i).normalize());
  const pos = geo.attributes.position, col = [], v = new V3();
  for (let i = 0; i < pos.count; i += 3) {
    v.set(0, 0, 0); for (let k = 0; k < 3; k++) v.add(new V3().fromBufferAttribute(pos, i + k)); v.normalize();
    const d = Math.max(...dirs.map(n => n.dot(v)));
    const c = d > .935 ? [.02, .03, .07] : d > .915 ? [.1, .9, 1] : [.85, .87, .92];
    for (let k = 0; k < 3; k++) col.push(...c);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: .35, roughness: .3, clearcoat: 1 }));
  m.castShadow = true; g.add(m);
  return g;
}

export class View {
  constructor(canvas, settings) {
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, .3, 900);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem = pmrem; this.roomEnv = pmrem.fromScene(new RoomEnvironment(), .04).texture;
    this.scene.environment = this.roomEnv;
    this.scene.environmentIntensity = .4;
    this.composer = new EffectComposer(this.renderer);
    this.blur = new AfterimagePass(.55);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), .3, .25, 0.72);
    // cap specular hotspots on glossy paint so they cannot flood the screen with glow
    const hp = this.bloom.materialHighPassFilter;
    hp.fragmentShader = hp.fragmentShader.replace('texture2D( tDiffuse, vUv )', 'min( texture2D( tDiffuse, vUv ), vec4( 0.9 ) )');
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom); this.composer.addPass(this.blur); this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GRADE); this.composer.addPass(this.grade);
    this.fx = new Particles(this.scene);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.cars = new Map(); this.later = []; this.fxObjs = []; this.camPos = new V3(0, 10, -40); this.camLook = new V3(); this.shake = 0; this.orbit = 0;
    this.applySettings(); addEventListener('resize', () => this.resize());
  }

  get tier() { return TIERS[this.settings.quality] || TIERS.high; }
  applySettings() {
    const t = this.tier;
    this.renderer.setPixelRatio(t.ratio() * (this.resScale || 1));
    this.renderer.shadowMap.enabled = t.shadows > 0;
    this.renderer.shadowMap.type = t.shadows >= 2048 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.bloom.enabled = t.bloom > 0; this.bloom.strength = t.bloom; this.grade.enabled = t.bloom > 0;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) if (rt.samples !== t.samples) { rt.samples = t.samples; rt.dispose(); }
    this.blur.enabled = !!this.settings.motionBlur;
    // materials must recompile when shadows are toggled
    this.scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h); this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  clear() {
    this.root.traverse(o => { o.geometry?.dispose(); });
    this.root.clear(); this.cars.clear(); this.later = []; this.fxObjs = []; this.fx.density = 1; this.fx.points.material.size = 1.1;
    this.scene.environment = this.roomEnv; this.scene.environmentIntensity = .4; this.stadium = null; this.ball = null; this.padMeshes = null; this.garage = null; this.garageCar = null; this.garageKey = null; this.garageFlames = null;
  }

  loadStadium(name, rules = 'soccer') {
    this.clear();
    this.stadium = buildStadium(name, { ...this.tier, rules });
    this.root.add(this.stadium.group);
    this.scene.fog = new THREE.Fog(this.stadium.fog, 150, 430);
    if (this.tier.ultra) this.captureEnvironment();
    this.ball = ballMesh(); this.root.add(this.ball);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.6, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .55, side: THREE.DoubleSide }));
    this.marker.rotation.x = -Math.PI / 2; this.root.add(this.marker);
    this.padMeshes = PADS.map(([x, z, big]) => {
      const g = new THREE.Group(); g.position.set(x, 0, z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(big ? 1.7 : 1, big ? 1.9 : 1.15, .18, 20), new THREE.MeshStandardMaterial({ color: 0x222633, metalness: .8, roughness: .3 }));
      const glow = new THREE.Mesh(big ? new THREE.SphereGeometry(.8, 16, 12) : new THREE.CylinderGeometry(.6, .6, .12, 16), new THREE.MeshBasicMaterial({ color: 0xffb020 }));
      glow.position.y = big ? 1.3 : .18; base.position.y = .09; g.add(base, glow); this.root.add(g); g.userData.glow = glow;
      return g;
    });
  }

  // ultra: reflections of the real stadium on the cars, the ball and the pitch
  captureEnvironment() {
    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    const cam = new THREE.CubeCamera(1, 900, cube); cam.position.set(0, 6, 0);
    this.scene.environment = this.roomEnv; cam.update(this.renderer, this.scene);
    this.envRT?.dispose(); this.envRT = this.pmrem.fromCubemap(cube.texture); cube.dispose();
    this.scene.environment = this.envRT.texture; this.scene.environmentIntensity = 1.1;
  }

  addCar(id, loadout, team, name) {
    const mesh = buildCar(loadout, TEAM_COLORS[team]);
    const style = BOOST_STYLES[loadout.boost] ? loadout.boost : 'plasma';
    mesh.userData.boost = style; mesh.userData.goal = loadout.goal;
    mesh.userData.flames = flames(style); mesh.add(mesh.userData.flames);
    if (name) {
      const ttl = TITLE_BY_ID[loadout.title]?.name, c = document.createElement('canvas'); c.width = 256; c.height = ttl ? 92 : 64;
      const x = c.getContext('2d'), y0 = ttl ? 28 : 0; x.textAlign = 'center';
      x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, y0 + 8, 256, 48); x.font = '700 34px system-ui'; x.fillStyle = team ? '#ffb46b' : '#7cc4ff'; x.fillText(name, 128, y0 + 44);
      if (ttl) { x.font = '600 22px system-ui'; x.fillStyle = '#ffe9a8'; x.fillText(ttl, 128, 24); }
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
      s.scale.set(3.2, ttl ? 1.15 : .8, 1); this.root.add(s); mesh.userData.label = s;
    }
    this.root.add(mesh); this.cars.set(id, mesh);
  }
  removeCar(id) { const m = this.cars.get(id); if (m) { this.root.remove(m); if (m.userData.label) this.root.remove(m.userData.label); this.cars.delete(id); } }

  // ---- little animated meshes/lights for effects (rings, light pillars, flashes) ----
  fxObject(obj, dur, update, light) {
    this.root.add(obj); this.fxObjs.push({ obj, t: 0, dur, update, light });
  }
  ring(p, color, size, dur, tilt = 0, delay = 0) {
    const go = () => {
      const m = new THREE.Mesh(new THREE.RingGeometry(.9, 1, 64), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.position.copy(p); m.rotation.x = -Math.PI / 2 + tilt;
      this.fxObject(m, dur, f => { m.scale.setScalar(.5 + size * (1 - (1 - f) ** 3)); m.material.opacity = (1 - f) * .9; });
    };
    if (delay) this.later.push([delay, go]); else go();
  }
  pillar(p, color, height, width, dur) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(width, width * .6, height, 24, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(p.x, p.y + height / 2 - 1, p.z);
    this.fxObject(m, dur, f => { m.scale.set(1 + f * 1.4, 1, 1 + f * 1.4); m.material.opacity = (1 - f) ** 1.5 * .75; });
  }
  flash(p, color, power, dur) {
    const l = new THREE.PointLight(color, power, 90, 1.6); l.position.copy(p);
    this.fxObject(l, dur, f => { l.intensity = power * (1 - f) ** 2; }, true);
  }
  fxTick(dt) {
    this.fx.update(dt);
    if (this.shell) {
      this.shell.t += dt; this.shell.m.scale.setScalar(1 + this.shell.t * this.shell.size); this.shell.m.material.opacity = Math.max(0, .6 - this.shell.t * 1.3);
      if (this.shell.t > .5) { this.root.remove(this.shell.m); this.shell = null; }
    }
    this.later = this.later.filter(job => (job[0] -= dt) > 0 || (job[1](), false));
    this.fxObjs = this.fxObjs.filter(o => {
      o.t += dt; const f = Math.min(1, o.t / o.dur); o.update(f);
      if (f < 1) return true;
      this.root.remove(o.obj); o.obj.geometry?.dispose(); o.obj.material?.dispose(); return false;
    });
  }

  // k scales everything down for the shop preview
  goalEffect(at, team, style = 'classic', k = 1) {
    const p = new V3(at.x, at.y, at.z), tc = TEAM_COLORS[team] ?? 0x22e8ff, fx = this.fx;
    fx.density = k < 1 ? .3 : 1; fx.points.material.size = k < 1 ? .32 : 1.1;
    const at_ = (fn, t) => this.later.push([t, fn]);
    const rnd = (a = 1) => (Math.random() - .5) * a;
    const pal = [0xff3b6b, 0xffc400, 0x22e8ff, 0x7dff6b, 0xb16bff, 0xffffff];
    const any = () => pal[(Math.random() * pal.length) | 0];
    const sparks = (n, color, from = 0, span = .6, power = 30) => { for (let i = 0; i < n; i++) at_(() => { // upward fountain
      fx.emit(p.clone().add(new V3(rnd(2 * k), 0, rnd(2 * k))), new V3(rnd(14 * k), (power * (.6 + Math.random() * .6)) * k, rnd(14 * k)), color, 1.4 + Math.random(), 22 * k); }, from + span * i / n); };
    const core = (color, big) => { // the part every goal shares: flash, shell, rings, light column
      this.flash(p, color, 900 * k * big, .7);
      this.ring(p, color, 34 * k * big, 1.1); this.ring(p, 0xffffff, 22 * k * big, .8, 0, .08); this.ring(p, color, 50 * k * big, 1.5, 0, .2);
      this.pillar(p, color, 70 * k, 2.4 * k, 1.4);
      fx.burst(p, color, 300 * (k < 1 ? .6 : 1), 40 * k, 1.5); fx.burst(p, 0xffffff, 120, 24 * k, 1);
    };
    let shellColor = tc, shellSize = 46 * k;
    if (style === 'fireworks') {
      core(tc, .8);
      for (let i = 0; i < 9; i++) {
        const c = any(), c2 = any(), tgt = p.clone().add(new V3(rnd(34 * k), (12 + Math.random() * 12) * k, rnd(14 * k))), t0 = .15 + i * .2;
        for (let j = 0; j < 12; j++) at_(() => fx.emit(p.clone().lerp(tgt, j / 12).add(new V3(rnd(.6), 0, rnd(.6))), new V3(rnd(2), -2, rnd(2)), 0xffe9a8, .5, 0), t0 - .14 + j * .012); // rocket trail
        at_(() => { fx.burst(tgt, c, 190, 17 * k, 1.9, 4 * k, true); fx.burst(tgt, c2, 80, 8 * k, 1.5, 3 * k); fx.burst(tgt, 0xffffff, 36, 26 * k, .5);
          this.flash(tgt, c, 220 * k, .4); this.stadium?.cheer?.(.2); }, t0);
      }
      shellColor = 0xffc400;
    } else if (style === 'confetti') {
      core(tc, .7);
      for (let i = 0; i < 26; i++) at_(() => {
        const c = new V3(p.x + rnd(40 * k), p.y + (6 + Math.random() * 10) * k, p.z + rnd(16 * k));
        fx.burst(c, any(), 46, 11 * k, 3.4, 7 * k);
      }, i * .05);
      for (const s of [-1, 1]) for (let i = 0; i < 30; i++) at_(() => // two cannons from the sides
        fx.emit(p.clone().add(new V3(s * 9 * k, 0, 0)), new V3(-s * (6 + Math.random() * 10) * k, (22 + Math.random() * 16) * k, rnd(10 * k)), any(), 2.6 + Math.random(), 14 * k), i * .02);
    } else if (style === 'vortex') {
      core(0x9d4dff, .9);
      for (let i = 0; i < 360; i++) at_(() => {
        const a = i * .32, r = (2 + (i % 60) * .12) * k, y = (i / 360) * 26 * k;
        fx.emit(new V3(p.x + Math.cos(a) * r, p.y + y * .15, p.z + Math.sin(a) * r), new V3(-Math.sin(a) * 20 * k, 11 * k, Math.cos(a) * 20 * k), i % 3 ? 0x9d4dff : 0x22e8ff, 1.3 + Math.random() * .7);
      }, i * .0027);
      this.ring(p, 0x22e8ff, 40 * k, 1.8, 0, .3); this.ring(p, 0x9d4dff, 28 * k, 1.8, .5, .1);
      shellColor = 0x9d4dff;
    } else if (style === 'supernova') {
      core(0xffd36b, 1.6);
      fx.burst(p, 0xffffff, 700, 70 * k, 1.8); fx.burst(p, 0xffc400, 800, 46 * k, 2.4); fx.burst(p, 0xff5a1f, 500, 30 * k, 2.8, 2, true);
      for (let i = 0; i < 5; i++) this.ring(p, i % 2 ? 0xffffff : 0xffc400, (46 + i * 12) * k, 1.2 + i * .25, i * .35, i * .12);
      sparks(120, 0xfff1b0, .1, 1, 40);
      shellColor = 0xfff1b0; shellSize = 90 * k;
    } else if (style === 'meteor') {
      core(0xff7a2a, 1.1);
      for (let i = 0; i < 7; i++) { const from = p.clone().add(new V3(-30 * k + rnd(10 * k), 70 * k, rnd(24 * k))), to = p.clone().add(new V3(rnd(26 * k), 0, rnd(16 * k))), t0 = .1 + i * .16;
        for (let j = 0; j < 22; j++) at_(() => fx.emit(from.clone().lerp(to, j / 22).add(new V3(rnd(.8), rnd(.8), rnd(.8))), new V3(rnd(4), 3, rnd(4)), j % 2 ? 0xffb340 : 0xff5a1f, .7, 2), t0 + j * .012);
        at_(() => { fx.burst(to, 0xff6a1f, 160, 22 * k, 1.5, 6 * k, true); fx.burst(to, 0xffe08a, 60, 34 * k, .6); this.ring(to, 0xff7a2a, 22 * k, .9); this.flash(to, 0xff7a2a, 300 * k, .5); }, t0 + .27); }
      shellColor = 0xff7a2a;
    } else if (style === 'lightning') {
      core(0x7fb4ff, 1);
      for (let i = 0; i < 6; i++) { const top = p.clone().add(new V3(rnd(26 * k), 60 * k, rnd(16 * k))), t0 = i * .12; let q = top.clone();
        for (let j = 1; j <= 14; j++) { const nq = top.clone().lerp(p, j / 14).add(new V3(j < 14 ? rnd(6 * k) : 0, 0, j < 14 ? rnd(6 * k) : 0)); const a = q.clone(), b = nq.clone();
          for (let m = 0; m < 6; m++) at_(() => fx.emit(a.clone().lerp(b, m / 6), new V3(rnd(1), rnd(1), rnd(1)), m % 2 ? 0xffffff : 0x7fb4ff, .35, 0), t0 + j * .012); q = nq; }
        at_(() => { this.flash(p.clone().add(new V3(0, 8 * k, 0)), 0xbfd8ff, 800 * k, .25); fx.burst(p, 0xffffff, 90, 26 * k, .5); }, t0 + .17); }
      this.ring(p, 0x7fb4ff, 44 * k, 1.2, 0, .2); shellColor = 0xbfd8ff;
    } else if (style === 'blackhole') {
      core(0x120022, .6);
      for (let i = 0; i < 420; i++) at_(() => { const a = Math.random() * 6.283, r = (14 + Math.random() * 16) * k, pos = new V3(p.x + Math.cos(a) * r, p.y + 3 * k + rnd(6 * k), p.z + Math.sin(a) * r);
        fx.emit(pos, new V3(-Math.cos(a) * r * 1.1 - Math.sin(a) * 9 * k, 0, -Math.sin(a) * r * 1.1 + Math.cos(a) * 9 * k), i % 3 ? 0xb15cff : 0xffffff, 1.2 + Math.random() * .5); }, i * .0022);
      at_(() => { fx.burst(p, 0xffffff, 500, 60 * k, 1.5); fx.burst(p, 0xb15cff, 500, 38 * k, 2); this.ring(p, 0xb15cff, 60 * k, 1.4); this.ring(p, 0xffffff, 36 * k, 1); this.flash(p, 0xb15cff, 1200 * k, .6); }, 1.1);
      shellColor = 0x7a2cff; shellSize = 70 * k;
    } else if (style === 'sakura') {
      core(0xff9ac8, .7);
      for (let i = 0; i < 160; i++) at_(() => fx.emit(new V3(p.x + rnd(44 * k), p.y + (12 + Math.random() * 14) * k, p.z + rnd(20 * k)), new V3(rnd(8 * k) + 3, -(4 + Math.random() * 4) * k, rnd(6 * k)), i % 3 ? 0xffb3d4 : 0xffffff, 3 + Math.random() * 1.5, -1), i * .012);
      for (let i = 0; i < 4; i++) fx.burst(p.clone().add(new V3(rnd(20 * k), 6 * k, rnd(10 * k))), 0xff9ac8, 80, 14 * k, 2.2, 2 * k);
      shellColor = 0xff9ac8;
    } else if (style === 'pixel') {
      core(0x3cff7a, .7);
      const cols = [0x3cff7a, 0xff3cac, 0x35b6ff, 0xffe03c];
      for (let i = 0; i < 40; i++) at_(() => { const c = new V3(p.x + rnd(36 * k), p.y + (4 + Math.random() * 12) * k, p.z + rnd(14 * k));
        for (let j = 0; j < 4; j++) for (let l = 0; l < 4; l++) fx.emit(new V3(c.x + j * 1.1 * k, c.y + l * 1.1 * k, c.z), new V3(0, 3 * k, 0), cols[i % 4], 1.1, 6); }, i * .04);
      sparks(60, 0x3cff7a, 0, .6, 24); shellColor = 0x3cff7a;
    } else { // classic: team color blast, shock rings and a spark fountain
      core(tc, 1);
      sparks(90, tc, 0, .7, 26);
      fx.burst(p, 0xffffff, 60, 30 * k, .8, 0, true);
    }
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshBasicMaterial({ color: shellColor, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    shell.position.copy(p); this.root.add(shell); if (this.shell) this.root.remove(this.shell.m); this.shell = { m: shell, t: 0, size: shellSize };
    if (k === 1) { this.shake = style === 'supernova' ? 2 : 1.2; this.stadium?.cheer(1); }
  }
  demoEffect(at) {
    const p = new V3(at.x, at.y, at.z);
    this.fx.burst(p, 0xffb020, 260, 22, .9); this.fx.burst(p, 0xff3010, 180, 14, 1.1); this.fx.burst(p, 0x555566, 90, 8, 1.6);
    if (this.camera.position.distanceTo(p) < 30) this.shake = .7;
  }
  impact(p, speed) { this.fx.burst(new V3(p.x, p.y, p.z), 0xfff0c0, Math.min(40, speed) | 0, speed * .35, .35); }

  // state: {cars: [{id,p,q,v,boosting,drift,ground}], ball, pads, me}
  update(state, dt) {
    if (!this.stadium) return;
    this.stadium.update(dt);
    this.fxTick(dt);
    for (const c of state.cars) {
      const m = this.cars.get(c.id);
      if (!m) continue;
      m.visible = !(c.demo > 0);
      if (m.userData.label) m.userData.label.visible = m.visible && c.id !== state.me && this.settings.names !== false;
      if (!m.visible) continue;
      m.position.set(c.p.x, c.p.y, c.p.z); m.quaternion.set(c.q.x, c.q.y, c.q.z, c.q.w);
      const fwd = new V3(0, 0, 1).applyQuaternion(m.quaternion), up = new V3(0, 1, 0).applyQuaternion(m.quaternion);
      const vf = fwd.x * c.v.x + fwd.y * c.v.y + fwd.z * c.v.z;
      m.userData.spin += vf * dt / .4;
      { // body language: lean into corners, dip under braking, squat on acceleration
        const pv = m.userData.pv, rig = m.userData.rig;
        if (pv && rig && dt > 0 && c.ground) {
          const ax = (c.v.x - pv.x) / dt, ay = (c.v.y - pv.y) / dt, az = (c.v.z - pv.z) / dt;
          const right = new V3(-1, 0, 0).applyQuaternion(m.quaternion);
          const lat = THREE.MathUtils.clamp(ax * right.x + ay * right.y + az * right.z, -40, 40), lon = THREE.MathUtils.clamp(ax * fwd.x + ay * fwd.y + az * fwd.z, -40, 40);
          const sp = Math.min(1, Math.hypot(c.v.x, c.v.z) / 12), k = Math.min(1, dt * 7);
          rig.rotation.z += (-lat * .0021 * sp - rig.rotation.z) * k;
          rig.rotation.x += (-lon * .0016 * sp - rig.rotation.x) * k;
        } else if (rig) { rig.rotation.z *= .9; rig.rotation.x *= .9; }
        m.userData.pv = { x: c.v.x, y: c.v.y, z: c.v.z };
      }
      m.userData.wheels.forEach((w, i) => {
        w.userData.spin.rotation.x = m.userData.spin;
        if (i < 2) w.rotation.y += (-(c.steer || 0) * .45 - w.rotation.y) * Math.min(1, dt * 12);
        // visual suspension travel: each wheel follows the surface under it
        const probe = new V3(w.position.x, 0, w.position.z).applyQuaternion(m.quaternion).add(m.position);
        const travel = c.ground ? THREE.MathUtils.clamp(.55 - sdf(probe), -.12, .12) : -.12;
        w.userData.base ??= w.position.y;
        w.position.y += (w.userData.base + travel - w.position.y) * Math.min(1, dt * 18);
      });
      if (m.userData.label) m.userData.label.position.set(c.p.x, c.p.y + 2.2, c.p.z);
      const fl = m.userData.flames, style = BOOST_STYLES[m.userData.boost];
      fl.visible = !!c.boosting;
      if (c.boosting) {
        const t = performance.now() / 1000;
        fl.scale.set(1, 1, .85 + Math.random() * .45);
        if (m.userData.boost === 'rainbow') fl.userData.mats.forEach(x => x.color.copy(hue(t * .9)));
        for (const s of [-.3, .3]) for (let k = 0; k < 4; k++) {
          const at = new V3(s, -.1, -2.4 - Math.random() * 1.4).applyQuaternion(m.quaternion).add(m.position);
          const vel = fwd.clone().multiplyScalar(-10).add(new V3().randomDirection().multiplyScalar(2.2));
          this.fx.emit(at, vel, style[0] ?? hue(t * .9 + k * .08), .35 + Math.random() * .4);
        }
      }
    }
    const b = state.ball;
    this.ball.visible = this.marker.visible = !b.hidden;
    if (!b.hidden) {
      this.ball.position.set(b.p.x, b.p.y, b.p.z);
      const w = new V3(b.w?.x || 0, b.w?.y || 0, b.w?.z || 0), l = w.length();
      if (l > .01) this.ball.rotateOnWorldAxis(w.divideScalar(l), l * dt);
      this.marker.position.set(b.p.x, .06, b.p.z); this.marker.scale.setScalar(1 + Math.max(0, b.p.y - 2) * .03);
    }
    state.pads.forEach((t, i) => { const g = this.padMeshes[i].userData.glow; g.visible = t <= 0; g.rotation.y += dt * 2; });
    this.chase(state, dt);
  }

  startReplay() { this.cut = true; if (this.shell) { this.root.remove(this.shell.m); this.shell = null; } }

  // broadcast-style camera beside the ball, looking toward the goal being attacked
  replayCam(state, dt) {
    const b = state.ball.p, gz = Math.sign(state.replay.at.z) || 1, side = b.x > 0 ? -1 : 1;
    const want = new V3(b.x + side * 17, b.y + 7, b.z - gz * 17);
    for (let i = 0; i < 3; i++) { const d = sdf(want); if (d < 1) { const n = normal(want); want.addScaledVector(new V3(n.x, n.y, n.z), 1 - d); } }
    const look = new V3(b.x, b.y, b.z);
    if (this.cut) { this.camPos.copy(want); this.camLook.copy(look); this.cut = false; }
    this.camPos.lerp(want, 1 - Math.exp(-3 * dt)); this.camLook.lerp(look, 1 - Math.exp(-12 * dt));
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
    this.camera.fov = 58; this.camera.updateProjectionMatrix();
  }

  chase(state, dt) {
    if (state.replay) return this.replayCam(state, dt);
    const me = state.cars.find(c => c.id === state.me) || state.cars[0];
    if (!me) return;
    const p = new V3(me.p.x, me.p.y, me.p.z), q = new THREE.Quaternion(me.q.x, me.q.y, me.q.z, me.q.w);
    const fwd = new V3(0, 0, 1).applyQuaternion(q);
    if (me.ground) { const f = fwd.clone().setY(0).normalize(); this.heading = (this.heading || f).clone().lerp(f, Math.min(1, dt * 7)).normalize(); this.heading.y = 0; }
    else if (Math.hypot(me.v.x, me.v.z) > 6) this.heading = (this.heading || fwd).clone().lerp(new V3(me.v.x, 0, me.v.z).normalize(), dt * 2);
    let dir = (this.heading || fwd).clone();
    const ballCam = state.ballCam && !state.ball.hidden;
    const bp = new V3(state.ball.p.x, state.ball.p.y, state.ball.p.z);
    if (ballCam) dir = bp.clone().sub(p).setY(0).normalize();
    dir.y *= .5; dir.normalize();
    const want = p.clone().addScaledVector(dir, -(this.settings.camDistance || 11)); want.y = p.y + (this.settings.camHeight || 4.1) - (ballCam ? THREE.MathUtils.clamp((bp.y - p.y) * .2, 0, 3) : 0);
    for (let i = 0; i < 3; i++) { // keep the camera inside the arena
      const d = sdf(want);
      if (d < .8) { const n = normal(want); want.addScaledVector(new V3(n.x, n.y, n.z), .8 - d); }
    }
    this.camPos.lerp(want, 1 - Math.exp(-10 * dt));
    let look = p.clone().addScaledVector(dir, 7).add(new V3(0, .8, 0));
    if (ballCam) { // look at the ball, but never turn so far that your own car leaves the screen
      const toCar = p.clone().add(new V3(0, 1, 0)).sub(this.camPos).normalize();
      const toBall = bp.clone().sub(this.camPos).normalize();
      const angle = toCar.angleTo(toBall), limit = .42;
      const aim = angle > limit ? toCar.clone().applyAxisAngle(toCar.clone().cross(toBall).normalize(), limit) : toBall;
      look = this.camPos.clone().addScaledVector(aim, 20);
    }
    this.camLook.lerp(look, 1 - Math.exp(-14 * dt));
    this.camera.position.copy(this.camPos);
    if (this.shake > 0 && this.settings.shake !== false) { this.shake -= dt * 1.4; this.camera.position.add(new V3().randomDirection().multiplyScalar(Math.max(0, this.shake) * .7)); }
    this.camera.lookAt(this.camLook);
    const speed = Math.hypot(me.v.x, me.v.y, me.v.z);
    const fov = (this.settings.camFov || 68) + Math.max(0, speed - 24) * .65 + (me.boosting ? 7 : 0);
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 5); this.camera.updateProjectionMatrix();
  }

  // ---- menu / garage turntable ----
  showGarage(loadout) {
    if (!this.garage) {
      this.clear(); this.scene.fog = null; this.garageFxStyle = null;
      const g = this.garage = new THREE.Group(); this.root.add(g);
      const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48), new THREE.MeshStandardMaterial({ color: 0x0c0f1c, metalness: .8, roughness: .35 }));
      floor.rotation.x = -Math.PI / 2; floor.position.y = -.56; floor.receiveShadow = true; g.add(floor);
      for (const [r, c] of [[3.2, 0x22e8ff], [3.6, 0xff2bd6], [9, 0x223066], [15, 0x223066]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, .035, 8, 90), new THREE.MeshBasicMaterial({ color: c }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = -.54; g.add(ring);
      }
      const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(4, 8, 6); sun.castShadow = true;
      const a = new THREE.PointLight(0x22e8ff, 60); a.position.set(-5, 3, -3);
      const b = new THREE.PointLight(0xff2bd6, 60); b.position.set(5, 2, -4);
      g.add(sun, a, b, new THREE.HemisphereLight(0x8899ff, 0x111122, 1));
      // a ring of light columns so the menu feels like a stadium tunnel
      for (let i = 0; i < 26; i++) {
        const t = i / 26 * Math.PI * 2, h = 5 + (i % 3) * 2;
        const col = new THREE.Mesh(new THREE.BoxGeometry(.18, h, .18), new THREE.MeshBasicMaterial({ color: i % 2 ? 0x1f6f99 : 0x7a1d70 }));
        col.position.set(Math.cos(t) * 22, h / 2 - .56, Math.sin(t) * 22); g.add(col);
      }
    }
    const key = JSON.stringify(loadout);
    if (this.garageKey !== key || !this.garageCar || this.garageCar.parent !== this.garage) {
      if (this.garageCar) this.garage.remove(this.garageCar);
      this.garageCar = buildCar(loadout); this.garage.add(this.garageCar); this.garageKey = key;
      this.garageFlames = flames(BOOST_STYLES[loadout.boost] ? loadout.boost : 'plasma'); this.garageCar.add(this.garageFlames);
    }
  }
  // shop preview of a goal explosion: replay it above the car every few seconds
  garageGoal(style, restart) {
    if (restart || this.garageFxT == null) this.garageFxT = 0;
    this.garageFxStyle = style;
  }
  updateGarage(dt, { focus = false, zoom = 1, drag = 0, boost = false } = {}) {
    if (!this.garage) return;
    this.fxTick(dt);
    if (this.garageFxStyle) {
      this.garageFxT -= dt;
      if (this.garageFxT <= 0) { this.garageFxT = 3.4; this.goalEffect({ x: 0, y: 2.4, z: -1 }, 0, this.garageFxStyle, .16); }
    }
    this.garageFlames.visible = boost; this.garageFlames.scale.z = .85 + Math.random() * .45;
    if (boost && loadout_is_rainbow(this.garageKey)) this.garageFlames.userData.mats.forEach(m => m.color.copy(hue(performance.now() / 900)));
    this.orbit += drag || dt * .25; this.garage.rotation.y = 0; this.garageCar.rotation.y = this.orbit;
    this.camera.fov = 45; this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 2.2 * zoom, 9.5 * zoom);
    this.camera.lookAt(focus && innerWidth > 800 ? -1.8 : -2.4, 0, 0);
  }

  // dynamic resolution: if frames take too long, render fewer pixels; give them back when there is headroom
  adapt(frameMs) {
    this.ft = (this.ft ?? frameMs) * .95 + frameMs * .05; this.adaptT = (this.adaptT || 0) + 1;
    if (this.adaptT < 90 || !this.settings.autoRes) return; this.adaptT = 0;
    const cur = this.resScale || 1; let next = cur;
    if (this.ft > 26 && cur > .55) next = Math.max(.55, cur - .15); else if (this.ft < 15 && cur < 1) next = Math.min(1, cur + .1);
    if (next !== cur) { this.resScale = next; this.renderer.setPixelRatio(this.tier.ratio() * next); this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(innerWidth, innerHeight); }
  }
  render() { this.composer.render(); }
}
