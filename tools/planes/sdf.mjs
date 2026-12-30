// İşaretli uzaklık alanı: gövde parçaları yumuşak birleşir, hava alıkları ve kokpit gerçekten oyulur.
const catm = (a, b, c, d, t) => { const m1 = (c - a) / 2, m2 = (d - b) / 2, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * c + (t3 - t2) * m2; };
export const norm6 = s => [s[0], s[1], s[2], s[3] ?? s[2], s[4] ?? s[3] ?? s[2], s[5] ?? 2, s[6] ?? 0];
// Kesit istasyonları [z, y, yarıGenişlik, üst, alt, üs, x] → sürekli fonksiyon
export function loftFn(S) {
  S = S.map(norm6); const z0 = S[0][0], z1 = S.at(-1)[0], n = Math.ceil((z1 - z0) / 0.01) + 1, T = new Float64Array(n * 6); let i = 0;
  for (let k = 0; k < n; k++) { const z = Math.min(z1, z0 + k * 0.01); while (i < S.length - 2 && z > S[i + 1][0]) i++; const a = S[Math.max(0, i - 1)], b = S[i], c = S[i + 1], d = S[Math.min(S.length - 1, i + 2)], t = (z - b[0]) / (c[0] - b[0]); for (let j = 1; j < 7; j++) { const v = catm(a[j], b[j], c[j], d[j], t); T[k * 6 + j - 1] = j === 5 ? Math.max(1.15, v) : j > 1 && j < 5 ? Math.max(0.004, v) : v; } }
  const o = new Float64Array(6); return { z0, z1, at(z) { const f = Math.min(n - 1.001, Math.max(0, (z - z0) / 0.01)), k = f | 0, t = f - k; for (let j = 0; j < 6; j++) o[j] = T[k * 6 + j] * (1 - t) + T[k * 6 + 6 + j] * t; return o; } };
}
function loft(op) {
  const L = loftFn(op.s), R = op.rake, rn = R ? 1 / Math.hypot(1, R[2], R[4] || 0) : 0, reach = 0.5;
  const one = (x, y, z, q) => { const dx = Math.abs(x - q[5]) / q[1], up = y > q[0], dy = Math.abs(y - q[0]) / (up ? q[2] : q[3]), e = q[4]; const r = Math.pow(Math.pow(dx, e) + Math.pow(dy, e), 1 / e); if (r < 1e-4) return -Math.min(q[1], q[2], q[3]);
    const g = Math.pow(r, 1 - e), gx = g * Math.pow(dx, e - 1) / q[1], gy = g * Math.pow(dy, e - 1) / (up ? q[2] : q[3]); return (r - 1) / Math.max(1e-6, Math.hypot(gx, gy)); };
  return (x, y, z) => { if (z < L.z0 - reach || z > L.z1 + reach) return 9; const q = L.at(z); let d = one(x, y, z, q); if (op.mirror && x < q[1] + 0.6) d = Math.min(d, one(-x, y, z, q));
    const ez = Math.max(L.z0 - z, z - L.z1); if (ez > 0) d = d > 0 ? Math.hypot(d, ez) : ez; else d = Math.max(d, ez); if (R) { const p = (R[1] + (R[0] - y) * R[2] + (R[4] ? (x - R[3]) * R[4] : 0) - z) * rn, h = Math.max(.045 - Math.abs(d - p), 0) / .045; d = Math.max(d, p) + h * h * .01125; } return d; };
}
// Kanat kesiti kalınlığı (NACA 00xx, keskinleştirilmiş)
export const foil = t => 5 * (0.262 * Math.sqrt(t) - 0.0915 * t - 0.3516 * t * t + 0.2843 * t * t * t - 0.1036 * t ** 4);
// Kanat kökü: kanadın içinden başlayıp gövdeyle birleşen dolgu. İstasyon [x, y, hücumZ, veter, kalınlık]
function blade(op) {
  const S = op.s, seg = []; let acc = 0; for (let i = 0; i < S.length - 1; i++) { const a = S[i], b = S[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 1e-6) continue; seg.push({ a, b, ux: dx / l, uy: dy / l, l, acc }); acc += l; }
  const up = op.upto, sh = op.shrink ?? 0.012;
  const ev = (x, y, z) => { let best = 9; for (let i = 0; i < seg.length; i++) { const { a, b, ux, uy, l, acc } = seg[i], rx = x - a[0], ry = y - a[1]; let s = rx * ux + ry * uy; const n = Math.abs(-rx * uy + ry * ux); let over = 0; if (s < 0) { if (i > 0) continue; over = -s; s = 0; } else if (s > l) { if (i < seg.length - 1) continue; over = s - l; s = l; } over = Math.max(over, acc + s - up);
      const k = s / l, le = a[2] + (b[2] - a[2]) * k, c = a[3] + (b[3] - a[3]) * k, th = a[4] + (b[4] - a[4]) * k, t = Math.min(1, Math.max(0, (z - le) / c)), h = foil(t) * th * c - sh, out = Math.max(le - z, z - le - c, over, 0), d = n - h; best = Math.min(best, out > 0 ? Math.hypot(Math.max(d, 0), out) : d); } return best; };
  const z0 = Math.min(...S.map(s => s[2])) - 0.5, z1 = Math.max(...S.map(s => s[2] + s[3])) + 0.5; return (x, y, z) => z < z0 || z > z1 ? 9 : ev(x, y, z);
}
export function field(ops) {
  const F = ops.map(o => ({ ...o, f: o.t === 'blade' ? blade(o) : loft(o) })); const out = [0, 0];
  return (x, y, z) => { x = Math.abs(x); let d = 9, m = 0; for (const o of F) { const e = o.f(x, y, z), k = o.k ?? 0.05;
      if (o.op === 'sub') { if (e > 0.6) continue; const n = -e; if (n > d - 0.004) m = o.mat ?? 255; const h = Math.max(k - Math.abs(d - n), 0) / k; d = Math.max(d, n) + h * h * k * 0.25; }
      else { if (e < d) m = o.mat ?? 0; const h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - h * h * k * 0.25; } } out[0] = d; out[1] = m; return out; };
}
// Yarım gövde için yüzey ağı (x ≥ 0). Köşeler alana izdüşürülür, normaller alanın eğiminden gelir.
export function surfaceNets(f, [X, y0, y1, z0, z1], [hx, hy, hz]) {
  const nx = Math.ceil(X / hx) + 2, ny = Math.ceil((y1 - y0) / hy) + 2, nz = Math.ceil((z1 - z0) / hz) + 2, gx = i => (i - 0.5) * hx, gy = j => y0 + j * hy, gz = k => z0 + k * hz;
  const V = new Float32Array(nx * ny * nz), id = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) V[id(i, j, k)] = f(gx(i), gy(j), gz(k))[0];
  const vi = new Int32Array(nx * ny * nz).fill(-1), P = [], N = [], M = [];
  const grad = (x, y, z, e = 0.006) => { const a = f(x + e, y, z)[0] - f(x - e, y, z)[0], b = f(x, y + e, z)[0] - f(x, y - e, z)[0], c = f(x, y, z + e)[0] - f(x, y, z - e)[0]; return [a / (2 * e), b / (2 * e), c / (2 * e)]; };
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0; for (let c = 0; c < 8; c++) if (V[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))] < 0) mask |= 1 << c; if (!mask || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0; for (let c = 0; c < 8; c++) for (const b of [1, 2, 4]) { if (c & b) continue; const d = c | b; if ((mask >> c & 1) === (mask >> d & 1)) continue; const va = V[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))], vb = V[id(i + (d & 1), j + (d >> 1 & 1), k + (d >> 2))], t = va / (va - vb); sx += (c & 1) + (b === 1 ? t : 0); sy += (c >> 1 & 1) + (b === 2 ? t : 0); sz += (c >> 2) + (b === 4 ? t : 0); n++; }
    let x = i ? gx(i) + sx / n * hx : 0, y = gy(j) + sy / n * hy, z = gz(k) + sz / n * hz;
    for (let q = 0; q < 3; q++) { const d = f(x, y, z)[0], g = grad(x, y, z), l = g[0] ** 2 + g[1] ** 2 + g[2] ** 2; if (l < 0.05) break; const s = Math.max(-0.5, Math.min(0.5, d / l / hy)) * hy; if (i) x = Math.max(0.001, x - g[0] * s); y -= g[1] * s; z -= g[2] * s; }
    const g = grad(x, y, z, 0.012); if (!i) g[0] = 0; const l = Math.hypot(...g) || 1; vi[id(i, j, k)] = P.length / 3; P.push(x, y, z); N.push(g[0] / l, g[1] / l, g[2] / l); M.push(f(x + g[0] / l * 0.004, y + g[1] / l * 0.004, z + g[2] / l * 0.004)[1]);
  }
  const I = [], quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? I.push(a, c, b, b, c, d) : I.push(a, b, c, b, d, c); };
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const v = V[id(i, j, k)] < 0;
    if (j && k) { const w = V[id(i + 1, j, k)] < 0; if (v !== w) quad(vi[id(i, j - 1, k - 1)], vi[id(i, j, k - 1)], vi[id(i, j - 1, k)], vi[id(i, j, k)], !v); }
    if (i && k) { const w = V[id(i, j + 1, k)] < 0; if (v !== w) quad(vi[id(i - 1, j, k - 1)], vi[id(i - 1, j, k)], vi[id(i, j, k - 1)], vi[id(i, j, k)], !v); }
    if (i && j) { const w = V[id(i, j, k + 1)] < 0; if (v !== w) quad(vi[id(i - 1, j - 1, k)], vi[id(i, j - 1, k)], vi[id(i - 1, j, k)], vi[id(i, j, k)], !v); } }
  return { pos: new Float32Array(P), nor: new Float32Array(N), mat: new Uint8Array(M), idx: new Uint32Array(I) };
}
