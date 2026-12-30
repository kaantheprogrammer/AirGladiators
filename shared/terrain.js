// Yükseklik alanı: sunucu çarpışma için, istemci hem çarpışma hem GPU dokusu için kullanır.
import { NEAR_N, NEAR_CELL, FAR_N, FAR_CELL, H_OFFSET, H_SCALE } from './maps.js';

export const NEAR_HALF = (NEAR_N - 1) * NEAR_CELL / 2;
export const FAR_HALF = (FAR_N - 1) * FAR_CELL / 2;
export const BLEND = 2400; // yakın ızgaradan uzak ızgaraya geçiş bandı (m)

export function decodeGrid(bytes) {
  const n = bytes.length / 2, out = new Float32Array(n);
  let q = 0;
  for (let i = 0; i < n; i++) { q = (q + bytes[i] + (bytes[n + i] << 8)) & 65535; out[i] = q / H_SCALE - H_OFFSET; }
  return out;
}

function bilinear(h, n, cell, half, x, z) {
  let u = (x + half) / cell, v = (z + half) / cell;
  u = u < 0 ? 0 : u > n - 1.001 ? n - 1.001 : u; v = v < 0 ? 0 : v > n - 1.001 ? n - 1.001 : v;
  const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * n + i;
  return (h[k] * (1 - fu) + h[k + 1] * fu) * (1 - fv) + (h[k + n] * (1 - fu) + h[k + n + 1] * fu) * fv;
}

export class HeightField {
  constructor(near, far) { this.near = near; this.far = far; this.ground = this.ground.bind(this); }
  raw(x, z) {
    const e = NEAR_HALF - Math.max(Math.abs(x), Math.abs(z));
    if (e >= BLEND) return bilinear(this.near, NEAR_N, NEAR_CELL, NEAR_HALF, x, z);
    const f = bilinear(this.far, FAR_N, FAR_CELL, FAR_HALF, x, z);
    if (e <= 0) return f;
    const t = e / BLEND;
    return f + (bilinear(this.near, NEAR_N, NEAR_CELL, NEAR_HALF, x, z) - f) * t;
  }
  // Zemin yüksekliği (su yüzeyi = 0)
  ground(x, z) { const h = this.raw(x, z); return h > 0 ? h : 0; }
  // a'dan b'ye görüş hattı açık mı?
  clear(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dz), n = Math.min(48, Math.max(3, Math.ceil(d / 220)));
    for (let i = 1; i < n; i++) { const t = i / n; if (a.y + dy * t < this.ground(a.x + dx * t, a.z + dz * t)) return false; }
    return true;
  }
}
