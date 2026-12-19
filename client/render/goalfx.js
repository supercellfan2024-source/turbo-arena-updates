// Goal explosions that actually look like what their names say. Each effect builds real meshes (stars, rocks,
// bolts, a tree, cubes...) on top of the particle system. `c` carries the view and helpers from goalEffect().
import * as THREE from 'three';
const V3 = THREE.Vector3, ADD = THREE.AdditiveBlending;
const mk = (color, op = 1, extra = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: ADD, depthWrite: false, ...extra });
const ease = f => 1 - (1 - f) ** 3;

function anim(c, obj, dur, cb) { // like fxObject, but the callback also gets dt and the elapsed time
  let last = 0; c.view.fxObject(obj, dur, f => { const dt = (f - last) * dur; last = f; cb(f, dt, f * dur); });
}
function glowTexture(stops) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(cv);
}

export const GOALFX = {
  // a star swells, shakes, collapses inward, then blows apart with a shock sphere, rays and debris
  supernova(c) {
    const { view, p, k, fx, rnd, at_ } = c, T1 = 1.35;
    const star = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), mk(0xffb347, .35, { side: THREE.BackSide }));
    star.position.copy(p).add(new V3(0, 4 * k, 0)); halo.position.copy(star.position); view.root.add(halo);
    anim(c, star, T1, (f, dt, t) => {
      const s = (1.2 + 8 * f * f) * k, sh = Math.sin(t * 70) * .18 * f * k; star.scale.setScalar(s + sh); halo.scale.setScalar(s * 1.5 + sh);
      star.material.color.setHSL(.13 - .12 * f, 1, .9 - .35 * f); halo.material.opacity = .25 + .3 * f;
      if (f > .99) view.root.remove(halo);
    });
    for (let i = 0; i < 300; i++) at_(() => { // matter falls into the core
      const d = new V3().randomDirection(), r = (22 + Math.random() * 20) * k;
      fx.emit(star.position.clone().addScaledVector(d, r), d.clone().multiplyScalar(-r / .75), i % 3 ? 0xffd36b : 0xff7a2a, .72);
    }, i * T1 * .8 / 300);
    at_(() => { // collapse and detonate
      const o = star.position.clone();
      view.flash(o, 0xffffff, 3200 * k, 1); view.flash(o, 0xffb347, 1800 * k, 1.6);
      for (const [col, size, dur, op] of [[0xffffff, 70, 1.0, .55], [0xffb347, 95, 1.5, .3], [0xff4a1f, 120, 2.0, .18]]) {
        const sh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), mk(col, op)); sh.position.copy(o);
        view.fxObject(sh, dur, f => { sh.scale.setScalar(2 + size * k * ease(f)); sh.material.opacity = op * (1 - f) ** 1.4; });
      }
      [[0, 0xffffff], [.9, 0xffd36b], [-.9, 0xff7a2a], [1.57, 0xffffff]].forEach(([tilt, col], i) => view.ring(o, col, (62 + i * 14) * k, 1.3 + i * .2, tilt, i * .05));
      for (let r = 0; r < 44; r++) { const d = new V3().randomDirection(), sp = (60 + Math.random() * 50) * k; // rays
        for (let j = 0; j < 18; j++) fx.emit(o.clone().addScaledVector(d, j * 1.1 * k), d.clone().multiplyScalar(sp), r % 2 ? 0xffffff : 0xffd36b, .55 + j * .01); }
      fx.burst(o, 0xffffff, 700, 85 * k, 1.5); fx.burst(o, 0xffc400, 800, 52 * k, 2.4); fx.burst(o, 0xff5a1f, 600, 36 * k, 3, 3, true);
      for (let j = 0; j < 160; j++) fx.emit(o, new V3().randomDirection().multiplyScalar((12 + Math.random() * 30) * k), 0xff3b1a, 3.2 + Math.random(), 4 * k); // embers
      if (k === 1) view.shake = 2.6;
    }, T1);
    return null;
  },

  // rocks fall out of the sky on fire and hit the ground: crater, shock ring, flying debris
  meteor(c) {
    const { view, p, k, fx, rnd, at_ } = c;
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x2b1b14, emissive: 0xff4a10, emissiveIntensity: 1.6, roughness: .95, flatShading: true });
    const grav = new V3(0, -60 * k, 0);
    const chunk = (pos, power) => { // debris piece with real gravity and a bounce
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry((.3 + Math.random() * .5) * k, 0), rockMat), v = new V3(rnd(power), (.4 + Math.random()) * power * .7, rnd(power)); m.position.copy(pos);
      anim(c, m, 2.4, (f, dt) => { v.addScaledVector(grav, dt); m.position.addScaledVector(v, dt); if (m.position.y < .3) { m.position.y = .3; v.y *= -.4; v.x *= .7; v.z *= .7; } m.rotation.x += dt * 6; m.rotation.z += dt * 4; if (f > .75) m.scale.setScalar((1 - f) * 4); if (Math.random() < .3 && f < .6) fx.emit(m.position, new V3(rnd(2), 2, rnd(2)), 0xff7a2a, .4); });
    };
    const impact = (to, big) => {
      const s = big ? 1 : .5;
      view.flash(to.clone().add(new V3(0, 3 * k, 0)), 0xff7a2a, 900 * k * s, .6);
      view.ring(to, 0xffb347, 34 * k * s, .9); view.ring(to, 0xff5a1f, 22 * k * s, .7, 0, .05);
      fx.burst(to, 0xff6a1f, 260 * s, 26 * k, 1.5, 8 * k, true); fx.burst(to, 0xffe08a, 90 * s, 40 * k, .6); fx.burst(to, 0xff3010, 140 * s, 14 * k, 2, -2);
      for (let i = 0; i < (big ? 14 : 5); i++) chunk(to.clone().add(new V3(0, 1, 0)), (big ? 32 : 20) * k);
      const hole = new THREE.Mesh(new THREE.CircleGeometry((big ? 7 : 3.4) * k, 28), new THREE.MeshBasicMaterial({ color: 0x120804, transparent: true, opacity: .8, depthWrite: false }));
      const heat = new THREE.Mesh(new THREE.CircleGeometry((big ? 9 : 4.4) * k, 28), mk(0xff5a1f, .8));
      for (const d of [hole, heat]) { d.rotation.x = -Math.PI / 2; d.position.copy(to).setY(.07); }
      view.fxObject(hole, 4, f => { hole.material.opacity = .8 * (1 - f) ** 2; }); view.fxObject(heat, 2.2, f => { heat.material.opacity = .8 * (1 - f) ** 1.5; heat.scale.setScalar(1 + f * .5); });
      view.pillar(to, 0xff7a2a, 26 * k * s, 2.2 * k * s, .9);
      if (big && k === 1) view.shake = Math.max(view.shake, 1.5);
    };
    const drop = (delay, big, off) => at_(() => {
      const geo = new THREE.IcosahedronGeometry((big ? 4.2 : 1.8) * k, 1), pa = geo.attributes.position;
      for (let i = 0; i < pa.count; i++) pa.setXYZ(i, pa.getX(i) * (.8 + Math.random() * .4), pa.getY(i) * (.8 + Math.random() * .4), pa.getZ(i) * (.8 + Math.random() * .4));
      geo.computeVertexNormals();
      const rock = new THREE.Mesh(geo, rockMat), to = p.clone().add(off).setY(0), from = to.clone().add(new V3(-30 * k - rnd(8 * k), 60 * k, rnd(14 * k))), dur = big ? 1.05 : .8;
      anim(c, rock, dur, (f, dt) => {
        rock.position.lerpVectors(from, to, f * f * .35 + f * .65); rock.rotation.x += dt * 5; rock.rotation.y += dt * 3;
        for (let i = 0; i < (big ? 16 : 7); i++) fx.emit(rock.position.clone().add(new V3(rnd(2.4 * k), rnd(2.4 * k), rnd(2.4 * k))), new V3(rnd(5), 8 * k, rnd(5)), i % 2 ? 0xffb340 : 0xff5a1f, .9 + Math.random() * .6, (big ? 5 : 3) * k);
      });
      at_(() => impact(to, big), dur);
    }, delay);
    drop(0, true, new V3(0, 0, 0));
    [[.25, -14, 8], [.4, 16, -6], [.55, -24, -10], [.7, 26, 10], [.8, 6, 16], [.95, -6, -14]].forEach(([d, x, z]) => drop(d, false, new V3(x * k, 0, z * k)));
    for (let i = 0; i < 40; i++) at_(() => fx.emit(p.clone().add(new V3(rnd(60 * k), 50 * k + Math.random() * 40 * k, rnd(30 * k))), new V3(10 * k, -26 * k, 0), 0xffa040, .7), i * .02); // streaks in the sky
    return null;
  },

  // real jagged bolts from a storm sky, forks, ground arcs and a thunderclap
  lightning(c) {
    const { view, p, k, fx, rnd, at_ } = c;
    const bolt = (from, to, w, dur, depth = 0) => {
      const pts = [from.clone()], n = 18;
      for (let i = 1; i < n; i++) { const t = i / n, q = from.clone().lerp(to, t), j = (1 - t * .6) * 9 * k; q.x += rnd(j); q.z += rnd(j); pts.push(q); }
      pts.push(to.clone());
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', .05), g = new THREE.Group();
      const core = new THREE.Mesh(new THREE.TubeGeometry(curve, 70, w, 5), mk(0xffffff, 1)), glow = new THREE.Mesh(new THREE.TubeGeometry(curve, 70, w * 4.5, 6), mk(0x6aa4ff, .38));
      g.add(glow, core);
      if (depth < 1) for (let b = 0; b < 4; b++) { const at = pts[3 + Math.floor(Math.random() * (n - 8))], end = at.clone().add(new V3(rnd(34 * k), -(10 + Math.random() * 22) * k, rnd(34 * k))); end.y = Math.max(.3, end.y); bolt(at, end, w * .45, dur, depth + 1); }
      anim(c, g, dur, f => { const fl = Math.sin(f * 90) > -.35 ? 1 : .25; core.material.opacity = fl * (1 - f) ** .8; glow.material.opacity = .38 * fl * (1 - f); });
    };
    const strike = (delay, off, w, last) => at_(() => {
      const to = p.clone().add(off).setY(0), from = to.clone().add(new V3(rnd(30 * k), 88 * k, rnd(20 * k)));
      bolt(from, to, w, last ? .55 : .3);
      view.flash(to.clone().add(new V3(0, 40 * k, 0)), 0xcfe0ff, (last ? 2600 : 1200) * k, last ? .5 : .25); view.flash(to.clone().add(new V3(0, 4 * k, 0)), 0x8fb6ff, 700 * k, .3);
      view.ring(to, 0xbfd8ff, (last ? 44 : 20) * k, .6); fx.burst(to, 0xffffff, last ? 220 : 80, (last ? 36 : 22) * k, .7, 4 * k); fx.burst(to, 0x6aa4ff, last ? 220 : 70, 20 * k, 1, 2 * k, true);
      for (let a = 0; a < (last ? 14 : 5); a++) { // arcs crawling over the ground
        let q = to.clone().setY(.2), ang = Math.random() * 6.28; const pts = [q.clone()];
        for (let s = 0; s < 8; s++) { ang += rnd(1.4); q = q.clone().add(new V3(Math.cos(ang) * 2.6 * k, 0, Math.sin(ang) * 2.6 * k)); pts.push(q); }
        const arc = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, .12 * k, 4), mk(0xcfe0ff, .9));
        view.fxObject(arc, .35, f => { arc.material.opacity = (Math.sin(f * 60) > 0 ? 1 : .3) * (1 - f); });
      }
      if (last && k === 1) view.shake = 2;
    }, delay);
    [[0, [-18, 0, 6], .3], [.16, [20, 0, -8], .3], [.3, [-6, 0, -14], .34], [.46, [12, 0, 12], .3], [.62, [-26, 0, -4], .3], [.78, [28, 0, 6], .3]].forEach(([d, o, w]) => strike(d, new V3(o[0] * k, 0, o[2] * k), w * k, false));
    strike(1.0, new V3(0, 0, 0), .9 * k, true);
    for (let i = 0; i < 14; i++) at_(() => view.flash(p.clone().add(new V3(rnd(50 * k), 70 * k, rnd(30 * k))), 0x9fc0ff, 500 * k, .12), i * .09); // sky flicker
    return null;
  },

  // a black sphere with a burning accretion disc sucks everything in, then bursts into jets
  blackhole(c) {
    const { view, p, k, fx, rnd, at_ } = c, T = 3.2, R = 4.6 * k, centre = p.clone().add(new V3(0, 6 * k, 0));
    const grp = new THREE.Group(); grp.position.copy(centre);
    const hole = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    const discTex = glowTexture([[0, 'rgba(0,0,0,0)'], [.38, 'rgba(0,0,0,0)'], [.45, 'rgba(255,240,200,1)'], [.58, 'rgba(255,150,40,.9)'], [.78, 'rgba(190,60,255,.5)'], [1, 'rgba(60,0,120,0)']]);
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mk(0xffffff, 1, { map: discTex, side: THREE.DoubleSide })), disc2 = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mk(0xffffff, .8, { map: discTex, side: THREE.DoubleSide }));
    disc.rotation.x = -Math.PI / 2 + .45; disc2.rotation.set(0, 0, 0); disc2.rotation.x = .25;
    const ph = new THREE.Mesh(new THREE.RingGeometry(1.02, 1.12, 64), mk(0xfff2d0, .9, { side: THREE.DoubleSide })); // photon ring (lensing)
    grp.add(hole, disc, disc2, ph);
    anim(c, grp, T, (f, dt, t) => {
      const grow = Math.min(1, t / .6) , die = f > .82 ? Math.max(0, 1 - (f - .82) / .08) : 1, s = R * ease(grow) * die;
      hole.scale.setScalar(s); disc.scale.setScalar(s * 3.6); disc2.scale.setScalar(s * 3.1); ph.scale.setScalar(s); ph.quaternion.copy(view.camera.quaternion);
      disc.rotation.z += dt * 4; disc2.rotation.z -= dt * 3;
      if (t > .5 && f < .82) for (let i = 0; i < 9; i++) { // things spiral in
        const a = Math.random() * 6.283, r = (13 + Math.random() * 22) * k, pos = centre.clone().add(new V3(Math.cos(a) * r, rnd(10 * k), Math.sin(a) * r));
        const inward = new V3(centre.x - pos.x, centre.y - pos.y, centre.z - pos.z).multiplyScalar(1.5), tang = new V3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(r * 1.5);
        fx.emit(pos, inward.add(tang), i % 3 ? 0xc27bff : i % 3 === 1 ? 0xffb347 : 0xffffff, .8);
      }
    });
    view.flash(centre, 0x9d4dff, 700 * k, T * .8);
    view.ring(p.clone().setY(.2), 0x9d4dff, 30 * k, 2.4, 0, .2); view.ring(p.clone().setY(.2), 0xffb347, 20 * k, 2, 0, .5);
    at_(() => { // collapse: shock, jets along the spin axis
      view.flash(centre, 0xffffff, 3000 * k, .8); view.ring(centre, 0xffffff, 70 * k, 1.3); view.ring(centre, 0xc27bff, 90 * k, 1.8, 1.1, .1); view.ring(centre, 0xffb347, 60 * k, 1.5, -1.1, .15);
      const sh = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 22), mk(0xb15cff, .5)); sh.position.copy(centre);
      view.fxObject(sh, 1.2, f => { sh.scale.setScalar(2 + 80 * k * ease(f)); sh.material.opacity = .5 * (1 - f) ** 1.5; });
      for (const dir of [1, -1]) for (let i = 0; i < 160; i++) fx.emit(centre.clone(), new V3(rnd(6 * k), dir * (50 + Math.random() * 70) * k, rnd(6 * k)), i % 2 ? 0xffffff : 0xb15cff, .9 + Math.random() * .6);
      fx.burst(centre, 0xffffff, 400, 55 * k, 1.4); fx.burst(centre, 0xb15cff, 500, 38 * k, 2, 0, true);
      if (k === 1) view.shake = 2.2;
    }, T * .83);
    return null;
  },

  // a cherry tree blooms where the ball went in, sheds petals in the wind, then fades away
  sakura(c) {
    const { view, p, k, fx, rnd } = c, T = 4.2, ground = new V3(p.x, 0, p.z);
    const tree = new THREE.Group(); tree.position.copy(ground);
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a2c1d, roughness: .9 }), bloom = new THREE.MeshStandardMaterial({ color: 0xffb7d1, emissive: 0xff7fb0, emissiveIntensity: .45, roughness: .8, flatShading: true });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.55 * k, 1 * k, 10 * k, 8), wood); trunk.position.y = 5 * k; tree.add(trunk);
    for (const [a, l] of [[.7, 6], [-.7, 6.5], [1.9, 5], [-2.2, 5.5]]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(.18 * k, .38 * k, l * k, 6), wood); b.position.set(Math.sin(a) * l * .35 * k, 9.5 * k + l * .25 * k, Math.cos(a) * l * .2 * k); b.rotation.z = -Math.sin(a) * .9; b.rotation.x = Math.cos(a) * .5; tree.add(b); }
    const puffs = [];
    for (let i = 0; i < 18; i++) { const r = (2.6 + Math.random() * 2.4) * k, m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), bloom), a = Math.random() * 6.283, d = Math.random() * 7 * k;
      m.position.set(Math.cos(a) * d, (13 + Math.random() * 5) * k, Math.sin(a) * d); m.userData = { delay: .2 + Math.random() * .25, full: m.position.clone() }; m.scale.setScalar(.001); tree.add(m); puffs.push(m); }
    const petalMat = new THREE.MeshBasicMaterial({ color: 0xffc2d8, side: THREE.DoubleSide }), petalGeo = new THREE.CircleGeometry(.5 * k, 5).scale(1, .65, 1), petals = [];
    let spawnAcc = 0;
    const wind = new V3(7 * k, 0, 2 * k);
    anim(c, tree, T, (f, dt, t) => {
      trunk.scale.y = Math.max(.001, ease(Math.min(1, f / .14))); trunk.position.y = 5 * k * trunk.scale.y;
      const fade = f > .86 ? Math.max(0, 1 - (f - .86) / .14) : 1;
      for (const m of puffs) { const s = ease(Math.min(1, Math.max(0, (f - m.userData.delay) / .16))) * fade; m.scale.setScalar(Math.max(.001, s)); m.rotation.y += dt * .3; }
      tree.scale.set(1, fade || .001, 1); tree.position.y = 0;
      if (f > .22 && f < .86) { spawnAcc += dt * 120; while (spawnAcc > 1) { spawnAcc--;
        const m = new THREE.Mesh(petalGeo, petalMat), a = Math.random() * 6.283, d = Math.random() * 8 * k; m.position.set(ground.x + Math.cos(a) * d, (11 + Math.random() * 8) * k, ground.z + Math.sin(a) * d);
        m.userData = { v: new V3(rnd(3 * k), -(2.2 + Math.random() * 2.2) * k, rnd(3 * k)), ph: Math.random() * 6.283, spin: new V3(rnd(6), rnd(6), rnd(6)), age: 0 }; view.root.add(m); petals.push(m); } }
      for (let i = petals.length - 1; i >= 0; i--) { const m = petals[i], u = m.userData; u.age += dt;
        const gust = f > .55 ? Math.sin(t * 1.4) * 5 * k : 0;
        m.position.x += (u.v.x + wind.x * (.5 + Math.sin(u.age * 2 + u.ph) * .4) + Math.cos(u.age * 3 + u.ph) * 2 * k) * dt; m.position.y += (u.v.y + (f > .55 ? 1.2 * k : 0)) * dt; m.position.z += (u.v.z + wind.z + Math.sin(u.age * 2.4 + u.ph) * 3 * k + gust) * dt;
        m.rotation.x += u.spin.x * dt; m.rotation.y += u.spin.y * dt; m.rotation.z += u.spin.z * dt;
        if (m.position.y < .15) { m.position.y = .15; u.v.set(0, 0, 0); u.spin.multiplyScalar(0); u.age += dt * 2; m.scale.multiplyScalar(1 - dt * .8); }
        if (u.age > 5 || m.scale.x < .05 || f >= .999) { view.root.remove(m); petals.splice(i, 1); } }
      if (f >= .999) for (const m of petals) view.root.remove(m);
    });
    view.flash(ground.clone().add(new V3(0, 14 * k, 0)), 0xff9ac8, 500 * k, 1.6);
    view.ring(ground.clone().setY(.2), 0xff9ac8, 30 * k, 1.4); view.ring(ground.clone().setY(.2), 0xffffff, 18 * k, 1, 0, .1);
    fx.burst(ground.clone().add(new V3(0, 14 * k, 0)), 0xffb3d4, 160, 12 * k, 2.4, 1 * k, true);
    return null;
  },

  // an 8-bit explosion: bouncing cubes, square shock rings and a pop-up GOAL! sign
  pixel(c) {
    const { view, p, k, fx, rnd, at_ } = c, T = 3.6, pal = [0x3cff7a, 0xff3cac, 0x35b6ff, 0xffe03c, 0xffffff, 0xff7a2a], N = 170;
    const cubes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), N), dummy = new THREE.Object3D(), st = [];
    for (let i = 0; i < N; i++) { cubes.setColorAt(i, new THREE.Color(pal[i % pal.length])); st.push({ pos: p.clone(), v: new V3(rnd(40 * k), (14 + Math.random() * 40) * k, rnd(40 * k)), s: (.7 + Math.random() * 1.1) * k, r: new V3(rnd(6), rnd(6), rnd(6)), rot: new V3() }); }
    cubes.frustumCulled = false; const g = new THREE.Group(); g.add(cubes);
    anim(c, g, T, (f, dt) => {
      st.forEach((o, i) => { o.v.y -= 55 * k * dt; o.pos.addScaledVector(o.v, dt); if (o.pos.y < o.s / 2) { o.pos.y = o.s / 2; o.v.y *= -.55; o.v.x *= .8; o.v.z *= .8; if (Math.abs(o.v.y) < 3) o.v.y = 0; }
        o.rot.addScaledVector(o.r, dt * (o.v.y ? 1 : 0)); dummy.position.copy(o.pos); dummy.rotation.set(Math.round(o.rot.x / 1.5708) * 1.5708, Math.round(o.rot.y / 1.5708) * 1.5708, 0);
        dummy.scale.setScalar(o.s * (f > .8 ? (1 - f) / .2 : 1)); dummy.updateMatrix(); cubes.setMatrixAt(i, dummy.matrix); });
      cubes.instanceMatrix.needsUpdate = true;
    });
    // square rings, like a retro shock wave
    [[0x3cff7a, 40, .9, 0], [0xff3cac, 56, 1.2, .12], [0x35b6ff, 74, 1.5, .24]].forEach(([col, size, dur, delay]) => at_(() => {
      const m = new THREE.Mesh(new THREE.RingGeometry(.9, 1, 4, 1, Math.PI / 4), mk(col, .95, { side: THREE.DoubleSide })); m.position.copy(p).setY(.3); m.rotation.x = -Math.PI / 2;
      view.fxObject(m, dur, f => { m.scale.setScalar(1 + size * k * ease(f)); m.material.opacity = (1 - f) * .95; });
    }, delay));
    // pixel font sign
    const cv = document.createElement('canvas'); cv.width = 72; cv.height = 22; const x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
    x.font = 'bold 20px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#000'; x.fillText('GOAL!', 37, 13); x.fillStyle = '#fff'; x.fillText('GOAL!', 36, 12);
    const tex = new THREE.CanvasTexture(cv); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })); sign.position.copy(p).add(new V3(0, 13 * k, 0)); sign.renderOrder = 10;
    anim(c, sign, T * .85, (f, dt, t) => { const pop = f < .12 ? ease(f / .12) * 1.25 : 1.25 - .25 * Math.min(1, (f - .12) / .1); const s = 30 * k * pop * (f > .85 ? (1 - f) / .15 : 1); sign.scale.set(s, s * 22 / 72, 1);
      sign.position.y = p.y + (13 + Math.sin(t * 6) * .8) * k; sign.material.color.setHSL((t * 1.3) % 1, .9, .62); });
    fx.burst(p, 0x3cff7a, 120, 30 * k, .9); fx.burst(p, 0xff3cac, 90, 22 * k, 1.1);
    view.flash(p, 0x3cff7a, 700 * k, .6);
    return null;
  },
};
