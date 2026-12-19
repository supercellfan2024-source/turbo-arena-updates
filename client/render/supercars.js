// Hand-built detail for the five hypercars (Apex GT, Phantom, Reaper, Tronic, Aurora).
// cars.js lays down the shell (body loft, canopy, wheels); each function here adds the part that makes
// the car recognisable: light signatures, intakes, wings, grilles and the lines along the body.
import * as THREE from 'three';

const std = (c, m = .8, r = .3, e = 0, ei = 0) => new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: r, emissive: e, emissiveIntensity: ei });
const M = {
  carbon: std(0x121418, .55, .35), black: std(0x07080a, .3, .6), led: std(0xffffff, 0, .3, 0xdff2ff, 3.2), red: std(0x300000, 0, .4, 0xff1830, 2.6),
  blue: std(0x1b7cff, .6, .35, 0x0a3a8a, .5), cyan: std(0x39d5ff, .2, .3, 0x39d5ff, 1.6), gold: std(0xd9b24a, 1, .25), grey: std(0x5b6168, .8, .4),
};

export const SUPER = {
  // ---- Apex GT: mid-engine coupe, wedge nose, side blade intakes, high ducktail wing ----
  apex({ car, paint, accent, mat, box, loft, span, top, d, nose, rear, THREE: T }) {
    const wing = d.wing;
    // front: slim angular LED eyes, big lower mouth, splitter
    for (const s of [-1, 1]) {
      const hz = nose - .42, [lo, hi] = span(d.body, hz);
      const eye = box(.5, .035, .09, M.led, 0, 0, 0); eye.position.set(s * .5, lo + (hi - lo) * .74, hz + .02); eye.rotation.set(0, s * .22, s * .1); car.add(eye);
      car.add(box(.2, .03, .06, accent, s * .62, lo + (hi - lo) * .74 - .06, hz - .02));
      car.add(box(.34, .13, .08, M.black, s * .5, lo + (hi - lo) * .22, nose - .22));            // corner intakes
      car.add(box(.05, .26, .72, M.black, s * .8, -.02, -.58)); car.add(box(.05, .3, .22, paint, s * .83, .0, -.17));   // side intake and its blade
      car.add(box(.05, .2, .52, M.black, s * .62, top(-1.15) - .04, -1.2));                     // buttress vents
      for (let i = 0; i < 2; i++) car.add(box(.09, .02, .22, M.red, s * (.34 + i * .0), top(-1.82) - .06 - i * .06, -1.88)); // slit tails
      car.add(box(.62, .14, .04, M.black, s * .0, -.02, 0).translateX(0));
    }
    car.add(box(1.0, .2, .06, M.black, 0, span(d.body, nose - .3)[0] + .13, nose - .28));      // lower mouth
    car.add(box(1.25, .03, .22, M.carbon, 0, span(d.body, nose - .2)[0] - .01, nose - .3));
    for (const s of [-1, 1]) car.add(box(.012, .02, .9, M.carbon, s * .12, top(.9) + .01, 1.0)); // hood creases
    // quad exhaust and diffuser
    for (const [x, y] of [[-.36, -.08], [-.2, -.08], [.2, -.08], [.36, -.08]]) { const e = new T.Mesh(new T.CylinderGeometry(.065, .065, .22, 14, 1, true).rotateX(Math.PI / 2), mat.chrome); e.position.set(x, y, rear - .04); car.add(e); }
    car.add(box(1.3, .02, .3, M.carbon, 0, -.26, rear + .1));
    // tall ducktail wing on pylons with painted end plates
    car.add(box(1.62, .04, .36, M.carbon, 0, wing, rear + .22), box(1.62, .03, .1, paint, 0, wing + .05, rear + .12));
    for (const s of [-.45, .45]) car.add(box(.06, wing - .28, .12, M.carbon, s, (wing + .28) / 2 - .02, rear + .26));
    for (const s of [-.82, .82]) car.add(box(.04, .22, .42, paint, s, wing + .02, rear + .22));
    // red brake calipers behind the spokes
    for (const [x, z] of [[.78, 1.15], [-.78, 1.15], [.78, -1.15], [-.78, -1.15]]) car.add(box(.08, .16, .1, M.red, x, -.1, z + .02));
  },

  // ---- Phantom: grand-tourer hypercar, horseshoe grille, chrome C-line, one-piece tail lamp ----
  phantom({ car, paint, accent, mat, box, loft, span, top, d, nose, rear, THREE: T }) {
    const ring = (w, h, t, y, z) => { // horseshoe: chrome frame around a black mesh
      car.add(box(w, t, .08, mat.chrome, 0, y + h / 2, z), box(t, h, .08, mat.chrome, -w / 2, y, z), box(t, h, .08, mat.chrome, w / 2, y, z));
      car.add(box(t * 1.4, t * 1.4, .08, mat.chrome, -w / 2 + t, y - h / 2, z), box(t * 1.4, t * 1.4, .08, mat.chrome, w / 2 - t, y - h / 2, z));
      car.add(box(w - t, h - t, .05, M.black, 0, y, z - .01));
      for (let i = 0; i < 7; i++) car.add(box(w - t * 2, .012, .09, mat.slat, 0, y - h / 2 + (i + .7) * h / 7.6, z + .01));
    };
    const gz = nose - .1, [glo, ghi] = span(d.body, gz); ring(.52, .4, .055, glo + (ghi - glo) * .5, gz + .02);
    car.add(box(.012, .4, .09, mat.chrome, 0, glo + (ghi - glo) * .5, gz + .06));
    // blue front splitter, sills and diffuser
    car.add(box(1.3, .03, .22, M.blue, 0, span(d.body, nose - .2)[0] - .005, nose - .3));
    for (const s of [-1, 1]) {
      car.add(box(.05, .06, 1.9, M.blue, s * .8, -.24, .05)); car.add(box(.34, .05, .08, M.black, s * .62, glo + .22, nose - .2));
      // hooded headlights with an arrow of LEDs
      const hz = nose - .5, [lo, hi] = span(d.body, hz), e = box(.36, .03, .07, M.led, 0, 0, 0); e.position.set(s * .6, lo + (hi - lo) * .72, hz); e.rotation.set(0, s * .25, 0); car.add(e);
      for (let i = 0; i < 4; i++) car.add(box(.05, .02, .03, M.cyan, s * (.46 + i * .08), lo + (hi - lo) * .72 + .035, hz + .07 - i * .02));
      // chrome C-line sweeping over the shoulder, and fender gills
      const curve = new T.CatmullRomCurve3([[.98, .0, .22], [.94, .12, -.2], [.9, .24, -.9], [.84, .3, -1.6]].map(([y, x, z]) => new T.Vector3(s * (.805 + (x - .0) * .0), y - .76 + .0 + 0 * x + .0, z)).map((v, i) => new T.Vector3(v.x, [.16, .26, .3, .3][i], v.z)));
      car.add(new T.Mesh(new T.TubeGeometry(curve, 24, .014, 6), mat.chrome));
      for (let i = 0; i < 4; i++) car.add(box(.03, .1, .035, M.black, s * .81, .06, .62 - i * .08));
      car.add(box(.3, .02, .5, M.black, s * .34, top(.6) + .015, .55));                       // hood NACA
    }
    car.add(box(.3, .15, .02, M.carbon, 0, top(.35) + .05, .0).translateZ(0));
    car.add(box(.6, .1, .06, M.carbon, 0, d.cab[1][1] - .02, -.55));                                // roof scoop
    // single full-width tail lamp, centre badge, big wing
    car.add(box(1.36, .035, .05, M.red, 0, span(d.body, rear + .1)[1] - .09, rear - .005));
    car.add(box(.9, .12, .04, M.black, 0, -.13, rear - .01));
    car.add(box(1.7, .045, .46, paint, 0, d.wing, rear + .3), box(1.7, .03, .08, M.blue, 0, d.wing + .035, rear + .1));
    for (const s of [-.5, .5]) car.add(box(.07, d.wing - .22, .16, M.carbon, s, (d.wing + .2) / 2, rear + .32));
    for (const s of [-.86, .86]) car.add(box(.04, .26, .52, M.blue, s, d.wing + .03, rear + .3));
  },

  // ---- Reaper: track weapon, X headlights, giant roof scoop, floating wing ----
  reaper({ car, paint, accent, mat, box, loft, span, top, d, nose, rear, THREE: T }) {
    const roof = d.cab[1][1], rz = d.cab[1][0];
    for (const s of [-1, 1]) {
      // X-shaped light blades
      const hz = nose - .6, [lo, hi] = span(d.body, hz), y = lo + (hi - lo) * .7;
      for (const a of [-.62, .62]) { const b = box(.42, .035, .06, M.led, 0, 0, 0); b.position.set(s * .5, y, hz + .08); b.rotation.set(0, s * .12, a * s); car.add(b); }
      // wide blue fender pods over the front and rear wheels
      for (const z of [1.15, -1.15]) { const pod = loft([[z - .62, -.14], [z + .62, -.14], [z + .45, .12], [z - .5, .16]], (zz, v) => .26 * (1 - .15 * Math.max(0, v)), M.carbon, 2.6); pod.position.x = s * .74; car.add(pod); car.add(box(.03, .03, 1.0, M.blue, s * .93, .1, z)); }
      // canards, side gills and radiator ducts
      car.add(box(.34, .02, .24, M.blue, s * .94, -.2, nose - .4)); car.add(box(.34, .02, .24, M.blue, s * .78, -.12, nose - .55));
      for (let i = 0; i < 5; i++) car.add(box(.03, .24, .045, M.black, s * .8, .04, -.1 - i * .1));
      car.add(box(.14, .14, .5, M.black, s * .42, top(-1.3) + .02, -1.4));
    }
    car.add(box(1.5, .03, .26, M.blue, 0, span(d.body, nose - .2)[0] - .005, nose - .32));
    // huge roof air intake and dorsal fin
    const scoop = loft([[rz - .5, roof - .02], [rz + .2, roof - .02], [rz + .28, roof + .26], [rz - .1, roof + .3]], () => .21, M.blue, 3); car.add(scoop);
    car.add(box(.3, .16, .06, M.black, 0, roof + .17, rz + .27));
    car.add(loft([[rear + .1, top(rear + .1)], [rear + .2, d.wing - .08], [rear + .9, d.wing - .3], [rz - .5, roof - .02]], () => .035, M.carbon, 2.5));
    // two-plane floating wing
    car.add(box(1.96, .05, .46, M.blue, 0, d.wing, rear + .06), box(1.96, .04, .3, M.carbon, 0, d.wing + .14, rear + .02));
    for (const s of [-.96, .96]) car.add(box(.05, .34, .66, M.carbon, s, d.wing + .06, rear + .06));
    for (const s of [-.62, .62]) car.add(box(.06, d.wing - .3, .08, M.carbon, s, (d.wing + .3) / 2, rear + .2));
    // tail: single stack light, exposed diffuser fins
    car.add(box(.12, .5, .05, M.red, 0, .12, rear - .01));
    for (let i = -3; i <= 3; i++) car.add(box(.025, .16, .5, M.carbon, i * .11, -.2, rear + .2));
  },

  // ---- Tronic: razor wedge, hexagon motifs, Y-shaped light signature ----
  tronic({ car, paint, accent, mat, box, loft, span, top, d, nose, rear, THREE: T }) {
    const hex = (r, len, m, x, y, z, rotX = Math.PI / 2) => { const h = new T.Mesh(new T.CylinderGeometry(r, r, len, 6).rotateX(rotX), m); h.position.set(x, y, z); car.add(h); return h; };
    for (const s of [-1, 1]) {
      const hz = nose - .38, [lo, hi] = span(d.body, hz), y = lo + (hi - lo) * .68;
      // Y signature: stem plus two arms
      const stem = box(.3, .034, .06, M.led, 0, 0, 0); stem.position.set(s * .36, y, hz + .02); stem.rotation.set(0, s * .15, 0); car.add(stem);
      for (const a of [-.5, .5]) { const arm = box(.2, .03, .05, M.led, 0, 0, 0); arm.position.set(s * (.62 + a * .0), y + a * .15, hz - .06); arm.rotation.set(0, s * .3, a); car.add(arm); }
      car.add(box(.05, .06, .05, accent, s * .5, y - .12, hz + .02));
      // giant hexagonal side intakes, hex lamps at the back
      const h = hex(.2, .06, M.black, s * .83, .0, -.55, Math.PI / 2); h.rotation.set(0, 0, Math.PI / 2); h.rotation.y = 0; h.rotation.x = 0; h.rotation.z = Math.PI / 2; h.scale.set(1, 1.6, 1);
      car.add(box(.03, .03, .75, M.cyan, s * .82, -.17, -.05));
      hex(.09, .05, M.red, s * .5, span(d.body, rear + .15)[1] - .1, rear + .01); 
      car.add(box(.34, .08, .06, M.black, s * .5, span(d.body, nose - .2)[0] + .16, nose - .25));
      for (let i = 0; i < 3; i++) car.add(box(.012, .13, .02, accent, s * (.35 + i * .06), span(d.body, nose - .2)[0] + .16, nose - .21));
    }
    car.add(box(1.04, .18, .06, M.black, 0, span(d.body, nose - .25)[0] + .15, nose - .26)); // big centre mouth
    car.add(box(1.3, .03, .22, M.carbon, 0, span(d.body, nose - .2)[0] - .01, nose - .3));
    // hex exhaust cluster, diffuser, roof ridge and wedge wing
    hex(.12, .24, mat.chrome, -.24, -.06, rear - .03); hex(.12, .24, mat.chrome, .24, -.06, rear - .03);
    car.add(box(1.2, .03, .34, M.carbon, 0, -.26, rear + .12));
    car.add(box(1.66, .035, .4, M.carbon, 0, d.wing, rear + .18), box(1.66, .03, .06, accent, 0, d.wing + .02, rear - .03));
    for (const s of [-.6, .6]) car.add(box(.05, d.wing - .26, .12, M.carbon, s, (d.wing + .26) / 2, rear + .24));
    for (const s of [-.83, .83]) car.add(box(.04, .16, .4, M.carbon, s, d.wing + .02, rear + .18));
  },

  // ---- Aurora: flowing bubble-canopy hypercar, ring lamps, centre quad exhaust, split wing ----
  aurora({ car, paint, accent, mat, box, loft, span, top, d, nose, rear, THREE: T }) {
    const ringM = (r, t, m, x, y, z) => { const g = new T.Mesh(new T.TorusGeometry(r, t, 8, 28), m); g.position.set(x, y, z); car.add(g); return g; };
    for (const s of [-1, 1]) {
      const hz = nose - .55, [lo, hi] = span(d.body, hz), y = lo + (hi - lo) * .72;
      const r = ringM(.11, .02, M.led, s * .5, y, hz + .06); r.rotation.y = s * .45; ringM(.05, .02, M.cyan, s * .5, y, hz + .08).rotation.y = s * .45;
      const [rl, rh] = span(d.body, rear + .12); const t = ringM(.1, .022, M.red, s * .5, rl + (rh - rl) * .62, rear + .01); t.rotation.y = Math.PI; ringM(.045, .02, M.red, s * .5, rl + (rh - rl) * .62, rear).rotation.y = Math.PI;
      // flowing accent line and side scoop
      const c = new T.CatmullRomCurve3([new T.Vector3(s * .5, top(1.5) + .02, 1.5), new T.Vector3(s * .62, top(.7) + .03, .75), new T.Vector3(s * .66, d.cab[2][1] - .02, -.2), new T.Vector3(s * .55, top(-1.2) + .02, -1.3)]);
      car.add(new T.Mesh(new T.TubeGeometry(c, 30, .012, 6), accent));
      car.add(box(.05, .16, .6, M.black, s * .76, .06, -.35)); car.add(box(.12, .02, .6, paint, s * .7, .17, -.35));
      car.add(box(.2, .045, .3, M.carbon, s * .58, span(d.body, nose - .2)[0] + .02, nose - .22));
    }
    car.add(box(.1, .02, .9, M.carbon, 0, top(.9) + .01, .95), box(.32, .1, .06, M.black, 0, span(d.body, nose - .25)[0] + .14, nose - .23));
    // four centre exhausts like a pipe organ, narrow diffuser
    for (const [x, y] of [[-.15, -.04], [-.05, -.04], [.05, -.04], [.15, -.04]]) { const e = new T.Mesh(new T.CylinderGeometry(.045, .05, .24, 12, 1, true).rotateX(Math.PI / 2), mat.chrome); e.position.set(x, y, rear - .03); car.add(e); }
    car.add(box(1.0, .02, .3, M.carbon, 0, -.26, rear + .12));
    // split wing: two floating blades with a gap, held by an elegant central pylon
    for (const s of [-1, 1]) { const b = box(.66, .035, .36, M.carbon, s * .42, .5, rear + .28); car.add(b); car.add(box(.03, .16, .4, accent, s * .76, .52, rear + .28)); }
    car.add(box(.08, .26, .22, M.carbon, 0, .36, rear + .32));
  },
};
