// Uçaklar: ağlar tools/planes ile önceden üretilir (data/planes/<id>.bin.gz), burada yüklenip boyanır.
// Füzeler kodda üretilir. Eksenler: burun -Z, sağ kanat +X, yukarı +Y. Birim metre.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATMO_GLSL, atmoUniforms } from './atmosphere.js';
import { AIRCRAFT, AIRCRAFT_IDS, hardpointPos } from '/shared/aircraft.js';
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
const merge = a => mergeGeometries(a, false);

// --- Boya ---------------------------------------------------------------------------
// top/low: üst ve alt renk (doğrusal), camo: kamuflaj rengi, split: iki rengin ayrıldığı yükseklik, tint: cam rengi
const PAINT = {
  f16: { top: [0.150, 0.165, 0.180], low: [0.250, 0.272, 0.290], split: -0.10, camo: [0.190, 0.208, 0.224], camoAmt: 1, metal: 0, rough: 0.56, tint: [0.10, 0.075, 0.03], finTop: 2.75 },
  f15: { top: [0.190, 0.214, 0.238], low: [0.205, 0.230, 0.254], split: -9, camo: [0.128, 0.147, 0.168], camoAmt: 1, metal: 0, rough: 0.55, tint: [0.03, 0.036, 0.04], finTop: 2.95 },
  f22: { top: [0.170, 0.184, 0.200], low: [0.185, 0.200, 0.215], split: -9, camo: [0.108, 0.119, 0.132], camoAmt: 1, metal: 0.38, rough: 0.47, tint: [0.14, 0.095, 0.02], finTop: 2.55 },
  kaan: { top: [0.112, 0.120, 0.129], low: [0.155, 0.164, 0.175], split: -0.06, camo: [0.142, 0.152, 0.163], camoAmt: 0.8, metal: 0.34, rough: 0.48, tint: [0.13, 0.088, 0.02], finTop: 2.6 },
  su35: { top: [0.130, 0.185, 0.235], low: [0.270, 0.345, 0.390], split: -0.26, camo: [0.070, 0.100, 0.132], camoAmt: 1, metal: 0, rough: 0.55, tint: [0.045, 0.042, 0.035], finTop: 3.1 },
  typhoon: { top: [0.225, 0.246, 0.262], low: [0.240, 0.262, 0.280], split: -9, camo: [0.205, 0.226, 0.242], camoAmt: 0.5, metal: 0, rough: 0.54, tint: [0.03, 0.034, 0.036], finTop: 3.0 },
};

// --- Malzemeler ------------------------------------------------------------------
// aC: renk veya malzeme (rgb) + ortam gölgesi (a)
function withHaze(mat, extra = {}) {
  const ao = extra.ao;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, atmoUniforms, extra.uniforms || {});
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP, vOP, vON; varying mat3 uObj3;' + (ao ? '\nattribute vec4 aC; varying vec4 vC4;' : '')).replace('#include <begin_vertex>', '#include <begin_vertex>\nuObj3 = mat3(modelMatrix); vOP = position; vON = normal; vWP = (modelMatrix * vec4(position, 1.0)).xyz;' + (ao ? ' vC4 = aC;' : ''));
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP, vOP, vON; varying mat3 uObj3;\n' + (ao ? 'varying vec4 vC4;\n' : '') + ATMO_GLSL + (extra.head || ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (extra.color || '')).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (extra.rough || ''))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (extra.normal || ''))
      .replace('#include <aomap_fragment>', ao ? 'float aoV = vC4.a; reflectedLight.indirectDiffuse *= aoV; reflectedLight.indirectSpecular *= aoV * aoV; reflectedLight.directDiffuse *= mix(1.0, aoV, 0.45); reflectedLight.directSpecular *= smoothstep(0.1, 0.6, aoV);' : '')
      .replace('#include <opaque_fragment>', (extra.out || '#include <opaque_fragment>') + '\ngl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWP)' + (extra.pre ? ' * 1.0' : '') + ';');
  };
  mat.customProgramCacheKey = () => extra.key || 'haze'; return mat;
}
// Panel çizgileri ve kir dokusu üç izdüşümde okunur: üst, alt, yan. Türevler elle verildiği için geçişlerde dikiş görünmez.
const SKIN_HEAD = /* glsl */`
uniform sampler2D tNz, tLine, tGrime; uniform vec3 pTop, pLow, pCamo, uTeam; uniform vec4 pA, pMap; uniform float uDmg, uTopY;
float gLine; vec2 gGrad;
float lineAt(vec2 u, vec2 a, vec2 b) { return textureGrad(tLine, u, a, b).r; }`;
const SKIN_COLOR = /* glsl */`{
  vec3 an = abs(vON), dx = dFdx(vOP), dy = dFdy(vOP); vec2 u, a, b; float k = pMap.x, sx = sign(vOP.x);
  if (an.y > 0.62) { float row = vON.y > 0.0 ? pMap.y : pMap.z; u = vec2((vOP.z + pMap.w) * k, row + abs(vOP.x) * k); a = vec2(dx.z, dx.x * sx) * k; b = vec2(dy.z, dy.x * sx) * k; }
  else { u = vec2((vOP.z + pMap.w) * k, 1.0 - (vOP.y + 1.62) * k); a = vec2(dx.z, -dx.y) * k; b = vec2(dy.z, -dy.y) * k; }
  gLine = lineAt(u, a, b); float gr = textureGrad(tGrime, u, a, b).r;
  float e = 0.0009; gGrad = vec2(lineAt(u + vec2(e, 0.0), a, b) - gLine, lineAt(u + vec2(0.0, e), a, b) - gLine);
  float under = max(smoothstep(pA.x + 0.05, pA.x - 0.05, vOP.y) * step(vON.y, 0.35), step(vON.y, -0.55));
  float cm = smoothstep(0.485, 0.515, texture2D(tNz, vOP.xz * 0.036 + pA.z).r + (texture2D(tNz, vOP.xz * 0.3).g - 0.5) * 0.03) * pA.y * (1.0 - under);
  vec3 c = mix(mix(pTop, pLow, under), pCamo, cm);
  c = mix(c, uTeam, step(0.0, uTeam.r) * step(uTopY, vOP.y) * step(vOP.y, uTopY + 0.38));
  c *= gr * 2.0; c = mix(c, c * 0.34, smoothstep(0.55, 0.05, gLine)); c *= 1.0 + 0.28 * smoothstep(0.55, 0.9, gLine);
  c = mix(c, vec3(0.022), uDmg * smoothstep(0.55, 0.75, texture2D(tNz, vOP.xz * 0.11 + 0.37).g) * 0.85);
  diffuseColor.rgb = mix(c, vec3(0.045, 0.047, 0.05), vC4.r);
}`;

let shared = null, planes = {};
const std = o => new THREE.MeshStandardMaterial(o);
export function initAircraftAssets(noise, renderer) {
  const white = v => { const t = new THREE.DataTexture(new Uint8Array([v]), 1, 1, THREE.RedFormat); t.needsUpdate = true; return t; };
  shared = {
    noise, renderer, line: white(140), grime: white(128),
    metal: withHaze(std({ roughness: 0.4, metalness: 0.75, side: THREE.DoubleSide }), { ao: true, key: 'metal', color: 'diffuseColor.rgb = vC4.rgb;' }),
    cock: withHaze(std({ roughness: 0.62 }), { ao: true, key: 'cock', color: 'diffuseColor.rgb = vC4.rgb;' }),
    missile: withHaze(std({ vertexColors: true, roughness: 0.42, metalness: 0.05 })), mgeo: {}, sgeo: {},
  };
}
// Hazır ağları indir. Dokular arkadan gelir; gelene kadar düz boya görünür.
let loading = null;
export function loadPlanes() { return loading ||= Promise.all(AIRCRAFT_IDS.map(loadPlane)).catch(e => { loading = null; throw e; }); }
async function loadPlane(id) {
  const r = await fetch(`/data/planes/${id}.bin.gz`); if (!r.ok) throw new Error('Uçak modeli yüklenemedi: ' + id); const buf = await r.arrayBuffer(), hl = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), B = 4 + hl, G = {};
  for (const [k, p] of Object.entries(H.parts)) {
    const g = new THREE.BufferGeometry(), q = new Int16Array(buf, B + p.pos, p.n * 3), P = new Float32Array(p.n * 3), o = k === 'stab' ? H.stabPivot : [0, 0, 0]; for (let i = 0; i < P.length; i++) P[i] = q[i] * H.scale + o[i % 3];
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, B + p.nor, p.n * 4), 4, true)); g.setAttribute('aC', new THREE.BufferAttribute(new Uint8Array(buf, B + p.col, p.n * 4), 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, B + p.idx, p.i), 1));
    if (p.uv !== undefined) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, B + p.uv, p.n * 2), 2)); G[k] = g;
  }
  if (G.stab) { const g = G.stab, m = G.stabL = g.clone(), P = m.attributes.position.array, N = m.attributes.normal.array = m.attributes.normal.array.slice(), I = Uint16Array.from(m.index.array); for (let i = 0; i < P.length; i += 3) P[i] *= -1; for (let i = 0; i < N.length; i += 4) N[i] *= -1; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } m.setIndex(new THREE.BufferAttribute(I, 1)); }
  planes[id] = { H, G, map: H.map || [1 / 21, 0, 0, 10], tLine: { value: shared.line }, tGrime: { value: shared.grime } };
  const tex = async (n, key) => { try { const b = await createImageBitmap(await (await fetch(`/data/planes/${id}.${n}.webp`)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = new THREE.Texture(b); t.format = THREE.RedFormat; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.unpackAlignment = 1; t.needsUpdate = true; shared.renderer.initTexture(t); planes[id][key].value = t; } catch (e) { console.warn('Kaplama yüklenemedi', id, e.message); } };
  if (H.map) tex('cizgi', 'tLine'), tex('kir', 'tGrime');
}

// İşaret atlası (1024×512, 128 px hücre). Hücre düzeni tools/planes/decals.mjs ile aynıdır.
function decalMaterial() {
  if (shared.decal) return shared.decal;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x = c.getContext('2d'), star = (cx, cy, r, rot = -Math.PI / 2) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = rot + i * Math.PI / 5, q = i & 1 ? r * 0.382 : r; x.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.closePath(); x.fill(); }, disc = (cx, cy, r, f) => { x.fillStyle = f; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
  const at = (cx, cy, f) => { x.save(); x.translate(cx * 128, cy * 128); f(); x.restore(); }, text = (t, w, y, size, col, sp = 0) => { x.fillStyle = col; x.font = `600 ${size}px "Saira Extra Condensed", "Arial Narrow", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.letterSpacing = sp + 'px'; x.fillText(t, w / 2, y); };
  at(0, 0, () => { disc(64, 64, 60, '#e9e9e6'); disc(64, 64, 55, '#b3121f'); disc(54, 64, 29, '#efefec'); disc(62, 64, 23, '#b3121f'); x.fillStyle = '#efefec'; star(86, 64, 14, Math.PI); });
  at(1, 0, () => { x.fillStyle = '#4b545c'; x.fillRect(10, 40, 236, 48); x.fillStyle = '#8d979f'; x.fillRect(17, 48, 222, 32); disc(128, 64, 56, '#4b545c'); x.fillStyle = '#8d979f'; star(128, 65, 52); });
  at(3, 0, () => { x.fillStyle = '#1b3a86'; star(64, 68, 62); x.fillStyle = '#ececec'; star(64, 68, 54); x.fillStyle = '#b01620'; star(64, 68, 45); });
  at(4, 0, () => { disc(64, 64, 58, '#41597a'); disc(64, 64, 22, '#96505a'); });
  at(5, 0, () => { x.fillStyle = '#b3121f'; x.fillRect(4, 4, 248, 120); disc(100, 64, 34, '#efefec'); disc(109, 64, 27, '#b3121f'); x.fillStyle = '#efefec'; star(146, 64, 17, Math.PI); });
  at(7, 0, () => { x.fillStyle = '#9fae86'; x.beginPath(); x.roundRect(2, 6, 124, 116, 10); x.fill(); });
  at(0, 1, () => { text('94-0071', 256, 66, 66, '#1b1f23', 3); }); at(2, 1, () => { text('AG', 256, 44, 92, '#30363c', 14); text('AF 84 021', 256, 106, 32, '#30363c', 2); });
  at(4, 1, () => { text('AG', 256, 44, 92, '#5d666e', 14); text('AF 09 174', 256, 106, 32, '#5d666e', 2); }); at(6, 1, () => { text('KAAN', 256, 66, 88, '#a9b0b6', 16); });
  at(0, 2, () => { text('07', 256, 64, 124, '#dfe6ea', 6); text('07', 256, 64, 112, '#19407e', 10); }); at(2, 2, () => { text('30+71', 256, 66, 82, '#4c565e', 4); });
  at(4, 2, () => { x.fillStyle = '#c99a1c'; x.beginPath(); x.moveTo(8, 24); x.lineTo(120, 24); x.lineTo(120, 60); x.lineTo(40, 60); x.lineTo(40, 104); x.lineTo(8, 84); x.fill(); text('KURTARMA', 148, 43, 22, '#161616'); });
  at(5, 2, () => { x.fillStyle = '#a51a20'; x.beginPath(); x.moveTo(64, 8); x.lineTo(122, 112); x.lineTo(6, 112); x.fill(); x.fillStyle = '#ececec'; x.beginPath(); x.moveTo(64, 34); x.lineTo(98, 98); x.lineTo(30, 98); x.fill(); text('!', 128, 74, 52, '#a51a20'); });
  at(6, 2, () => { x.fillStyle = '#a51a20'; x.beginPath(); x.moveTo(6, 14); x.lineTo(122, 14); x.lineTo(64, 114); x.fill(); text('KOLTUK', 128, 40, 28, '#ececec'); });
  at(2, 3, () => { text('071', 256, 66, 84, '#22272c', 6); }); at(4, 3, () => { text('TÜRK HAVA KUVVETLERİ', 512, 66, 50, '#22272c', 4); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return shared.decal = withHaze(std({ map: t, transparent: true, roughness: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { ao: true, key: 'decal', color: 'diffuseColor.rgb *= 0.82; diffuseColor.a *= 0.93;' });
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

// Askıdaki füzeler ve pilonlar tek ağda birleşir; bir füze ateşlenince ağ yeniden seçilir.
// Askının üstünden kanadın alt yüzeyine olan yükseklik: gerçek ağa ışın atılarak bulunur
function wingUnder(id, p) {
  const mesh = shared.probe ||= new THREE.Mesh(undefined, new THREE.MeshBasicMaterial()), ray = new THREE.Raycaster(), up = new THREE.Vector3(0, 1, 0); mesh.geometry = planes[id].G.skin; let y = Infinity;
  for (const z of [-.5, 0, .5]) { ray.set(new THREE.Vector3(Math.abs(p.x), p.y - .3, p.z + z), up); const h = ray.intersectObject(mesh, false)[0]; if (h) y = Math.min(y, h.distance - .3); }
  return y < 2 ? y : -p.y;
}
function storesGeometry(id, loadout, mask) {
  const key = id + '|' + loadout.join() + '|' + mask; if (shared.sgeo[key] !== undefined) return shared.sgeo[key]; const A = AIRCRAFT[id], L = [];
  const tone = v => g => { g.attributes.color.array.fill(v); return g; };
  loadout.forEach((w, i) => { for (const side of [0, 1]) { const hp = i * 2 + side, p = hardpointPos(A, hp), st = A.stations[i], at = g => { g.translate(p.x, p.y, p.z); return g; };
    const pyl = y => tone(.17)(loft([[-.95, y * .62 + .08, .012, y * .42, y * .3], [-.6, y * .5 + .07, .05, y * .5, y * .5, 3], [.6, y * .5 + .07, .05, y * .5, y * .5, 3], [1.0, y * .66 + .08, .012, y * .36, y * .2]], { seg: 12, sub: 1 })[0]);
    if (st.pylon === true) L.push(at(pyl(Math.max(.12, wingUnder(id, p) - .05))), at(tone(.13)(box(0, .10, .05, .075, .07, 1.7))));
    // Ortak askı: iki füze tek pilonun iki yanındaki raylarda durur (F-15)
    if (st.pylon === 'shared') { const o = hardpointPos(A, hp - 2), q = { x: (p.x + o.x) / 2, y: p.y, z: p.z }, h = Math.abs(p.x - o.x) / 2, mid = g => { g.translate(q.x, q.y, q.z); return g; }; L.push(mid(pyl(Math.max(.12, wingUnder(id, q) - .05))), mid(tone(.15)(box(0, .15, 0, h * 2, .05, .9)))); for (const s of [-1, 1]) L.push(mid(tone(.13)(box(h * s, .105, .05, .075, .08, 1.7)))); }
    if (w && !st.internal && (mask >> hp & 1)) L.push(at(missileGeometry(w).clone())); } });
  return shared.sgeo[key] = L.length ? merge(L) : null;
}

const GLASS_OUT = `vec3 vd = normalize(vWP - uCam), gn = normalize(uObj3 * vON), rf = reflect(vd, gn); float fz = pow(1.0 - clamp(-dot(vd, gn), 0.0, 1.0), 4.0), F = (0.09 + 0.91 * fz) * (1.0 - frm), al = mix(mix(0.58, 0.9, fz), 1.0, frm);
  vec3 sky = mix(vec3(0.10, 0.10, 0.08) * (uSunCol * 0.4 + uAmb), skyColor(normalize(vec3(rf.x, max(rf.y, 0.02), rf.z))), smoothstep(-0.08, 0.05, rf.y));
  gl_FragColor = vec4(mix(uTint, uFrame, frm) * (totalDiffuse / max(diffuseColor.rgb, vec3(1e-3))) * al + sky * F + reflectedLight.directSpecular * (1.0 - frm * 0.7), al);`;
// Uçağın sahne nesnesi: hareketli kuyruklar, alev, askıdaki füzeler, uzaklığa göre sadeleşen ağ
export class PlaneModel {
  constructor(id, loadout, team = -1) {
    const D = planes[id], { G, H } = D, P = PAINT[id]; this.id = id; this.group = new THREE.Group(); this.loadout = loadout; this.mask = -1; this.lod = 0; const V = a => ({ value: new THREE.Vector3(...a) }), m = D.map;
    this.u = { tNz: { value: shared.noise }, tLine: D.tLine, tGrime: D.tGrime, pTop: V(P.top), pLow: V(P.low), pCamo: V(P.camo), pA: { value: new THREE.Vector4(P.split, P.camoAmt, id.charCodeAt(0) * 0.137, 0) }, pMap: { value: new THREE.Vector4(...m) }, uTeam: V(team < 0 ? [-1, 0, 0] : team ? [0.42, 0.018, 0.022] : [0.02, 0.10, 0.42]), uTopY: { value: P.finTop }, uDmg: { value: 0 } };
    this.skin = withHaze(std({ roughness: P.rough, metalness: P.metal }), { ao: true, key: 'skin', uniforms: this.u, head: SKIN_HEAD, color: SKIN_COLOR, rough: 'roughnessFactor = clamp(roughnessFactor + (0.5 - gLine) * 0.12, 0.05, 1.0);', normal: '{ vec3 q1 = dFdx(-vViewPosition), q2 = dFdy(-vViewPosition), wz = normalize((viewMatrix * vec4(uObj3 * vec3(0.0, 0.0, 1.0), 0.0)).xyz), wx = normalize(cross(wz, normal)); normal = normalize(normal + (wz * gGrad.x + wx * gGrad.y) * 0.9 * faceDirection); }' });
    const F = H.frames, fr = i => new THREE.Vector3(...(F[i] || [99, 0, 0]));
    this.glass = withHaze(std({ color: 0x808080, roughness: 0.04, metalness: 0, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }), { ao: true, key: 'glass', uniforms: { uTint: V(P.tint), uFrame: V(P.top.map(v => v * .8)), uF0: { value: fr(0) }, uF1: { value: fr(1) }, uSill: { value: H.sill } }, head: 'uniform vec3 uTint, uFrame, uF0, uF1; uniform float uSill; float frm;', color: '{ float zz = vOP.z, yy = vOP.y - uSill, w = fwidth(vOP.z) + 0.004; float a = smoothstep(uF0.y + w, uF0.y, abs(zz + yy * uF0.z - uF0.x)), b = smoothstep(uF1.y + w, uF1.y, abs(zz + yy * uF1.z - uF1.x)); frm = max(max(a, b), max(smoothstep(0.20, 0.13, vC4.r), smoothstep(0.24, 0.12, vC4.g))); }', rough: 'roughnessFactor = mix(roughnessFactor, 0.5, frm);', out: GLASS_OUT });
    const add = (g, mt, p = this.group, sh = true) => { const o = new THREE.Mesh(g, mt); o.castShadow = sh; o.receiveShadow = sh; o.frustumCulled = false; p.add(o); return o; };
    this.near = [add(G.skin, this.skin), add(G.metal, shared.metal), add(G.cock, shared.cock, this.group, false)]; this.far = add(G.lod, this.skin); this.far.visible = false;
    { const c = add(G.glass, this.glass, this.group, false); c.renderOrder = 6; this.near.push(c); if (G.decal) { const d = add(G.decal, decalMaterial(), this.group, false); d.receiveShadow = true; d.renderOrder = 1; this.near.push(d); } }
    this.inner = withHaze(std({ roughness: 0.9, side: THREE.DoubleSide, emissive: 0xff7a2a, emissiveIntensity: 0 }), { ao: true, key: 'inner', color: 'diffuseColor.rgb = vC4.rgb;' }); add(G.inner, this.inner, this.group, false);
    if (G.stab) { const p = H.stabPivot, piv = s => { const q = new THREE.Group(); q.position.set(p[0] * s, p[1], p[2]); this.group.add(q); const o = add(s > 0 ? G.stab : G.stabL, this.skin, q); o.position.set(-p[0] * s, -p[1], -p[2]); return q; }; this.sR = piv(1); this.sL = piv(-1); }
    // Alevler
    this.flames = []; this.fmat = flameMat(); this.nozzles = []; const n = H.noz;
    for (const s of n.x ? [1, -1] : [1]) { const f = new THREE.Mesh(flameGeo, this.fmat); f.position.set(n.x * s, n.y, n.z1 - .15); f.userData = { r: n.r1 * .92, h: (n.h1 ? n.h1 * 1.1 : n.r1 * .92) }; f.frustumCulled = false; f.renderOrder = 8; this.group.add(f); this.flames.push(f); this.nozzles.push(new THREE.Vector3(n.x * s, n.y, n.z1)); }
    this.stores = add(new THREE.BufferGeometry(), shared.missile); this.setMask(0xffff); this.power = 0;
  }
  setMask(mask) { if (mask === this.mask) return; this.mask = mask; const g = storesGeometry(this.id, this.loadout, mask); this.hasStores = !!g; if (g) this.stores.geometry = g; this.stores.visible = this.hasStores; }
  // Uzaklığa göre ayrıntı: 0 yakın, 1 sade, 2 yalnız gövde
  setDistance(d) { const l = d < 240 + (this.lod ? 0 : 40) ? 0 : d < 1500 ? 1 : 2; if (l !== this.lod) { this.lod = l; for (const m of this.near) m.visible = l === 0; this.far.visible = l > 0; } this.stores.visible = this.hasStores && l < 2; }
  // Gölge haritası yalnız oyuncunun çevresini kapsar; uzaktakiler gölge geçişinde çizilmesin
  setShadow(on) { if (on === this.shadow) return; this.shadow = on; for (const m of [this.near[0], this.near[1], this.stores, this.far]) m.castShadow = on; if (this.sR) this.sR.children[0].castShadow = this.sL.children[0].castShadow = on; }
  // th: gaz 0..1, pitch/roll: kumanda yüzeyi komutu -1..1
  update(th, pitch, roll, dmg, dt) {
    const t = Math.max(0, (th - 0.80) / 0.2), dry = Math.max(0, th - 0.3) * 0.10; this.power += (Math.max(t, dry) - this.power) * Math.min(1, dt * 7);
    this.fmat.uniforms.uP.value = this.power; this.inner.emissiveIntensity = Math.max(0, this.power - .02) * 5; for (const f of this.flames) { f.visible = this.power > 0.015; f.scale.set(f.userData.r, f.userData.h, 0.9 + this.power * 5.6); }
    if (this.sR) { const k = Math.min(1, dt * 12); this.sR.rotation.x += ((-pitch * .30 + roll * .16) - this.sR.rotation.x) * k; this.sL.rotation.x += ((-pitch * .30 - roll * .16) - this.sL.rotation.x) * k; }
    this.u.uDmg.value = dmg;
  }
  dispose() { this.skin.dispose(); this.glass.dispose(); this.fmat.dispose(); this.inner.dispose(); }
}
