// Gerçek yükseklik verisinden (AWS Terrain Tiles / SRTM) oyun haritası üretir.
// Yalnızca YÜKSEKLİK indirilir; uydu görüntüsü veya doku kullanılmaz.
//
//   node tools/bake-terrain.mjs [haritaId ...] [--cache=klasör] [--preview=klasör]
//
// Çıktı: data/maps/<id>.near.bin.gz  2048² uint16, 30 m/örnek  (61 km'lik savaş alanı)
//        data/maps/<id>.far.bin.gz   1024² uint16, 240 m/örnek (246 km'lik ufuk)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MAPS, NEAR_N, NEAR_CELL, FAR_N, FAR_CELL, H_OFFSET, H_SCALE } from '../shared/maps.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const opts = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
const CACHE = opts.cache || path.join(ROOT, 'tools', '.cache');
const OUT = path.join(ROOT, 'data', 'maps');
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

// --- PNG -------------------------------------------------------------------
function decodePNG(buf) {
  let p = 8, w = 0, h = 0, ch = 3;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = p + 8;
    if (type === 'IHDR') {
      w = buf.readUInt32BE(d); h = buf.readUInt32BE(d + 4);
      if (buf[d + 8] !== 8 || buf[d + 12] !== 0) throw new Error('Desteklenmeyen PNG');
      ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[buf[d + 9]];
    } else if (type === 'IDAT') idat.push(buf.subarray(d, d + len));
    p = d + len + 4;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * ch, out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[dst + x - ch] : 0, b = y ? out[dst + x - stride] : 0, c = x >= ch && y ? out[dst + x - stride - ch] : 0;
      let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[dst + x] = v;
    }
  }
  return { w, h, ch, data: out };
}
function encodePNG(w, h, rgb) {
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// --- Karo erişimi ------------------------------------------------------------
const tiles = new Map();
async function tile(z, x, y) {
  const k = `${z}_${x}_${y}`;
  if (tiles.has(k)) return tiles.get(k);
  const f = path.join(CACHE, k + '.png');
  let buf;
  if (fs.existsSync(f)) buf = fs.readFileSync(f);
  else {
    for (let t = 0; ; t++) {
      try {
        const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        buf = Buffer.from(await r.arrayBuffer());
        break;
      } catch (e) { if (t >= 4) throw e; await new Promise(r => setTimeout(r, 500 * (t + 1))); }
    }
    fs.writeFileSync(f, buf);
  }
  const { ch, data } = decodePNG(buf), e = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) e[i] = data[i * ch] * 256 + data[i * ch + 1] + data[i * ch + 2] / 256 - 32768;
  tiles.set(k, e);
  return e;
}

async function sampleGrid(map, z, n, cell) {
  const size = 256 * 2 ** z, half = (n - 1) * cell / 2, cos = Math.cos(map.lat * Math.PI / 180);
  const merc = (x, zz) => {
    const lat = map.lat - zz / 111320, lon = map.lon + x / (111320 * cos), s = Math.sin(lat * Math.PI / 180);
    return [(lon + 180) / 360 * size - 0.5, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size - 0.5];
  };
  const [x0, y0] = merc(-half, -half), [x1, y1] = merc(half, half), jobs = [];
  for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y1 + 1) / 256); ty++)
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x1 + 1) / 256); tx++) jobs.push([tx, ty]);
  let done = 0;
  await Promise.all(Array.from({ length: 12 }, async () => { while (jobs.length) { const [a, b] = jobs.pop(); await tile(z, a, b); done++; } }));
  const px = (x, y) => tiles.get(`${z}_${x >> 8}_${y >> 8}`)[(y & 255) * 256 + (x & 255)];
  const out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [u, v] = merc(i * cell - half, j * cell - half), a = Math.floor(u), b = Math.floor(v), fu = u - a, fv = v - b;
    out[j * n + i] = (px(a, b) * (1 - fu) + px(a + 1, b) * fu) * (1 - fv) + (px(a, b + 1) * (1 - fu) + px(a + 1, b + 1) * fu) * fv;
  }
  console.log(`  z${z}: ${done} karo, ${n}² örnek`);
  return out;
}

// --- Temizlik ----------------------------------------------------------------
// Denize bağlı olmayan küçük sıfır-altı çukurları doldurur, denizdeki gürültü adacıklarını siler.
function cleanSea(h, n, sea) {
  if (!sea) { for (let i = 0; i < h.length; i++) h[i] = Math.max(h[i], 5); return; }
  const lab = new Int32Array(n * n), st = [];
  const flood = (s, id, test) => {
    let c = 0; st.push(s); lab[s] = id; const cells = [];
    while (st.length) {
      const i = st.pop(), x = i % n; c++; if (cells.length < 400) cells.push(i);
      for (const j of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, i - n, i + n])
        if (j >= 0 && j < n * n && !lab[j] && test(h[j])) { lab[j] = id; st.push(j); }
    }
    return [c, cells];
  };
  let id = 0;
  for (let i = 0; i < n * n; i++) if (!lab[i]) {
    const water = h[i] <= 0.5, [c, cells] = flood(i, ++id, v => (v <= 0.5) === water);
    if (c < (water ? 400 : 14)) for (const k of cells) h[k] = water ? 1.5 : -3;
  }
  for (let i = 0; i < n * n; i++) if (h[i] <= 0.5) h[i] = Math.min(h[i], -1);
}

// Kıyıya uzaklığa göre deniz derinliği: sığ sularda turkuaz geçiş için.
function shoreDepth(h, n, cell, maxDepth) {
  const INF = 1e9, d = new Float32Array(n * n), s2 = Math.SQRT2;
  for (let i = 0; i < n * n; i++) d[i] = h[i] > 0.5 ? 0 : INF;
  const relax = (i, j, c) => { if (d[j] + c < d[i]) d[i] = d[j] + c; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; if (x) relax(i, i - 1, 1); if (y) { relax(i, i - n, 1); if (x) relax(i, i - n - 1, s2); if (x < n - 1) relax(i, i - n + 1, s2); } }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) { const i = y * n + x; if (x < n - 1) relax(i, i + 1, 1); if (y < n - 1) { relax(i, i + n, 1); if (x < n - 1) relax(i, i + n + 1, s2); if (x) relax(i, i + n - 1, s2); } }
  for (let i = 0; i < n * n; i++) if (h[i] <= 0.5) h[i] = -Math.min(maxDepth, 1 + d[i] * cell * 0.05);
}

// Hava üssü için pist alanını düzleştirir.
function flatten(h, n, cell, base) {
  const half = (n - 1) * cell / 2, c = Math.cos(base.hdg), s = Math.sin(base.hdg);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = i * cell - half - base.x, dz = j * cell - half - base.z;
    const along = dx * s - dz * c, across = dx * c + dz * s;
    const ex = Math.max(0, Math.abs(along) - 1900), ey = Math.max(0, Math.abs(across - 150) - 520), r = Math.hypot(ex, ey);
    if (r < 1500) { let t = r / 1500; t = t * t * (3 - 2 * t); const k = j * n + i; h[k] = base.y * (1 - t) + h[k] * t; }
  }
}

function writeGrid(file, h) {
  const n = h.length, b = Buffer.alloc(n * 2);
  let prev = 0;
  for (let i = 0; i < n; i++) { const q = Math.max(0, Math.min(65535, Math.round((h[i] + H_OFFSET) * H_SCALE))); b.writeUInt16LE((q - prev) & 65535, i * 2); prev = q; }
  // Bayt düzlemlerini ayırmak sıkıştırmayı ciddi biçimde iyileştirir.
  const pl = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) { pl[i] = b[i * 2]; pl[n + i] = b[i * 2 + 1]; }
  const gz = zlib.gzipSync(pl, { level: 9 });
  fs.writeFileSync(file, gz);
  console.log(`  ${path.basename(file)} ${(gz.length / 1048576).toFixed(2)} MB`);
}

function preview(file, h, n, cell, step, bases) {
  const m = Math.floor(n / step), rgb = new Uint8Array(m * m * 3);
  let max = 0; for (const v of h) if (v > max) max = v;
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const i = Math.min(n - 2, y * step), j = Math.min(n - 2, x * step), a = h[i * n + j];
    const sx = (h[i * n + j + 1] - a) / cell, sy = (h[(i + 1) * n + j] - a) / cell;
    const l = Math.max(0.15, (0.6 + sx * 0.7 + sy * 0.7) / Math.hypot(1, sx, sy)), t = Math.max(0, a) / max, k = (y * m + x) * 3;
    const c = a <= 0 ? [30, 80 - a * -0.3, 140] : [(90 + 150 * t) * l, (125 + 110 * t) * l, (70 + 170 * t) * l];
    for (let q = 0; q < 3; q++) rgb[k + q] = Math.max(0, Math.min(255, c[q]));
  }
  for (const b of bases || []) { const x = Math.round((b.x / cell + n / 2) / step), y = Math.round((b.z / cell + n / 2) / step); for (let q = -4; q <= 4; q++) for (const [u, v] of [[x + q, y], [x, y + q]]) if (u >= 0 && v >= 0 && u < m && v < m) rgb.set([255, 40, 40], (v * m + u) * 3); }
  fs.writeFileSync(file, encodePNG(m, m, rgb));
}

// Verilen noktaya en yakın düz kara parçasını bulur (hava üssü yeri).
function findFlat(h, n, cell, want) {
  const half = (n - 1) * cell / 2; let best = null;
  for (let dz = -6000; dz <= 6000; dz += 300) for (let dx = -6000; dx <= 6000; dx += 300) {
    const x = want.x + dx, z = want.z + dz;
    for (let a = 0; a < 6; a++) {
      const hdg = a * Math.PI / 6, c = Math.cos(hdg), s = Math.sin(hdg);
      let lo = 1e9, hi = -1e9, sum = 0, k = 0, wet = 0;
      for (let u = -2100; u <= 2100; u += 300) for (let v = -300; v <= 600; v += 150) {
        const i = Math.round((x + u * s + v * c + half) / cell), j = Math.round((z - u * c + v * s + half) / cell);
        const e = i < 0 || j < 0 || i >= n || j >= n ? -50 : h[j * n + i];
        lo = Math.min(lo, e); hi = Math.max(hi, e); sum += e; k++; if (e < 1) wet++;
      }
      const cost = (hi - lo) + wet / k * (want.seaFill ? 60 : 900) + Math.hypot(dx, dz) * 0.004;
      if (!best || cost < best.cost) best = { cost, x, z, hdg, y: sum / k, range: hi - lo };
    }
  }
  return best;
}

for (const map of Object.values(MAPS)) {
  if (only.length && !only.includes(map.id)) continue;
  console.log(map.id, map.name);
  const near = await sampleGrid(map, 12, NEAR_N, NEAR_CELL), far = await sampleGrid(map, 9, FAR_N, FAR_CELL);
  tiles.clear();
  cleanSea(near, NEAR_N, map.sea); cleanSea(far, FAR_N, map.sea);
  if (map.exaggerate) for (const g of [near, far]) for (let i = 0; i < g.length; i++) if (g[i] > 0) g[i] *= map.exaggerate;
  const bases = map.bases.map(b => { const f = findFlat(near, NEAR_N, NEAR_CELL, b); console.log('  üs', b.name, JSON.stringify(f)); return { name: b.name, x: f.x, z: f.z, hdg: f.hdg, y: Math.max(4, f.y) }; });
  for (const b of bases) flatten(near, NEAR_N, NEAR_CELL, b);
  if (map.sea) { shoreDepth(near, NEAR_N, NEAR_CELL, 80); shoreDepth(far, FAR_N, FAR_CELL, 80); }
  writeGrid(path.join(OUT, map.id + '.near.bin.gz'), near);
  writeGrid(path.join(OUT, map.id + '.far.bin.gz'), far);
  fs.writeFileSync(path.join(OUT, map.id + '.json'), JSON.stringify({ bases: bases.map(b => ({ ...b, y: +b.y.toFixed(2), hdg: +b.hdg.toFixed(4) })) }, null, 1));
  let max = 0; for (const v of near) if (v > max) max = v; console.log('  en yüksek', max.toFixed(0), 'm');
  if (opts.preview) { fs.mkdirSync(opts.preview, { recursive: true }); preview(path.join(opts.preview, map.id + '.near.png'), near, NEAR_N, NEAR_CELL, 2, bases); preview(path.join(opts.preview, map.id + '.far.png'), far, FAR_N, FAR_CELL, 1, bases); }
}
