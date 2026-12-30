// Uçak modelleri: gerçek ölçülerden, kesit (loft) ve kanat profilleriyle kodda üretilir.
// Eksenler: burun -Z, sağ kanat +X, yukarı +Y. Birim metre.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATMO_GLSL, atmoUniforms } from './atmosphere.js';
import { AIRCRAFT, hardpointPos } from '/shared/aircraft.js';
import { WEAPONS } from '/shared/weapons.js';

// --- Geometri araçları -----------------------------------------------------------
const spow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
function catmull(a, b, c, d, t) { const m1 = (c - a) / 2, m2 = (d - b) / 2, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * c + (t3 - t2) * m2; }
function mk(pos, idx, col = 1) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(col), 3)); return g;
}
// Kesit: [z, y, yarıGenişlik, üstYükseklik, altYükseklik, üs=2, x=0]
function loft(S, { seg = 28, sub = 3, cap0 = false, cap1 = false, col = 1, mirror = false } = {}) {
  S = S.map(s => [s[0], s[1], s[2], s[3] ?? s[2], s[4] ?? s[3] ?? s[2], s[5] ?? 2, s[6] ?? 0]);
  const R = [];
  for (let i = 0; i < S.length - 1; i++) for (let k = 0; k < sub; k++) { const a = S[Math.max(0, i - 1)], b = S[i], c = S[i + 1], d = S[Math.min(S.length - 1, i + 2)], t = k / sub; R.push(b.map((_, j) => j === 0 ? b[0] + (c[0] - b[0]) * t : Math.max(j === 5 ? 1.2 : j > 1 && j < 5 ? 0.004 : -99, catmull(a[j], b[j], c[j], d[j], t)))); }
  R.push(S[S.length - 1]);
  const build = sx => {
    const pos = [], idx = [], n = seg + 1;
    for (const [z, y, w, ht, hb, e, x] of R) for (let k = 0; k <= seg; k++) { const a = k / seg * Math.PI * 2, c = spow(Math.cos(a), 2 / e), s = spow(Math.sin(a), 2 / e); pos.push(sx * (x + w * c), y + (s > 0 ? ht : hb) * s, z); }
    for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < seg; k++) { const a = i * n + k, b = a + 1, c = a + n, d = c + 1; sx > 0 ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
    const cap = (i, f) => { const s = R[i], o = pos.length / 3; pos.push(sx * s[6], s[1], s[0]); for (let k = 0; k <= seg; k++) pos.push(pos[(i * n + k) * 3], pos[(i * n + k) * 3 + 1], pos[(i * n + k) * 3 + 2]); for (let k = 0; k < seg; k++) (f === sx > 0) ? idx.push(o, o + 2 + k, o + 1 + k) : idx.push(o, o + 1 + k, o + 2 + k); };
    if (cap0) cap(0, true); if (cap1) cap(R.length - 1, false);
    const g = mk(pos, idx, col); weld(g, n, R.length); return g;
  };
  return mirror ? [build(1), build(-1)] : [build(1)];
}
// Kesit dikişindeki normalleri birleştir
function weld(g, n, rows) { const N = g.attributes.normal; for (let i = 0; i < rows; i++) { const a = i * n, b = a + n - 1, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); } }

const CH = [0, 0.012, 0.05, 0.14, 0.32, 0.55, 0.78, 1], TH = [0, 0.24, 0.48, 0.78, 1, 0.86, 0.46, 0.03];
// Kanat: istasyonlar [x, y, hücumKenarıZ, veter, kalınlıkOranı]
function wing(S, { mirror = true, col = 1, edge = 0 } = {}) {
  const build = sx => {
    const pos = [], idx = [], cols = [], m = CH.length;
    for (const side of [1, -1]) {
      const o = pos.length / 3;
      S.forEach((s, i) => {
        const p = S[Math.max(0, i - 1)], q = S[Math.min(S.length - 1, i + 1)], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
        for (let k = 0; k < m; k++) { const h = side * TH[k] * s[4] * s[3] * 0.5; pos.push(sx * (s[0] + nx * h), s[1] + ny * h, s[2] + CH[k] * s[3]); const c = edge && (k < 2 || k > 6 || i === S.length - 1) ? col * edge : col; cols.push(c, c, c); }
      });
      for (let i = 0; i < S.length - 1; i++) for (let k = 0; k < m - 1; k++) { const a = o + i * m + k, b = a + 1, c = a + m, d = c + 1; (side > 0) === (sx > 0) ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
    }
    const half = S.length * m, t = (S.length - 1) * m; // uç kapağı
    for (let k = 0; k < m - 1; k++) { const a = t + k, b = a + 1, c = half + t + k, d = c + 1; sx > 0 ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
    const g = mk(pos, idx); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); return g;
  };
  return mirror ? [build(1), build(-1)] : [build(1)];
}
const box = (x, y, z, w, h, d, col = 1) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); g.deleteAttribute('uv'); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(col), 3)); return g; };
const both = (x, y, z, w, h, d, col) => [box(x, y, z, w, h, d, col), box(-x, y, z, w, h, d, col)];
const merge = a => mergeGeometries(a.map(g => g.index ? g : g), false);

// --- Uçak tanımları ---------------------------------------------------------------
const SHAPES = {
  f16: {
    paint: { top: [0.150, 0.165, 0.180], low: [0.30, 0.325, 0.345], split: -0.12, camo: [0.215, 0.235, 0.255], camoAmt: 0.85, metal: 0.18, rough: 0.52, glass: [0.10, 0.085, 0.05] }, mark: 'tr',
    body: () => [
      ...loft([[-7.55, -.02, .015], [-7.15, -.01, .12], [-6.4, .02, .28], [-5.5, .05, .42, .41, .39], [-4.6, .07, .50, .47, .45], [-3.6, .06, .56, .50, .50, 2.2], [-2.4, .05, .66, .55, .55, 2.3], [-1, .05, .84, .60, .60, 2.4], [.6, .05, .96, .62, .62, 2.5], [2.4, .05, .94, .62, .62, 2.4], [4, .05, .80, .62, .62, 2.2], [5.4, .05, .66, .62, .62, 2], [6.3, .05, .575]]),
      ...loft([[-2.5, .42, .30, .44, .3], [-1.2, .45, .30, .40, .3], [.8, .48, .26, .30, .3], [2.6, .5, .22, .24, .3], [4.6, .5, .14, .16, .25], [6.0, .45, .06, .08, .2]], { seg: 18 }),
      ...loft([[-3.05, -.93, .60, .30, .34, 2.6], [-2.4, -.90, .65, .38, .36, 2.7], [-1, -.82, .69, .42, .36, 2.8], [.8, -.70, .72, .45, .34, 2.8], [2.6, -.52, .70, .40, .28, 2.5], [4.4, -.30, .58, .3, .3, 2.2]], {}),
      ...wing([[.42, .10, -4.3, 3.2, .018], [.70, .10, -3.2, 3.2, .02], [1.02, .08, -1.55, 3.4, .03]]),
      ...wing([[.80, .06, -1.55, 5.15, .042], [4.86, .02, 2.02, 1.12, .036]], { edge: .86 }),
      ...wing([[0, .50, 1.5, 4.6, .03], [0, .92, 2.9, 3.3, .045], [0, 3.28, 5.18, 1.38, .04]], { mirror: false }),
      ...wing([[.48, -.42, 4.1, 1.45, .035], [.88, -1.12, 4.5, .85, .035]]),
      ...loft([[.2, .02, .03, .03, .03, 2, 4.98], [.5, .02, .07, .07, .07, 2, 4.98], [3.0, .02, .07, .07, .07, 2, 4.98], [3.3, .02, .03, .03, .03, 2, 4.98]], { mirror: true, seg: 10, sub: 1 }),
      ...both(.62, .12, 5.85, .46, .16, 1.1, .8),
    ],
    canopy: [[-4.85, .30, .06, .05], [-4.4, .36, .28, .24], [-3.7, .42, .40, .46], [-2.95, .46, .41, .50], [-2.2, .48, .34, .42], [-1.5, .5, .24, .30]],
    dark: () => loft([[-3.04, -.93, .53, .24, .28, 2.6], [-2.2, -.88, .42, .22, .22, 2.4]], { cap1: true, sub: 1 }),
    stab: [[.72, .02, 4.75, 2.45, .035], [2.78, -.30, 6.28, .98, .03]], stabPivot: [.72, 0, 6.0],
    nozzles: [{ x: 0, y: .05, z0: 6.28, z1: 7.35, r0: .57, r1: .44 }],
  },
  f15: {
    paint: { top: [0.225, 0.255, 0.285], low: [0.245, 0.275, 0.305], split: 0, camo: [0.165, 0.19, 0.22], camoAmt: 1, metal: 0.18, rough: 0.5, glass: [0.05, 0.06, 0.065] }, mark: 'us',
    body: () => [
      ...loft([[-9.55, -.12, .015], [-9.1, -.10, .14], [-8.1, -.03, .38], [-6.9, .06, .56, .55, .52], [-5.6, .10, .66, .64, .60], [-4.2, .10, .72, .66, .64, 2.3], [-2.6, .10, .82, .60, .64, 2.6], [0, .10, 1.0, .52, .58, 3], [3, .08, 1.0, .46, .52, 3], [5.4, .04, .70, .38, .42, 2.5], [7.3, 0, .26, .16, .2]]),
      ...loft([[-4.75, .22, .44, .44, .10, 6, 1.22], [-4.25, .16, .47, .50, .62, 6, 1.22], [-2, .10, .52, .54, .78, 5, 1.22], [.6, .05, .62, .56, .72, 4, 1.16], [3, .02, .68, .60, .64, 3, 1.02], [5.4, 0, .62, .60, .60, 2.2, .86], [6.9, 0, .56, .56, .56, 2, .83]], { mirror: true }),
      ...loft([[-3.2, .42, .42, .50, .3], [-1.6, .45, .40, .36, .3], [.6, .45, .34, .24, .3], [3, .42, .24, .14, .3], [5, .36, .12, .06, .2]], { seg: 18 }),
      ...wing([[1.3, .36, -2.1, 6.6, .036], [1.75, .36, -1.55, 6.05, .042], [6.52, .24, 3.35, 1.75, .032]], { edge: .88 }),
      ...loft([[3.8, .06, .10, .10, .12, 3, 1.62], [5.2, .05, .20, .22, .26, 3, 1.62], [7.2, .05, .19, .20, .24, 3, 1.62], [8.7, .05, .07, .10, .12, 3, 1.62]], { mirror: true, seg: 14 }),
      ...wing([[1.62, .15, 4.35, 3.55, .035], [1.66, .5, 4.75, 3.1, .042], [1.74, 3.45, 7.25, 1.05, .035]]),
      ...loft([[7.0, 3.5, .03, .03, .03, 2, 1.74], [7.3, 3.5, .08, .08, .08, 2, 1.74], [8.5, 3.5, .03, .03, .03, 2, 1.74]], { mirror: true, seg: 10, sub: 1 }),
      ...both(2.88, -.18, 1.4, .11, .75, 2.6, .9), 
    ],
    canopy: [[-6.95, .52, .10, .05], [-6.4, .56, .36, .34], [-5.5, .60, .48, .58], [-4.6, .62, .49, .62], [-3.7, .62, .42, .50], [-2.9, .60, .32, .36]],
    dark: () => loft([[-4.55, .10, .38, .36, .30, 6, 1.22], [-3.2, .04, .36, .34, .5, 5, 1.22]], { cap1: true, sub: 1, mirror: true }),
    stab: [[1.7, .04, 5.65, 3.2, .032], [2.9, .04, 6.95, 2.35, .03], [4.28, .04, 8.05, 1.25, .028]], stabPivot: [1.7, .04, 7.2],
    nozzles: [{ x: .83, y: 0, z0: 6.85, z1: 8.25, r0: .555, r1: .41 }],
  },
  f22: {
    paint: { top: [0.215, 0.232, 0.250], low: [0.235, 0.252, 0.270], split: 0, camo: [0.140, 0.155, 0.172], camoAmt: 0.9, metal: 0.42, rough: 0.42, glass: [0.13, 0.095, 0.035] }, mark: 'us',
    body: () => [
      ...loft([[-9.4, -.06, .015, .01, .01, 1.5], [-8.8, -.04, .24, .15, .14, 1.45], [-7.8, 0, .54, .35, .31, 1.45], [-6.6, .03, .82, .50, .45, 1.45], [-5.4, .05, 1.02, .58, .55, 1.5], [-4.2, .05, 1.16, .62, .60, 1.7], [-2.4, .05, 1.26, .66, .62, 2.1], [0, .05, 1.3, .66, .62, 2.4], [3, .05, 1.1, .50, .50, 2.5], [5.4, .02, .8, .32, .4, 3], [7.0, 0, .5, .16, .24, 3]]),
      ...loft([[-4.95, .02, .40, .34, .30, 5, 1.42], [-4.4, -.06, .52, .42, .50, 5, 1.42], [-2, -.08, .76, .54, .60, 4.5, 1.34], [1, -.05, .95, .58, .62, 4, 1.2], [4, 0, .92, .48, .52, 4, 1.05], [6.8, 0, .74, .32, .34, 5, .88]], { mirror: true }),
      ...wing([[.95, .10, -5.9, 7, .014], [1.55, .10, -4.2, 7, .02], [2.0, .10, -2.25, 7.6, .028]]),
      ...wing([[1.7, .10, -2.5, 8.0, .034], [6.70, .02, 2.35, 1.72, .03], [6.78, .02, 2.6, 1.3, .03]], { edge: 1.25 }),
      ...loft([[2.6, .1, .2, .18, .2, 3, 1.95], [5, .06, .32, .2, .24, 3, 1.95], [7.4, .02, .22, .10, .12, 3, 1.95]], { mirror: true, seg: 14 }),
      ...wing([[1.72, .35, 2.9, 4.25, .036], [3.08, 2.98, 5.35, 1.65, .032]], { edge: 1.25 }),
    ],
    canopy: [[-7.55, .22, .08, .06], [-7.0, .30, .32, .28], [-6.1, .38, .47, .52], [-5.2, .44, .48, .56], [-4.3, .48, .38, .42], [-3.3, .5, .22, .24], [-2.4, .5, .08, .10]],
    dark: () => loft([[-4.72, -.03, .37, .30, .34, 5, 1.42], [-3.2, -.08, .40, .32, .36, 4, 1.34]], { cap1: true, sub: 1, mirror: true }),
    stab: [[1.98, .04, 5.05, 3.95, .03], [4.42, .04, 7.6, 1.15, .026]], stabPivot: [1.98, .04, 7.0], stabEdge: 1.25,
    nozzles: [{ x: .88, y: 0, z0: 6.75, z1: 8.35, r0: .70, r1: .60, h0: .33, h1: .15, rect: true }],
  },
  kaan: {
    paint: { top: [0.120, 0.128, 0.138], low: [0.185, 0.195, 0.208], split: -0.05, camo: [0.155, 0.165, 0.178], camoAmt: 0.55, metal: 0.38, rough: 0.44, glass: [0.12, 0.09, 0.04] }, mark: 'tr',
    body: () => [
      ...loft([[-10.1, -.10, .015, .01, .01, 1.6], [-9.5, -.07, .24, .17, .16, 1.55], [-8.4, -.02, .55, .38, .35, 1.5], [-7.1, .03, .82, .54, .48, 1.5], [-5.8, .06, 1.0, .62, .56, 1.55], [-4.5, .06, 1.12, .66, .62, 1.75], [-2.6, .06, 1.24, .68, .64, 2.1], [0, .06, 1.28, .68, .66, 2.4], [3, .06, 1.1, .54, .56, 2.5], [5.6, .03, .7, .36, .4, 2.6], [7.8, 0, .28, .16, .2]]),
      ...loft([[-4.9, 0, .46, .40, .42, 3.6, 1.42], [-4.2, -.06, .56, .46, .54, 3.6, 1.42], [-1.8, -.08, .78, .56, .64, 3.8, 1.34], [1.2, -.05, .94, .60, .66, 3.4, 1.2], [4.2, 0, .84, .58, .60, 2.8, 1.05], [6.4, 0, .60, .57, .57, 2.1, .92], [7.2, 0, .55, .55, .55, 2, .90]], { mirror: true }),
      ...wing([[1.0, .10, -5.8, 7, .014], [1.6, .10, -4.1, 7, .02], [2.0, .10, -2.35, 7.6, .028]]),
      ...wing([[1.7, .10, -2.7, 7.9, .034], [6.62, .04, 2.75, 1.75, .03], [6.70, .04, 3.0, 1.35, .03]], { edge: 1.3 }),
      ...loft([[2.8, .1, .2, .18, .2, 3, 1.95], [5.2, .06, .32, .22, .26, 3, 1.95], [8.2, .02, .16, .08, .10, 3, 1.95]], { mirror: true, seg: 14 }),
      ...wing([[1.76, .35, 3.3, 4.1, .036], [3.05, 3.05, 6.1, 1.65, .032]], { edge: 1.3 }),
      ...loft([[-7.95, .52, .03, .02, .05], [-7.8, .53, .10, .10, .1], [-7.62, .53, .10, .10, .1], [-7.45, .52, .03, .02, .05]], { seg: 12, sub: 2, col: .25 }),
    ],
    canopy: [[-8.0, .26, .08, .05], [-7.4, .34, .32, .28], [-6.5, .42, .47, .53], [-5.6, .48, .48, .57], [-4.7, .52, .38, .44], [-3.7, .54, .24, .28], [-2.6, .54, .10, .12]],
    dark: () => loft([[-4.72, -.03, .40, .34, .38, 3.6, 1.42], [-3.3, -.08, .40, .32, .36, 3, 1.36]], { cap1: true, sub: 1, mirror: true }),
    stab: [[2.0, .04, 5.7, 3.7, .03], [4.45, .04, 8.2, 1.2, .026]], stabPivot: [2.0, .04, 7.6], stabEdge: 1.3,
    nozzles: [{ x: .90, y: 0, z0: 7.15, z1: 8.55, r0: .55, r1: .41 }],
  },
  su35: {
    paint: { top: [0.185, 0.275, 0.345], low: [0.36, 0.45, 0.50], split: -0.25, camo: [0.105, 0.150, 0.195], camoAmt: 1, metal: 0.15, rough: 0.54, glass: [0.09, 0.075, 0.05] }, mark: 'ru',
    body: () => [
      ...loft([[-11.0, -.42, .015], [-10.4, -.38, .17], [-9.2, -.27, .43], [-7.9, -.10, .60, .59, .57], [-6.5, .08, .68, .66, .66], [-4.8, .20, .74, .68, .68], [-2.8, .20, .95, .62, .58, 2.1], [-.4, .16, 1.45, .50, .42, 2.0], [2.6, .12, 1.5, .42, .38, 2.1], [5.2, .08, .9, .34, .34, 2.1], [7.4, .04, .36, .30, .30], [9.6, .02, .22, .24, .22], [10.9, .02, .10, .12, .10]]),
      ...loft([[-6.2, .5, .45, .42, .3], [-4.2, .55, .42, .38, .3], [-1.5, .5, .36, .26, .3], [2, .42, .28, .16, .3], [5, .3, .16, .08, .2]], { seg: 18 }),
      ...loft([[-3.9, -.50, .48, .26, .16, 5, 1.42], [-3.2, -.72, .52, .48, .50, 5, 1.42], [-1, -.70, .59, .58, .60, 4, 1.42], [2, -.55, .66, .62, .62, 2.6, 1.36], [5, -.34, .64, .62, .62, 2.1, 1.30], [7.3, -.20, .58, .58, .58, 2, 1.28]], { mirror: true }),
      ...wing([[.62, .30, -6.6, 6, .012], [1.15, .26, -4.2, 6, .02], [1.8, .20, -1.45, 7, .03]]),
      ...wing([[1.4, .20, -1.75, 7.3, .036], [1.9, .19, -1.15, 6.75, .042], [7.36, .02, 3.75, 2.25, .032]], { edge: .88 }),
      ...loft([[3.4, -.05, .16, .12, .2, 3, 2.05], [6, -.02, .26, .2, .26, 3, 2.05], [9.0, 0, .12, .1, .12, 3, 2.05]], { mirror: true, seg: 14 }),
      ...wing([[2.05, .05, 4.0, 4.3, .036], [2.12, .5, 4.5, 3.7, .04], [2.30, 3.55, 7.25, 1.95, .034]]),
      ...wing([[2.08, -.12, 6.2, 1.9, .035], [2.25, -1.05, 6.8, 1.2, .03]]),
      ...loft([[1.6, .02, .03, .03, .03, 2, 7.44], [2.0, .02, .07, .07, .07, 2, 7.44], [5.2, .02, .07, .07, .07, 2, 7.44], [5.6, .02, .03, .03, .03, 2, 7.44]], { mirror: true, seg: 10, sub: 1 }),
      ...loft([[-8.25, .52, .04, .04, .05], [-8.1, .54, .12, .13, .1], [-7.85, .54, .12, .13, .1], [-7.65, .52, .04, .04, .05]], { seg: 12, sub: 2, col: .3 }),
    ],
    canopy: [[-8.05, .38, .10, .06], [-7.5, .46, .36, .34], [-6.6, .56, .46, .56], [-5.7, .64, .44, .54], [-4.8, .70, .35, .40], [-3.8, .74, .22, .24]],
    dark: () => loft([[-3.6, -.66, .42, .32, .30, 5, 1.42], [-2.2, -.70, .44, .40, .42, 4, 1.42]], { cap1: true, sub: 1, mirror: true }),
    stab: [[2.15, .02, 6.35, 3.5, .032], [4.95, .02, 9.15, 1.4, .028]], stabPivot: [2.15, .02, 8.0],
    nozzles: [{ x: 1.28, y: -.20, z0: 7.25, z1: 8.95, r0: .575, r1: .45 }],
  },
  typhoon: {
    paint: { top: [0.260, 0.285, 0.305], low: [0.280, 0.305, 0.325], split: 0, camo: [0.235, 0.26, 0.28], camoAmt: 0.4, metal: 0.18, rough: 0.5, glass: [0.06, 0.065, 0.065] }, mark: 'eu',
    body: () => [
      ...loft([[-8.0, -.05, .015], [-7.5, -.04, .15], [-6.6, 0, .33], [-5.5, .05, .47, .47, .43], [-4.3, .08, .55, .55, .50, 2.1], [-2.9, .06, .66, .60, .60, 2.4], [-1, .05, .92, .62, .66, 3], [2, .05, 1.04, .60, .62, 3], [4.5, .05, 1.04, .55, .55, 2.6], [6.25, .03, .94, .46, .46, 2.3]], { cap1: true }),
      ...loft([[-3.5, -.80, .74, .18, .30, 3, 0], [-2.9, -.80, .80, .30, .34, 3.2], [-1.4, -.74, .88, .36, .36, 3.2], [.6, -.60, .95, .40, .34, 3], [3.2, -.38, .92, .34, .26, 3], [4.8, -.2, .7, .2, .28, 2.6]]),
      ...loft([[-2.9, .48, .32, .46, .3], [-1.4, .50, .32, .38, .3], [.8, .52, .28, .28, .3], [3, .5, .2, .2, .3], [5.2, .44, .1, .1, .2]], { seg: 18 }),
      ...wing([[.55, .28, -5.25, 1.65, .035], [2.08, .02, -3.5, .55, .03]]),
      ...wing([[.85, -.02, -2.55, 7.7, .032], [1.5, -.02, -1.65, 6.75, .036], [5.36, -.02, 3.42, 1.05, .03]], { edge: .88 }),
      ...loft([[1.9, -.02, .03, .03, .03, 2, 5.42], [2.5, -.02, .13, .13, .13, 2, 5.42], [4.6, -.02, .13, .13, .13, 2, 5.42], [5.3, -.02, .04, .04, .04, 2, 5.42]], { mirror: true, seg: 12 }),
      ...wing([[0, .45, .9, 5.3, .028], [0, .85, 2.3, 4.05, .042], [0, 3.5, 5.15, 1.4, .036]], { mirror: false }),
      ...loft([[-6.05, .42, .03, .03, .05, 2, .22], [-5.9, .44, .10, .11, .1, 2, .22], [-5.7, .44, .10, .11, .1, 2, .22], [-5.5, .43, .03, .03, .05, 2, .22]], { seg: 12, sub: 2, col: .3 }),
    ],
    canopy: [[-5.65, .36, .08, .05], [-5.1, .42, .32, .30], [-4.3, .48, .42, .52], [-3.4, .52, .42, .54], [-2.5, .55, .32, .42], [-1.7, .56, .24, .32]],
    dark: () => loft([[-3.46, -.80, .68, .13, .25, 3], [-2.3, -.78, .55, .2, .25, 3]], { cap1: true, sub: 1 }),
    stab: null, nozzles: [{ x: .49, y: .03, z0: 6.2, z1: 7.35, r0: .465, r1: .35 }],
  },
};

// --- Malzemeler ------------------------------------------------------------------
function withHaze(mat, extra) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, atmoUniforms, extra?.uniforms || {});
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP, vOP, vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal; vWP = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP, vOP, vON;\n' + ATMO_GLSL + (extra?.head || ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (extra?.color || '')).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (extra?.rough || ''))
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWP);');
  };
  mat.customProgramCacheKey = () => extra?.key || 'haze'; return mat;
}
const PANEL_GLSL = /* glsl */`
uniform sampler2D tNz; uniform vec3 pTop, pLow, pCamo, pTeam; uniform vec4 pA; uniform float uDmg;
float pl(float v, float w) { float d = abs(fract(v) - 0.5); return smoothstep(0.5 - w, 0.5, d); }
float h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float panels(vec2 p, float s) { // değişken genişlikte panel çizgileri
  float row = floor(p.y / s), w = (0.011 + fwidth(p.y) * 0.7) / s, o = h2(vec2(row, 3.0)) * 9.0, s2 = s * (1.1 + 1.3 * h2(vec2(row, 8.0)));
  return max(pl(p.y / s + 0.5, w), pl((p.x + o) / s2 + 0.5, (0.011 + fwidth(p.x) * 0.7) / s2));
}`;
const PANEL_COLOR = /* glsl */`{
  vec3 an = abs(vON); float under = smoothstep(pA.x + 0.10, pA.x - 0.10, vOP.y) * step(0.0, 0.35 - vON.y) + step(vON.y, -0.55); under = clamp(under, 0.0, 1.0);
  float cm = texture2D(tNz, vOP.xz * 0.042 + pA.z).r; cm = smoothstep(0.50, 0.545, cm) * pA.y * (1.0 - under);
  vec3 c = mix(mix(pTop, pLow, under), pCamo, cm);
  vec2 q = an.x > max(an.y, 0.6) ? vOP.yz : vOP.xz; float px = length(fwidth(vOP));
  float ln = panels(q, 0.92) * 0.8 + panels(q * mat2(0.0, 1.0, 1.0, 0.0) + 4.3, 1.45) * 0.6; ln *= smoothstep(0.10, 0.02, px);
  float g1 = texture2D(tNz, vOP.xz * vec2(0.55, 0.10) + vOP.y * 0.2).g, g2 = texture2D(tNz, vOP.xz * 0.23).r;
  c *= (1.0 - 0.42 * clamp(ln, 0.0, 1.0)) * (0.86 + 0.28 * g1) * (0.93 + 0.14 * g2);
  c = mix(c, vec3(0.03), uDmg * smoothstep(0.55, 0.75, texture2D(tNz, vOP.xz * 0.11 + 0.37).g) * 0.8);
  diffuseColor.rgb *= c;
}`;

let shared = null;
export function initAircraftAssets(noise) {
  const std = o => new THREE.MeshStandardMaterial(o);
  shared = {
    noise,
    dark: withHaze(std({ color: 0x07080a, roughness: 0.9 })),
    metal: withHaze(std({ color: 0x5b5854, roughness: 0.38, metalness: 0.92 }), { key: 'noz', color: 'diffuseColor.rgb *= 0.55 + 0.45 * smoothstep(-0.2, 0.75, sin(atan(vON.y, vON.x) * 18.0)); diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.58, 0.72), smoothstep(6.5, 8.5, vOP.z));' }),
    
    missile: withHaze(std({ vertexColors: true, roughness: 0.45, metalness: 0.1 })),
    pylon: withHaze(std({ color: 0x4a4f54, roughness: 0.6 })),
    decal: {}, geo: {}, mgeo: {},
  };
}

// Kuyruk ve kanat işaretleri (kanvasla çizilir)
function decalTexture(kind) {
  if (shared.decal[kind]) return shared.decal[kind];
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), star = (cx, cy, r, rot = -Math.PI / 2) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = rot + i * Math.PI / 5, q = i & 1 ? r * 0.382 : r; x.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.closePath(); x.fill(); }, disc = (cx, cy, r, f) => { x.fillStyle = f; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
  if (kind === 'tr') { disc(64, 64, 60, '#f2f2f2'); disc(64, 64, 55, '#c8102e'); disc(54, 64, 29, '#fff'); disc(62, 64, 23, '#c8102e'); x.fillStyle = '#fff'; star(86, 64, 14, Math.PI); }
  else if (kind === 'us') { x.fillStyle = '#59636b'; x.fillRect(2, 50, 124, 28); x.fillStyle = '#9aa4ab'; x.fillRect(6, 55, 116, 18); disc(64, 64, 34, '#59636b'); x.fillStyle = '#9aa4ab'; star(64, 65, 31); }
  else if (kind === 'ru') { x.fillStyle = '#1c3f94'; star(64, 68, 62); x.fillStyle = '#fff'; star(64, 68, 55); x.fillStyle = '#c1121f'; star(64, 68, 47); }
  else { disc(64, 64, 56, '#5a6f8c'); disc(64, 64, 22, '#a86a70'); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return shared.decal[kind] = withHaze(new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false }));
}

// Kokpit küveti ve pilot: cam yarı saydam olduğu için içerisi görünür
function cockpit(C) { return loft(C.map((s, i) => [s[0] + (i ? 0 : .12), s[1], s[2] * .9, s[3] * .42 + .06, .1, 2.6]), { seg: 16, sub: 3 }); }
function pilotGeometry(C) {
  const k = C[3], prev = C[2], z = (k[0] + prev[0]) / 2, y = k[1] + k[3] * .55, tint = (g, c) => { g = g.index ? g : g; if (g.attributes.uv) g.deleteAttribute('uv'); g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => c).flat(), 3)); return g; };
  const helmet = new THREE.SphereGeometry(.15, 14, 10); helmet.scale(1, 1.08, 1.12); helmet.translate(0, y + .16, z);
  const visor = new THREE.SphereGeometry(.153, 14, 8, Math.PI * 1.08, Math.PI * .84, Math.PI * .32, Math.PI * .3); visor.scale(1.02, 1.06, 1.16); visor.translate(0, y + .16, z - .012);
  const body = new THREE.SphereGeometry(.25, 12, 8); body.scale(1.05, .8, .7); body.translate(0, y - .12, z + .03);
  const seat = new THREE.BoxGeometry(.36, .62, .14); seat.translate(0, y + .02, z + .27); const hud = new THREE.BoxGeometry(.34, .2, .3); hud.translate(0, k[1] + k[3] * .42, z - .85);
  return mergeGeometries([tint(helmet, [.62, .62, .60]), tint(visor, [.03, .03, .035]), tint(body, [.09, .11, .07]), tint(seat, [.05, .05, .05]), tint(hud, [.03, .03, .03])], false);
}

function geometry(id) {
  if (shared.geo[id]) return shared.geo[id];
  const S = SHAPES[id], g = { body: merge(S.body()), canopy: merge(loft(S.canopy.map(s => [s[0], s[1], s[2], s[3] * 1.22, 0.12, 2.1]), { seg: 24, sub: 4 })), dark: merge([...S.dark(), ...cockpit(S.canopy)]) };
  g.pilot = pilotGeometry(S.canopy);
  if (S.stab) { const [a, b] = wing(S.stab, { edge: S.stabEdge || .88 }), p = S.stabPivot; a.translate(-p[0], -p[1], -p[2]); b.translate(p[0], -p[1], -p[2]); g.stabR = a; g.stabL = b; }
  const noz = [], inn = [];
  for (const n of S.nozzles) {
    const o = { mirror: n.x > 0, seg: 32, sub: 2 }, zm = (n.z0 + n.z1) / 2, e = n.rect ? 7 : 2;
    noz.push(...loft([[n.z0, n.y, n.r0, n.h0 ?? n.r0, n.h0 ?? n.r0, e, n.x], [zm, n.y, n.r0 * (n.rect ? .97 : .95), n.h0 ? (n.h0 + n.h1) / 2 : n.r0 * .95, undefined, e, n.x], [n.z1, n.y, n.r1, n.h1 ?? n.r1, n.h1 ?? n.r1, e, n.x]], o));
    inn.push(...loft([[n.z1 + .002, n.y, n.r1 * .96, (n.h1 ?? n.r1) * .94, undefined, e, n.x], [zm, n.y, n.r1 * .9, (n.h1 ?? n.r1) * .95, undefined, e, n.x], [n.z0 + .1, n.y, n.r1 * .8, (n.h1 ?? n.r1) * .8, undefined, e, n.x]], { ...o, cap1: true }));
  }
  g.noz = merge(noz); g.inner = merge(inn);
  return shared.geo[id] = g;
}

// --- Füze modelleri ----------------------------------------------------------------
function missileGeometry(w) {
  if (shared.mgeo[w]) return shared.mgeo[w];
  const W = WEAPONS[w], L = W.len, r = W.dia / 2 * 1.12, z0 = -L / 2, parts = [], paint = (g, a) => { const c = g.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, ...a); return g; };
  const ir = W.type === 'IR', bodyCol = w === 'r73' || w === 'r77' ? [.55, .56, .55] : [.50, .53, .55];
  parts.push(paint(loft([[z0 + .32, 0, r, r, r], [L / 2, 0, r, r, r]], { seg: 14, sub: 1, cap1: true })[0], bodyCol));
  parts.push(paint(loft([[z0, 0, ir ? r * .35 : .004], [z0 + .08, 0, r * (ir ? .72 : .42)], [z0 + .2, 0, r * (ir ? .95 : .82)], [z0 + .33, 0, r]], { seg: 14, sub: 2, cap0: true })[0], ir ? [.05, .05, .06] : [.62, .62, .58]));
  parts.push(paint(loft([[z0 + L * .42, 0, r * 1.03], [z0 + L * .45, 0, r * 1.03]], { seg: 14, sub: 1 })[0], [.45, .33, .06]));
  const fins = (z, c0, c1, s, sw) => { for (let k = 0; k < 4; k++) { const g = wing([[r * .8, 0, z, c0, .05], [r + s, 0, z + sw, c1, .05]], { mirror: false })[0]; g.rotateZ(Math.PI / 4 + k * Math.PI / 2); parts.push(paint(g, bodyCol.map(v => v * .9))); } };
  if (W.fin === 'x9') { fins(z0 + .42, .22, .1, .12, .12); fins(L / 2 - .42, .38, .2, .15, .16); }
  else if (W.fin === 'r73') { fins(z0 + .38, .16, .1, .1, .06); fins(z0 + .66, .2, .1, .14, .08); fins(L / 2 - .5, .42, .28, .19, .12); }
  else if (W.fin === 'x7') { fins(-.25, .55, .06, .34, .45); fins(L / 2 - .5, .42, .1, .22, .3); }
  else if (W.fin === 'r77') { fins(-.5, 1.1, .8, .08, .12); fins(L / 2 - .3, .06, .06, .24, 0); fins(L / 2 - .24, .06, .06, .24, 0); }
  else if (W.fin === 'meteor') { fins(L / 2 - .4, .34, .16, .2, .16); parts.push(paint(box(0, -r * 1.25, .55, r * 1.5, r * 1.1, 1.5), bodyCol)); }
  else { fins(.15, .42, .06, .18, .34); fins(L / 2 - .42, .36, .14, .2, .2); }
  return shared.mgeo[w] = merge(parts);
}
export function makeMissileMesh(w) { const m = new THREE.Mesh(missileGeometry(w), shared.missile); m.frustumCulled = false; return m; }

// --- Art yakıcı alevi ------------------------------------------------------------------
const flameGeo = new THREE.CylinderGeometry(1, 0.12, 1, 20, 14, true); flameGeo.rotateX(-Math.PI / 2); flameGeo.translate(0, 0, 0.5);
const flameMat = () => new THREE.ShaderMaterial({
  uniforms: { uT: atmoUniforms.uTime, uP: { value: 0 }, uS: { value: Math.random() * 9 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: `varying vec3 vP; varying float vF; uniform float uT, uS; void main(){ vP = position; vec3 p = position; float z = p.z; p.xy *= 1.0 + 0.10 * sin(z * 21.0) * (1.0 - z); vec4 m = modelViewMatrix * vec4(p, 1.0); vec3 n = normalize(normalMatrix * normal); vF = abs(dot(n, normalize(-m.xyz))); gl_Position = projectionMatrix * m; }`,
  fragmentShader: `varying vec3 vP; varying float vF; uniform float uT, uP, uS; void main(){ float z = clamp(vP.z, 0.0, 1.0); float fl = 0.88 + 0.12 * sin(uT * 61.0 + uS) * sin(uT * 37.0 + z * 9.0);
    float d = 0.5 + 0.5 * cos(z * 34.0 - 0.6); float core = pow(max(vF, 0.0), 1.6); vec3 c = mix(vec3(0.55, 0.62, 1.6), vec3(2.2, 0.95, 0.35), smoothstep(0.02, 0.35, z)); c += vec3(2.2, 1.7, 1.2) * d * d * (1.0 - z) * core;
    float a = pow(max(1.0 - z, 0.0), 1.7) * core * fl * uP; gl_FragColor = vec4(c * a * 3.4, 1.0); }`,
});

// Uçağın sahne nesnesi: hareketli kuyruklar, alev, askıdaki füzeler
export class PlaneModel {
  constructor(id, loadout, team = -1) {
    const S = SHAPES[id], G = geometry(id), P = S.paint; this.id = id; this.S = S; this.group = new THREE.Group(); this.loadout = loadout;
    this.u = { tNz: { value: shared.noise }, pTop: { value: new THREE.Vector3(...P.top) }, pLow: { value: new THREE.Vector3(...P.low) }, pCamo: { value: new THREE.Vector3(...P.camo) }, pA: { value: new THREE.Vector4(P.split, P.camoAmt, id.charCodeAt(0) * 0.137, 0) }, uDmg: { value: 0 } };
    const skin = this.skin = withHaze(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: P.rough, metalness: P.metal }), { key: 'skin', uniforms: this.u, head: PANEL_GLSL, color: PANEL_COLOR });
    this.glass = withHaze(new THREE.MeshStandardMaterial({ color: new THREE.Color(...P.glass), roughness: 0.05, metalness: 0.35, envMapIntensity: 1.5, transparent: true, opacity: 0.42, depthWrite: false }), { key: 'glass', head: '', color: 'float fz = 1.0 - abs(dot(normalize(vWP - uCam), normalize(vNormal * mat3(viewMatrix)))); diffuseColor.a = mix(diffuseColor.a, 0.9, pow(clamp(fz, 0.0, 1.0), 2.5));' });
    const add = (g, m, p = this.group) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; p.add(o); return o; };
    add(G.body, skin); { const c = add(G.canopy, this.glass); c.castShadow = c.receiveShadow = false; c.renderOrder = 6; } add(G.dark, shared.dark); add(G.pilot, shared.missile); add(G.noz, shared.metal); this.inner = withHaze(new THREE.MeshStandardMaterial({ color: 0x120d0a, roughness: 0.95, side: THREE.DoubleSide, emissive: 0xff7a2a, emissiveIntensity: 0 })); add(G.inner, this.inner);
    if (G.stabR) { this.sR = add(G.stabR, skin); this.sL = add(G.stabL, skin); const p = S.stabPivot; this.sR.position.set(p[0], p[1], p[2]); this.sL.position.set(-p[0], p[1], p[2]); }
    // Alevler
    this.flames = []; this.fmat = flameMat(); this.nozzles = [];
    for (const n of S.nozzles) for (const s of n.x ? [1, -1] : [1]) { const f = new THREE.Mesh(flameGeo, this.fmat); f.position.set(n.x * s, n.y, n.z1 - .15); f.userData = { r: n.r1 * .92, h: (n.h1 ? n.h1 * 1.1 : n.r1 * .92) }; f.frustumCulled = false; f.renderOrder = 8; this.group.add(f); this.flames.push(f); this.nozzles.push(new THREE.Vector3(n.x * s, n.y, n.z1)); }
    // İşaretler
    const mat = decalTexture(S.mark), span = AIRCRAFT[id].span / 2, dz = { f16: 1.9, f15: 2.6, f22: 1.7, kaan: 2.1, su35: 2.9, typhoon: 2.4 }[id], dy = { f16: .16, f15: .47, f22: .23, kaan: .23, su35: .30, typhoon: .14 }[id];
    for (const s of [1, -1]) { const d = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), mat); d.rotation.set(-Math.PI / 2, 0, 0); d.position.set(s * span * .56, dy, dz); this.group.add(d); }
    if (team >= 0) { // takım şeridi: kuyruk ucunda ve kanat ucunda renk
      const tm = shared['team' + team] ||= withHaze(new THREE.MeshStandardMaterial({ color: team ? 0xb3202a : 0x1d5fbf, roughness: 0.5 }));
      const W = S.body().filter(g => { g.computeBoundingBox(); return g.boundingBox.max.y > 2.5; }); for (const g of W) { const p = g.attributes.position, top = g.boundingBox.max.y, keep = []; const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) keep.push(ix[i], ix[i + 1], ix[i + 2]); g.setIndex(keep); g.translate(0, 0, 0); const m = add(g, tm); m.castShadow = false; m.scale.set(1.004, 1, 1); tm.clippingPlanes = null; m.material = this.teamClip(tm, top - .55); }
    }
    // Askılar ve füzeler
    this.stores = []; const A = AIRCRAFT[id];
    loadout.forEach((w, i) => { for (const side of [0, 1]) { const hp = i * 2 + side, p = hardpointPos(A, hp), st = A.stations[i]; if (st.pylon === true) { const y = Math.max(.12, -p.y - .02); const b = add(new THREE.BoxGeometry(.09, y, 1.7), shared.pylon); b.position.set(p.x, p.y + y / 2 + .04, p.z); } if (w && !st.internal) { const m = makeMissileMesh(w); m.position.set(p.x, p.y, p.z); m.castShadow = true; this.group.add(m); this.stores[hp] = m; } } });
    this.power = 0;
  }
  teamClip(tm, y) { // yalnızca kuyruk ucunu boyar
    const m = tm.clone(); withHaze(m, { key: 'team', uniforms: { uTopY: { value: y } }, head: 'uniform float uTopY;', color: 'if (vOP.y < uTopY) discard;' }); return m;
  }
  setMask(mask) { this.stores.forEach((m, hp) => { m.visible = !!(mask >> hp & 1); }); }
  // th: gaz 0..1, pitch/roll: kumanda yüzeyi komutu -1..1
  update(th, pitch, roll, dmg, dt) {
    const t = Math.max(0, (th - 0.80) / 0.2), dry = Math.max(0, th - 0.3) * 0.10; this.power += (Math.max(t, dry) - this.power) * Math.min(1, dt * 7);
    this.fmat.uniforms.uP.value = this.power; this.inner.emissiveIntensity = Math.max(0, this.power - .02) * 5; for (const f of this.flames) { f.visible = this.power > 0.015; f.scale.set(f.userData.r, f.userData.h, 0.9 + this.power * 5.6); }
    if (this.sR) { const k = Math.min(1, dt * 12); this.sR.rotation.x += ((-pitch * .30 + roll * .16) - this.sR.rotation.x) * k; this.sL.rotation.x += ((-pitch * .30 - roll * .16) - this.sL.rotation.x) * k; }
    this.u.uDmg.value = dmg;
  }
  setDetail(near) { for (const m of this.stores) if (m && !near) m.visible = false; }
  dispose() { this.skin.dispose(); this.glass.dispose(); this.fmat.dispose(); this.inner.dispose(); }
}
export const MODEL_SHAPES = SHAPES;
