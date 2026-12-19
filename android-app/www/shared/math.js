// Minimal vector/quaternion helpers used by the simulation (server and client).
export const V = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const add = (a, b) => V(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z);
export const mul = (a, s) => V(a.x * s, a.y * s, a.z * s);
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const len = a => Math.hypot(a.x, a.y, a.z);
export const norm = a => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : V(); };
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const addTo = (a, b, s = 1) => { a.x += b.x * s; a.y += b.y * s; a.z += b.z * s; };

export const Q = (x = 0, y = 0, z = 0, w = 1) => ({ x, y, z, w });
export const qAxis = (axis, ang) => { const s = Math.sin(ang / 2); return Q(axis.x * s, axis.y * s, axis.z * s, Math.cos(ang / 2)); };
export const qMul = (a, b) => Q(
  a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z);
export const qNorm = q => { const l = Math.hypot(q.x, q.y, q.z, q.w) || 1; return Q(q.x / l, q.y / l, q.z / l, q.w / l); };
export const qConj = q => Q(-q.x, -q.y, -q.z, q.w);
export const rot = (q, v) => {
  const u = V(q.x, q.y, q.z);
  const t = mul(cross(u, v), 2);
  return add(add(v, mul(t, q.w)), cross(u, t));
};
// Integrate orientation by a world-space angular velocity.
export const qIntegrate = (q, w, dt) => {
  const l = len(w);
  return l < 1e-6 ? q : qNorm(qMul(qAxis(mul(w, 1 / l), l * dt), q));
};
