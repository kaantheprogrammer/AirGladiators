// Gökyüzü, pus ve güneş: arazi, su, bulut ve uçak dışı her şey aynı atmosfer fonksiyonunu kullanır.
import * as THREE from 'three';
import { TIMES } from '/shared/maps.js';

export const atmoUniforms = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
  uHaze: { value: 0.000022 }, uTime: { value: 0 }, uCam: { value: new THREE.Vector3() },
};

const PRESETS = {
  gunduz: { sun: [3.3, 3.05, 2.7], amb: [0.46, 0.56, 0.72], zenith: [0.05, 0.19, 0.60], horizon: [0.56, 0.76, 1.02], glow: [0.55, 0.45, 0.32], haze: 0.000021 },
  aksam: { sun: [3.9, 1.9, 0.75], amb: [0.36, 0.40, 0.60], zenith: [0.06, 0.15, 0.43], horizon: [0.92, 0.55, 0.38], glow: [2.2, 0.9, 0.28], haze: 0.000028 },
};

export function setTimeOfDay(id) {
  const t = TIMES[id] || TIMES.gunduz, p = PRESETS[t.id], az = t.sunAz * Math.PI / 180, el = t.sunEl * Math.PI / 180, u = atmoUniforms;
  u.uSunDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  u.uSunCol.value.fromArray(p.sun); u.uAmb.value.fromArray(p.amb); u.uZenith.value.fromArray(p.zenith);
  u.uHorizon.value.fromArray(p.horizon); u.uGlow.value.fromArray(p.glow); u.uHaze.value = p.haze;
  return { dir: u.uSunDir.value.clone(), color: u.uSunCol.value.clone(), amb: u.uAmb.value.clone() };
}

export const ATMO_GLSL = /* glsl */`
uniform vec3 uSunDir, uSunCol, uAmb, uZenith, uHorizon, uGlow, uCam;
uniform float uHaze, uTime;
vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0), mu = max(dot(d, uSunDir), 0.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-h * 4.2));
  c = mix(c, uHorizon * 1.12, exp(-h * 16.0) * 0.6);
  c += uGlow * (pow(mu, 5.0) * 0.16 + pow(mu, 40.0) * 0.28) * (0.35 + 0.65 * exp(-h * 3.0));
  return c;
}
// Yükseklikle seyrelen pus; dalga boyuna göre farklı sönümlenir, bu yüzden uzak dağlar mavileşir.
vec3 applyHaze(vec3 col, vec3 p) {
  vec3 d = p - uCam; float L = length(d), H = 2600.0;
  float a = exp(-max(uCam.y, 0.0) / H), b = exp(-max(p.y, 0.0) / H), dy = (p.y - uCam.y) / H;
  float od = uHaze * L * (abs(dy) > 0.002 ? (a - b) / dy : a) + uHaze * 0.16 * L;
  vec3 T = exp(-od * vec3(0.75, 1.0, 1.45));
  vec3 v = d / max(L, 1.0); v.y = max(v.y, 0.015);
  return col * T + skyColor(normalize(v)) * (1.0 - T);
}
`;

export class Sky {
  constructor(noise, env = false) { // env: yansıma haritası için ufkun altına zemin rengi koyar
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...atmoUniforms, tNoise: { value: noise }, uDisc: { value: env ? 0 : 1 }, uGnd: { value: env ? 1 : 0 } }, depthWrite: false, side: THREE.BackSide,
      vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0); gl_Position.z = gl_Position.w * 0.9999999; }`,
      fragmentShader: ATMO_GLSL + /* glsl */`
        uniform sampler2D tNoise; uniform float uDisc, uGnd; varying vec3 vD;
        void main() {
          vec3 d = normalize(vD); vec3 c = skyColor(normalize(vec3(d.x, max(d.y, 0.002), d.z)));
          float mu = dot(d, uSunDir);
          if (d.y > 0.02) { // yüksek sirüs bulutları
            vec2 p = d.xz / (d.y + 0.12);
            float n = texture2D(tNoise, p * vec2(0.05, 0.16) + uTime * 0.0004).r * 0.6 + texture2D(tNoise, p * vec2(0.13, 0.5) + 0.3).g * 0.4;
            float m = texture2D(tNoise, p * 0.035 + 0.6).r;
            float k = smoothstep(0.48, 0.85, n) * smoothstep(0.42, 0.68, m) * smoothstep(0.02, 0.25, d.y);
            c = mix(c, uSunCol * 0.26 + uAmb * 0.45 + uGlow * pow(max(mu, 0.0), 6.0) * 0.5, k * 0.55);
          }
          c += uDisc * uSunCol * (smoothstep(0.99992, 0.99997, mu) * 14.0 + pow(max(mu, 0.0), 900.0) * 0.9);
          if (uGnd > 0.5) c = mix(c, vec3(dot(c, vec3(0.25, 0.6, 0.15))) * vec3(0.97, 1.0, 1.06), 0.6);
          c = mix(c, vec3(0.17, 0.165, 0.13) * (uSunCol * max(uSunDir.y, 0.1) + uAmb * 0.7), uGnd * smoothstep(0.03, -0.06, d.y));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 100; // en son, yalnız boş kalan pikseller
  }
}

// Döşenebilir gürültü dokusu: R düşük frekans fbm, G yüksek frekans fbm, BA = G'nin türevi (normal pertürbasyonu)
export function makeNoiseTexture(n = 512) {
  const rnd = mulberry(1234), fbm = (cells, oct, gain) => {
    const out = new Float32Array(n * n); let amp = 1, tot = 0;
    for (let o = 0; o < oct; o++, amp *= gain, cells *= 2) {
      const g = new Float32Array(cells * cells).map(() => rnd()); tot += amp; const s = cells / n;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = x * s, v = y * s, i = u | 0, j = v | 0; let a = u - i, b = v - j; a = a * a * a * (a * (a * 6 - 15) + 10); b = b * b * b * (b * (b * 6 - 15) + 10);
        const i1 = (i + 1) % cells, j1 = (j + 1) % cells;
        out[y * n + x] += amp * ((g[j * cells + i] * (1 - a) + g[j * cells + i1] * a) * (1 - b) + (g[j1 * cells + i] * (1 - a) + g[j1 * cells + i1] * a) * b);
      }
    }
    let lo = 1e9, hi = -1e9; for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
    return out;
  };
  const A = fbm(4, 6, 0.52), B = fbm(16, 5, 0.6), d = new Uint8Array(n * n * 4), at = (x, y) => B[((y + n) % n) * n + (x + n) % n];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4;
    d[i] = A[y * n + x] * 255; d[i + 1] = B[y * n + x] * 255;
    d[i + 2] = Math.max(0, Math.min(255, 128 + (at(x + 1, y) - at(x - 1, y)) * 900)); d[i + 3] = Math.max(0, Math.min(255, 128 + (at(x, y + 1) - at(x, y - 1)) * 900));
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
export function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
