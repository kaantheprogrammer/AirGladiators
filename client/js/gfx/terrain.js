// CDLOD arazi: dörtlü ağaçla seçilen örnek yamalar, GPU'da yükseklik dokusundan yer değiştirir.
import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms } from './atmosphere.js';
import { NEAR_N, NEAR_CELL, FAR_N, FAR_CELL } from '/shared/maps.js';
import { NEAR_HALF, FAR_HALF, BLEND, HeightField } from '/shared/terrain.js';

const GRID = 32, LEAF = GRID * NEAR_CELL, LEVELS = 9, ROOT = LEAF * 2 ** (LEVELS - 1), ORG = -ROOT / 2 + NEAR_CELL / 2, MAXI = 900;

// Yükseklik ve örtü fonksiyonları: arazi, ağaç ve bina shader'ları ortak kullanır
export const FIELD_GLSL = /* glsl */`
uniform highp sampler2D tHN, tHF; uniform sampler2D tNN, tNF, tLM, tNoise;
const float NH = ${NEAR_HALF.toFixed(1)}, FH = ${FAR_HALF.toFixed(1)}, NS = ${(NEAR_N * NEAR_CELL).toFixed(1)}, FS = ${(FAR_N * FAR_CELL).toFixed(1)}, BL = ${BLEND.toFixed(1)};
vec2 uvN(vec2 p) { return (p + NH + ${(NEAR_CELL / 2).toFixed(1)}) / NS; }
vec2 uvF(vec2 p) { return (p + FH + ${(FAR_CELL / 2).toFixed(1)}) / FS; }
float nearW(vec2 p) { return clamp((NH - max(abs(p.x), abs(p.y))) / BL, 0.0, 1.0); }
float heightAt(vec2 p) {
  float w = nearW(p), h = 0.0;
  if (w > 0.0) h += w * textureLod(tHN, uvN(p), 0.0).r;
  if (w < 1.0) h += (1.0 - w) * textureLod(tHF, uvF(p), 0.0).r;
  return h;
}
uniform vec4 uBio1; // snowLine, treeLine, forestAmount, farmAmount
uniform vec4 uBio2; // farmMaxH, dryness, village, sea
float forestMask(vec2 p, float h, float ny, float n1, float n2, float cav) {
  float f = uBio1.z - 0.5 + (n1 - 0.5) * 1.1 + (n2 - 0.5) * 0.9 - (cav - 0.5) * 0.9 * uBio2.y;
  f -= smoothstep(uBio1.y - 350.0, uBio1.y + 100.0, h + (n2 - 0.5) * 500.0) * 1.6;
  f -= smoothstep(0.72, 0.5, ny) * 1.3;
  f -= smoothstep(0.985, 0.999, ny) * smoothstep(uBio2.x * 1.1, uBio2.x * 0.8, h) * uBio1.w * 1.2;
  return smoothstep(-0.06, 0.12, f);
}`;

const VERT = /* glsl */`
attribute vec4 aInst; varying vec3 vP;
${ATMO_GLSL}${FIELD_GLSL}
void main() {
  vec2 g = position.xz; float sc = aInst.z, range = aInst.w;
  vec2 p = aInst.xy + g * sc;
  float d = distance(vec3(p.x, max(heightAt(p), 0.0), p.y), uCam);
  float m = clamp((d / range - 0.72) / 0.24, 0.0, 1.0);
  g -= fract(g * ${(GRID / 2).toFixed(1)}) * ${(2 / GRID).toFixed(5)} * m;
  p = aInst.xy + g * sc;
  float y = max(heightAt(p), 0.0) + position.y * sc * 0.035;
  vP = vec3(p.x, y, p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;

const FRAG = /* glsl */`
varying vec3 vP;
${ATMO_GLSL}${FIELD_GLSL}
uniform sampler2D tCloud;
uniform vec3 cGrassA, cGrassB, cForest, cRock, cSoil, cSand, cDeep, cShallow;
uniform vec4 uBase[2]; uniform float uBaseY[2]; uniform float uDetail;
// Dallanmaların içinde örtük türevli doku okumak D3D'de iki tarafı da hesaplatır; bu yüzden LOD elle verilir.
float gL; // log2(piksel başına metre)
vec4 NL(vec2 p, float per) { return textureLod(tNoise, p / per, gL - log2(per / NOISE_N)); }
vec4 NU(vec2 uv, float per) { return textureLod(tNoise, uv, gL - log2(per / NOISE_N)); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

// Tarla parselleri: her bölge kendi yönünde ızgaralanır
vec4 farm(vec2 p, float px) {
  vec2 rg = floor(p / 1900.0 + (NL(p, 26000.0).rg - 0.5) * 1.6); float a = hash(rg) * 3.14159;
  vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * p; q += (NL(p, 2600.0).rg - 0.5) * 46.0;
  vec2 sz = vec2(90.0 + 130.0 * hash(rg + 3.1), 170.0 + 240.0 * hash(rg + 7.7));
  float row = floor(q.y / sz.y); q.x += hash(vec2(row, rg.x)) * sz.x; vec2 id = vec2(floor(q.x / sz.x), row), f = fract(vec2(q.x / sz.x, q.y / sz.y));
  float k = hash(id + rg * 17.0), k2 = hash(id * 1.7 + 4.0);
  vec3 c = k < 0.30 ? cGrassB * 1.18 : k < 0.52 ? vec3(0.50, 0.40, 0.19) * (0.7 + 0.45 * k2) : k < 0.72 ? cSoil * (0.62 + 0.4 * k2) : k < 0.9 ? cGrassA * vec3(0.85, 1.3, 0.75) : cGrassA * 0.72;
  float stripe = sin((k2 > 0.5 ? q.x : q.y) * 1.4) * 0.05 * smoothstep(3.0, 0.4, px); c *= 1.0 + stripe;
  vec2 e = min(f, 1.0 - f) * sz; float edge = smoothstep(3.5 + px, 1.0, min(e.x, e.y));
  c = mix(c, cGrassA * 0.55, edge * 0.75 / (1.0 + px * 0.12));
  return vec4(c, 1.0);
}
// Pist: yarı genişlik 24 m, yarı uzunluk 1500 m + taksi yolu + apron
vec4 runway(vec2 p, float px, vec2 nz) {
  vec4 o = vec4(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 d = p - uBase[i].xy; float s = uBase[i].z, c = uBase[i].w; vec2 q = vec2(d.x * c + d.y * s, d.x * s - d.y * c); // x: enine, y: boyuna
    if (abs(q.y) > 1700.0 || abs(q.x) > 700.0) continue;
    float aa = max(px, 0.4), asph = 0.0; vec3 col = vec3(0.075, 0.077, 0.082) * (0.85 + 0.35 * nz.y);
    asph = max(asph, smoothstep(24.0 + aa, 24.0, abs(q.x)) * smoothstep(1500.0 + aa, 1500.0, abs(q.y)));
    float taxi = smoothstep(9.0 + aa, 9.0, abs(q.x - 190.0)) * smoothstep(1400.0 + aa, 1400.0, abs(q.y));
    for (int k = -2; k <= 2; k++) taxi = max(taxi, smoothstep(9.0 + aa, 9.0, abs(q.y - float(k) * 695.0)) * step(0.0, q.x) * step(q.x, 190.0));
    float apron = smoothstep(aa, 0.0, max(abs(q.x - 300.0) - 90.0, abs(q.y) - 420.0));
    vec3 cc = mix(vec3(0.27, 0.265, 0.25) * (0.85 + 0.3 * nz.x), col, max(asph, taxi * 0.8));
    float mk = smoothstep(0.5 + aa, 0.5, abs(q.x)) * step(fract(q.y / 60.0), 0.55) * step(abs(q.y), 1380.0);
    mk = max(mk, smoothstep(0.5 + aa, 0.5, abs(abs(q.x) - 22.5)));
    mk = max(mk, step(1420.0, abs(q.y)) * step(abs(q.y), 1465.0) * step(0.45, fract(q.x / 3.6)) * step(abs(q.x), 20.0));
    mk = max(mk, step(1150.0, abs(q.y)) * step(abs(q.y), 1200.0) * smoothstep(3.0 + aa, 3.0, abs(abs(q.x) - 9.0)));
    cc = mix(cc, vec3(0.75), mk * asph / (1.0 + aa * 0.35));
    float a = max(max(asph, taxi), apron); o = mix(o, vec4(cc, 1.0), a);
    float grass = smoothstep(1700.0, 1500.0, abs(q.y)) * smoothstep(140.0, 100.0, abs(q.x)); o.a = max(o.a, grass * 0.0);
  }
  return o;
}

void main() {
  vec2 p = vP.xz; float dist = distance(vP, uCam), w = nearW(p);
  vec2 gx = dFdx(p), gy = dFdy(p); float ga = dot(gx, gx), gb = dot(gy, gy), gm = max(ga, gb); gL = 0.5 * log2(max(max(sqrt(ga * gb), gm * 0.18), 1e-4)); // eğik bakışta fazla bulanmasın
  vec4 t = vec4(0.5, 0.5, 1.0, 0.5), lm = vec4(1.0, 0.5, 0.5, 1.0);
  if (w < 1.0) t = textureGrad(tNF, uvF(p), gx / FS, gy / FS);
  if (w > 0.0) { vec2 u = uvN(p), ux = gx / NS, uy = gy / NS; t = mix(t, textureGrad(tNN, u, ux, uy), w); lm = mix(lm, textureGrad(tLM, u, ux, uy), w); }
  vec3 N = vec3(t.x * 2.0 - 1.0, 0.0, t.y * 2.0 - 1.0); N.y = sqrt(max(0.02, 1.0 - dot(N.xz, N.xz)));
  vec3 Ns = normalize(vec3(N.x * 1.45, N.y, N.z * 1.45));
  float s = t.w * 2.0 - 1.0, shoreH = sign(s) * s * s * 64.0, px = abs(gx.x) + abs(gy.x) + abs(gx.y) + abs(gy.y);
  float cs = texture2D(tCloud, (p + uSunDir.xz / max(uSunDir.y, 0.15) * (2500.0 - vP.y)) / 61440.0 + 0.5).r;
  float sunV = lm.x * (1.0 - 0.62 * cs), ao = clamp(0.55 + (lm.y - 0.5) * 1.1 + 0.25, 0.35, 1.15);
  vec3 V = normalize(uCam - vP), col;
  vec4 n1 = NL(p, 9200.0), n2 = NL(p, 1500.0), n3 = NL(p, 290.0), n4 = NL(p, 61.0);
  float edge = shoreH + (n3.g - 0.5) * 1.2 * smoothstep(6000.0, 500.0, dist);

  if (uBio2.w > 0.5 && edge < 0.35) {
    // --- Deniz ---
    float dep = max(-shoreH, 0.0), fade = 1.0 / (1.0 + dist * 0.00035);
    vec2 w1 = NU(p / 420.0 + uTime * vec2(0.004, 0.0025), 420.0).ba - 0.5, w2 = NU(p / 97.0 - uTime * vec2(0.011, 0.006), 97.0).ba - 0.5, w3 = NU(p.yx / 23.0 + uTime * vec2(0.03, 0.017), 23.0).ba - 0.5;
    vec2 wn = (w1 * 0.30 + w2 * 0.30 * fade + w3 * 0.26 * fade * fade) * (0.55 + 0.5 * fade);
    vec3 n = normalize(vec3(wn.x, 1.0, wn.y));
    float nv = max(dot(n, V), 0.02), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0); F *= 0.72;
    vec3 R = reflect(-V, n); R.y = abs(R.y) + 0.02;
    vec3 body = mix(cShallow, cDeep, 1.0 - exp(-dep * 0.16)); body *= 0.85 + 0.35 * n2.r;
    body *= (uSunCol * max(uSunDir.y, 0.05) * mix(0.6, 1.0, sunV) + uAmb) * 0.42;
    vec3 H = normalize(V + uSunDir); float gl = mix(420.0, 60.0, clamp(dist / 16000.0, 0.0, 1.0));
    float sp = pow(max(dot(n, H), 0.0), gl) * (gl + 8.0) * 0.012;
    col = mix(body, skyColor(normalize(R)), F) + uSunCol * sp * sunV * (0.25 + F);
    float foam = smoothstep(-1.5, 0.2, edge + sin(uTime * 0.7 + n3.r * 14.0) * 0.45) * smoothstep(0.35, 0.75, n4.g + 0.18);
    col = mix(col, (uSunCol * max(uSunDir.y, 0.1) * sunV + uAmb) * 0.5, foam * 0.75 * smoothstep(9000.0, 2000.0, dist));
  } else {
    // --- Kara ---
    float h = vP.y, det = smoothstep(2600.0, 300.0, dist) * uDetail; vec4 n5 = vec4(0.5); if (det > 0.0) n5 = NL(p, 11.0);
    float slope = 1.0 - N.y, dry = clamp(uBio2.y + (n1.r - 0.5) * 1.0 + (lm.z - 0.5) * 0.8, 0.0, 1.0);
    vec3 c = mix(cGrassA, cGrassB, clamp(dry * 0.8 + (n2.g - 0.5) * 0.7, 0.0, 1.0));
    c *= 0.82 + 0.36 * n3.g; c = mix(c, cSoil, smoothstep(0.6, 0.86, n3.r * 0.55 + n2.g * 0.55) * (0.25 + 0.5 * uBio2.y));
    float fl = smoothstep(0.978, 0.996, N.y) * smoothstep(uBio2.x, uBio2.x * 0.85, h + (n2.r - 0.5) * uBio2.x * 0.25) * smoothstep(0.62, 0.42, n1.g * 0.6 + n2.r * 0.4 - uBio1.w * 0.2) * uBio1.w;
    if (fl > 0.01 && dist < 45000.0) c = mix(c, farm(p, px).rgb * (0.88 + 0.24 * n4.g), fl);
    float mid = mix(n4.g, n5.g, 0.35), fm = forestMask(p, h, N.y, n1.g, n2.r * 0.55 + n3.g * 0.45, lm.y);
    // Orman kenarı tek tek ağaçlara dağılır, açık alanda çalılar serpilir
    fm = clamp(smoothstep(0.30, 0.62, fm * 0.75 + (mid - 0.5) * 1.5 * (1.0 - abs(fm * 2.0 - 1.0) * 0.55) + 0.06), 0.0, 1.0);
    float scrub = smoothstep(0.34, 0.66, mid + (n3.r - 0.5) * 0.5 + (n2.g - 0.5) * 0.4) * (1.0 - fl) * (1.0 - smoothstep(uBio1.y - 200.0, uBio1.y + 300.0, h)) * (0.35 + 0.65 * uBio1.z);
    c = mix(c, cForest * 1.55 + cGrassA * 0.12, scrub * 0.8);
    float cr = mid; vec3 fc = cForest * (0.4 + 1.3 * cr) * (0.75 + 0.6 * n2.g) * mix(vec3(1.0), vec3(1.35, 1.12, 0.8), n1.r * 0.6);
    c = mix(c, fc, fm);
    // Kaya: dik yamaçlar ve sırtlar, yüksekliğe bağlı katmanlar
    float rk = smoothstep(0.20, 0.42, slope + (n3.g - 0.5) * 0.22 + (lm.y - 0.5) * 0.18 + smoothstep(uBio1.y, uBio1.y + 700.0, h) * 0.15);
    if (rk > 0.004) c = mix(c, cRock * (0.62 + 0.75 * n3.r) * (0.85 + 0.3 * NU(vec2(p.x * 0.002 + p.y * 0.0013, h * 0.021), 90.0).g) * (0.8 + 0.4 * n4.g), rk);
    fm *= 1.0 - rk;
    if (uBio2.w > 0.5) c = mix(cSand * (0.8 + 0.4 * n4.g), c, smoothstep(1.2, 4.5, shoreH + (n3.g - 0.5) * 3.0));
    float sn = smoothstep(uBio1.x - 180.0, uBio1.x + 260.0, h + (n2.g - 0.5) * 520.0 + (n3.g - 0.5) * 260.0 + N.z * -420.0 - (lm.y - 0.5) * 500.0) * smoothstep(0.62, 0.34, slope + (n3.g - 0.5) * 0.15);
    c = mix(c * 0.72, vec3(0.62, 0.66, 0.72), sn);
    vec4 rw = vec4(0.0); if (min(distance(p, uBase[0].xy), distance(p, uBase[1].xy)) < 1850.0) { rw = runway(p, px, vec2(n4.r, n4.g)); c = mix(c, rw.rgb, rw.a); }
    // Ayrıntı normalleri
    float k = (1.0 - rw.a) * (1.0 - sn * 0.75);
    vec2 dn = (n2.ba - 0.5) * (0.35 + 0.9 * rk) * (1.0 - fl) + (n3.ba - 0.5) * (0.6 + 1.0 * rk) * (1.0 - fl * 0.8) * smoothstep(26000.0, 4000.0, dist) + (n4.ba - 0.5) * (0.4 + 0.9 * fm + 0.6 * rk) * smoothstep(9000.0, 1200.0, dist) + (n5.ba - 0.5) * (0.3 + 0.8 * fm) * det;
    vec3 n = normalize(Ns + vec3(dn.x, 0.0, dn.y) * k);
    float nl = max(dot(n, uSunDir), 0.0), hemi = 0.55 + 0.45 * n.y;
    float self = 1.0 - fm * 0.45 * (1.0 - cr);
    col = c * (uSunCol * nl * sunV * self + uAmb * hemi * ao * 0.6 + uSunCol * vec3(0.05, 0.045, 0.035) * (1.0 - N.y + 0.3));
    col += sn * uSunCol * 0.03 * pow(max(dot(reflect(-V, n), uSunDir), 0.0), 12.0) * sunV;
  }
  gl_FragColor = vec4(applyHaze(col, vP), 1.0);
}`;

export class Terrain {
  constructor(renderer, noise) {
    this.renderer = renderer;
    const g = new THREE.InstancedBufferGeometry(), v = [], ix = [];
    for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) v.push(i / GRID, 0, j / GRID);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const a = j * (GRID + 1) + i, b = a + 1, c = a + GRID + 1, d = c + 1; (i + j) & 1 ? ix.push(a, c, b, b, c, d) : ix.push(a, c, d, a, d, b); }
    // Yama kenarı etekleri: farklı LOD'lar arasındaki çatlakları gizler
    const edge = (f, flip) => { let prev = null; for (let i = 0; i <= GRID; i++) { const [x, z] = f(i / GRID), a = Math.round(z * GRID) * (GRID + 1) + Math.round(x * GRID), b = v.length / 3; v.push(x, -1, z); if (prev) { const pa = prev[0], pb = prev[1]; flip ? ix.push(pa, a, pb, a, b, pb) : ix.push(pa, pb, a, a, pb, b); } prev = [a, b]; } };
    edge(t => [t, 0], false); edge(t => [t, 1], true); edge(t => [0, t], true); edge(t => [1, t], false);
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix);
    this.inst = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 4), 4); this.inst.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aInst', this.inst);
    this.fieldUniforms = { tHN: { value: null }, tHF: { value: null }, tNN: { value: null }, tNF: { value: null }, tLM: { value: null }, tNoise: { value: noise }, uBio1: { value: new THREE.Vector4() }, uBio2: { value: new THREE.Vector4() } };
    const col = () => ({ value: new THREE.Color() });
    this.uniforms = { ...atmoUniforms, ...this.fieldUniforms, tCloud: { value: null }, cGrassA: col(), cGrassB: col(), cForest: col(), cRock: col(), cSoil: col(), cSand: col(), cDeep: col(), cShallow: col(), uBase: { value: [new THREE.Vector4(1e6, 1e6, 0, 1), new THREE.Vector4(1e6, 1e6, 0, 1)] }, uBaseY: { value: [0, 0] }, uDetail: { value: 1 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, defines: { NOISE_N: noise.image.width.toFixed(1) }, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.lodScale = 2.3;
    this.fr = new THREE.Frustum(); this.box = new THREE.Box3(); this.pm = new THREE.Matrix4();
  }
  async load(map, sun, bases, onProgress = () => {}) {
    const d = await new Promise((ok, no) => {
      const w = new Worker('/js/gfx/terrain-worker.js', { type: 'module' });
      w.onmessage = e => { if (e.data.error) { w.terminate(); no(new Error(e.data.error)); } else if (e.data.near) { w.terminate(); ok(e.data); } else onProgress(e.data.progress); };
      w.onerror = e => no(new Error(e.message || 'Harita işlenemedi')); w.postMessage({ map: map.id, sun: { x: sun.x, y: sun.y, z: sun.z } });
    });
    for (const k of ['tHN', 'tHF', 'tNN', 'tNF', 'tLM']) this.uniforms[k].value?.dispose();
    const ft = (a, n) => { const t = new THREE.DataTexture(a, n, n, THREE.RedFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    const bt = (a, n) => { const t = new THREE.DataTexture(a, n, n, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
    const u = this.uniforms, b = map.biome;
    u.tHN.value = ft(d.near, NEAR_N); u.tHF.value = ft(d.far, FAR_N); u.tNN.value = bt(d.nN, NEAR_N); u.tNF.value = bt(d.nF, FAR_N); u.tLM.value = bt(d.lm, NEAR_N / 2);
    u.uBio1.value.set(b.snowLine, b.treeLine, b.forestAmount, b.farmAmount); u.uBio2.value.set(b.farmMaxH, b.dryness, b.village, map.sea ? 1 : 0);
    for (const [k, v] of [['cGrassA', b.grassA], ['cGrassB', b.grassB], ['cForest', b.forest], ['cRock', b.rock], ['cSoil', b.soil], ['cSand', b.sand], ['cDeep', b.waterDeep], ['cShallow', b.waterShallow]]) u[k].value.fromArray(v);
    bases.slice(0, 2).forEach((s, i) => { u.uBase.value[i].set(s.x, s.z, Math.sin(s.hdg), Math.cos(s.hdg)); u.uBaseY.value[i] = s.y; });
    this.field = new HeightField(d.near, d.far); this.buildBounds(); this.mesh.visible = true;
    return this.field;
  }
  // Dörtlü ağaç düğümleri için en düşük/en yüksek yükseklik piramidi
  buildBounds() {
    const n0 = 2 ** (LEVELS - 1), f = this.field; this.lo = []; this.hi = [];
    let lo = new Float32Array(n0 * n0), hi = new Float32Array(n0 * n0);
    for (let j = 0; j < n0; j++) for (let i = 0; i < n0; i++) {
      const x = ORG + i * LEAF, z = ORG + j * LEAF, near = Math.max(Math.abs(x + LEAF / 2), Math.abs(z + LEAF / 2)) < NEAR_HALF + LEAF, st = near ? 60 : 240; let a = 1e9, b = 0;
      for (let v = 0; v <= LEAF; v += st) for (let u = 0; u <= LEAF; u += st) { const h = f.ground(x + u, z + v); if (h < a) a = h; if (h > b) b = h; }
      lo[j * n0 + i] = a; hi[j * n0 + i] = b + 20;
    }
    this.lo.push(lo); this.hi.push(hi);
    for (let n = n0 / 2; n >= 1; n /= 2) {
      const l = new Float32Array(n * n), h = new Float32Array(n * n), pl = this.lo.at(-1), ph = this.hi.at(-1), m = n * 2;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => (j * 2 + b) * m + i * 2 + a); l[j * n + i] = Math.min(...k.map(q => pl[q])); h[j * n + i] = Math.max(...k.map(q => ph[q])); }
      this.lo.push(l); this.hi.push(h);
    }
  }
  update(cam) {
    if (!this.mesh.visible) return;
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.fr.setFromProjectionMatrix(this.pm);
    const c = cam.position, a = this.inst.array; let n = 0;
    const visit = (lv, i, j) => {
      const s = LEAF * 2 ** lv, x = ORG + i * s, z = ORG + j * s, k = j * 2 ** (LEVELS - 1 - lv) + i;
      this.box.min.set(x, this.lo[lv][k], z); this.box.max.set(x + s, this.hi[lv][k], z + s);
      if (!this.fr.intersectsBox(this.box)) return;
      const dx = Math.max(x - c.x, 0, c.x - x - s), dz = Math.max(z - c.z, 0, c.z - z - s), dy = Math.max(this.box.min.y - c.y, 0, c.y - this.box.max.y), d = Math.hypot(dx, dy, dz);
      if (lv > 0 && d < LEAF * this.lodScale * 2 ** (lv - 1)) { const f = (c.x > x + s / 2 ? 1 : 0) | (c.z > z + s / 2 ? 2 : 0); for (let e = 0; e < 4; e++) { const q = f ^ e; visit(lv - 1, i * 2 + (q & 1), j * 2 + (q >> 1)); } return; } // yakından uzağa: örtülen pikseller boyanmaz
      if (n < MAXI) { a[n * 4] = x; a[n * 4 + 1] = z; a[n * 4 + 2] = s; a[n * 4 + 3] = LEAF * this.lodScale * 2 ** lv; n++; }
    };
    visit(LEVELS - 1, 0, 0);
    this.inst.needsUpdate = true; this.mesh.geometry.instanceCount = n; this.count = n;
  }
}
