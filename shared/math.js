// Sunucu ve istemcinin paylaştığı küçük matematik yardımcıları.
export const DEG = Math.PI / 180;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const sat = v => v < 0 ? 0 : v > 1 ? 1 : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const wrapPi = a => { a = (a + Math.PI) % (Math.PI * 2); return a < 0 ? a + Math.PI : a - Math.PI; };

export const V = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const mad = (a, b, s) => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const len = a => Math.hypot(a.x, a.y, a.z);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const norm = a => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };

// Kuaterniyon {x,y,z,w}; gövde eksenleri: ileri = -Z, yukarı = +Y, sağ = +X
export const qRight = q => ({ x: 1 - 2 * (q.y * q.y + q.z * q.z), y: 2 * (q.x * q.y + q.w * q.z), z: 2 * (q.x * q.z - q.w * q.y) });
export const qUp = q => ({ x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) });
export const qFwd = q => ({ x: -2 * (q.x * q.z + q.w * q.y), y: -2 * (q.y * q.z - q.w * q.x), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) });
export function qRot(q, v) {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return { x: v.x + q.w * tx + q.y * tz - q.z * ty, y: v.y + q.w * ty + q.z * tx - q.x * tz, z: v.z + q.w * tz + q.x * ty - q.y * tx };
}
// Dünya ekseninde açısal hız (o*dt) uygula
export function qIntegrate(q, ox, oy, oz) {
  const a = Math.hypot(ox, oy, oz);
  if (a < 1e-9) return q;
  const s = Math.sin(a / 2) / a, x = ox * s, y = oy * s, z = oz * s, w = Math.cos(a / 2);
  const r = {
    x: w * q.x + x * q.w + y * q.z - z * q.y, y: w * q.y - x * q.z + y * q.w + z * q.x,
    z: w * q.z + x * q.y - y * q.x + z * q.w, w: w * q.w - x * q.x - y * q.y - z * q.z,
  };
  const l = Math.hypot(r.x, r.y, r.z, r.w);
  r.x /= l; r.y /= l; r.z /= l; r.w /= l;
  return r;
}
export const qFromYaw = yaw => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
// Verilen yatay yöne (x,z) bakan yönelim
export const qLook = (x, z) => qFromYaw(Math.atan2(-x, -z));
export function qSlerp(a, b, t) {
  let d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w, s = 1;
  if (d < 0) { d = -d; s = -1; }
  let k0 = 1 - t, k1 = t;
  if (d < 0.9995) { const th = Math.acos(d), sn = Math.sin(th); k0 = Math.sin((1 - t) * th) / sn; k1 = Math.sin(t * th) / sn; }
  const r = { x: a.x * k0 + b.x * k1 * s, y: a.y * k0 + b.y * k1 * s, z: a.z * k0 + b.z * k1 * s, w: a.w * k0 + b.w * k1 * s };
  const l = Math.hypot(r.x, r.y, r.z, r.w);
  return { x: r.x / l, y: r.y / l, z: r.z / l, w: r.w / l };
}
// Mermi/füze önleme süresi: göreli konum r, göreli hız v, mermi hızı s
export function interceptTime(r, v, s) {
  const a = dot(v, v) - s * s, b = 2 * dot(r, v), c = dot(r, r);
  if (Math.abs(a) < 1e-6) return b < 0 ? -c / b : -1;
  const d = b * b - 4 * a * c;
  if (d < 0) return -1;
  const q = Math.sqrt(d), t1 = (-b - q) / (2 * a), t2 = (-b + q) / (2 * a), lo = Math.min(t1, t2), hi = Math.max(t1, t2);
  return lo > 0 ? lo : hi > 0 ? hi : -1;
}
