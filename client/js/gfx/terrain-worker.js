// Haritayı indirir; yükseklikten normal, güneş gölgesi ve oyuk (AO) haritalarını hesaplar.
import { decodeGrid } from '/shared/terrain.js';
import { NEAR_N, NEAR_CELL, FAR_N, FAR_CELL } from '/shared/maps.js';

function normals(h, n, cell) {
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    const y0 = Math.max(0, y - 1) * n, y1 = Math.min(n - 1, y + 1) * n;
    for (let x = 0; x < n; x++) {
      const i = y * n + x, sx = (Math.max(0, h[y * n + Math.min(n - 1, x + 1)]) - Math.max(0, h[y * n + Math.max(0, x - 1)])) / (2 * cell), sz = (Math.max(0, h[y1 + x]) - Math.max(0, h[y0 + x])) / (2 * cell), l = 1 / Math.hypot(1, sx, sz);
      const e = h[i], k = i * 4;
      out[k] = 127.5 - sx * l * 127.5; out[k + 1] = 127.5 - sz * l * 127.5; out[k + 2] = l * 255;
      out[k + 3] = 127.5 + 127.5 * Math.sign(e) * Math.sqrt(Math.min(Math.abs(e), 64) / 64); // kıyı alanı: işaretli karekök
    }
  }
  return out;
}
function blur(a, n, r) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length), w = 2 * r + 1, c = (v) => v < 0 ? 0 : v >= n ? n - 1 : v;
  for (let y = 0; y < n; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * n + c(x)]; for (let x = 0; x < n; x++) { t[y * n + x] = s / w; s += a[y * n + c(x + r + 1)] - a[y * n + c(x - r)]; } }
  for (let x = 0; x < n; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[c(y) * n + x]; for (let y = 0; y < n; y++) { o[y * n + x] = s / w; s += t[c(y + r + 1) * n + x] - t[c(y - r) * n + x]; } }
  return o;
}
function lightmap(near, sun) {
  const n = NEAR_N / 2, cell = NEAR_CELL * 2, h = new Float32Array(n * n); let top = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * 2 * NEAR_N + x * 2, v = Math.max(0, (near[i] + near[i + 1] + near[i + NEAR_N] + near[i + NEAR_N + 1]) / 4); h[y * n + x] = v; if (v > top) top = v; }
  const hl = Math.hypot(sun.x, sun.z), dx = sun.x / hl, dz = sun.z / hl, tan = sun.y / hl, sh = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const h0 = h[y * n + x]; let vis = 1, s = 1.5;
    for (let k = 0; k < 90; k++) {
      const u = x + dx * s, v = y + dz * s; if (u < 0 || v < 0 || u >= n - 1 || v >= n - 1) break;
      const ry = h0 + 4 + s * cell * tan; if (ry > top) break;
      const i = u | 0, j = v | 0, a = u - i, b = v - j, q = j * n + i, hh = (h[q] * (1 - a) + h[q + 1] * a) * (1 - b) + (h[q + n] * (1 - a) + h[q + n + 1] * a) * b;
      vis = Math.min(vis, 0.5 + (ry - hh) / (s * cell * 0.035)); if (vis <= 0) { vis = 0; break; }
      s += 1 + s * 0.045;
    }
    sh[y * n + x] = vis;
  }
  const S = blur(sh, n, 1), b1 = blur(h, n, 3), b2 = blur(h, n, 14), out = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const c1 = (h[i] - b1[i]) / 26, c2 = (h[i] - b2[i]) / 150;
    out[i * 4] = S[i] * 255; out[i * 4 + 1] = Math.max(0, Math.min(255, 128 + c1 * 90 + c2 * 90)); out[i * 4 + 2] = Math.max(0, Math.min(255, 128 + c2 * 127)); out[i * 4 + 3] = 255;
  }
  return out;
}
async function grid(url) { const r = await fetch(url); if (!r.ok) throw new Error('Harita indirilemedi: ' + r.status); return decodeGrid(new Uint8Array(await r.arrayBuffer())); }

onmessage = async e => {
  try {
    const { map, sun } = e.data;
    const [near, far] = await Promise.all([grid(`/data/maps/${map}.near.bin.gz`), grid(`/data/maps/${map}.far.bin.gz`)]);
    postMessage({ progress: 0.5 });
    const nN = normals(near, NEAR_N, NEAR_CELL), nF = normals(far, FAR_N, FAR_CELL); postMessage({ progress: 0.75 });
    const lm = lightmap(near, sun);
    postMessage({ near, far, nN, nF, lm }, [near.buffer, far.buffer, nN.buffer, nF.buffer, lm.buffer]);
  } catch (err) { postMessage({ error: String(err.message || err) }); }
};
