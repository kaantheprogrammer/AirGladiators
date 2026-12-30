// Kümülüs bulutları: sıralı örnek sprite'lar + araziye düşen bulut gölgesi haritası.
import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms, mulberry } from './atmosphere.js';

function puffTexture(n = 256) {
  const rnd = mulberry(77), d = new Uint8Array(n * n * 4), oct = [];
  for (let o = 0, c = 4; o < 6; o++, c *= 2) oct.push([c, new Float32Array((c + 1) ** 2).map(() => rnd())]);
  const fbm = (x, y) => { let s = 0, a = 0.5; for (const [c, g] of oct) { const u = x * c, v = y * c, i = Math.min(c - 1, u | 0), j = Math.min(c - 1, v | 0); let p = u - i, q = v - j; p = p * p * (3 - 2 * p); q = q * q * (3 - 2 * q); const k = j * (c + 1) + i; s += a * ((g[k] * (1 - p) + g[k + 1] * p) * (1 - q) + (g[k + c + 1] * (1 - p) + g[k + c + 2] * p) * q); a *= 0.55; } return s / 1.07; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, r = Math.hypot(u - 0.5, v - 0.5) * 2, f = fbm(u, v), i = (y * n + x) * 4;
    const a = Math.max(0, Math.min(1, (1 - r) * 1.9 - (1 - f) * 0.95)), e = a * a * (3 - 2 * a);
    d[i] = d[i + 1] = d[i + 2] = Math.min(255, 105 + f * 190); d[i + 3] = e * 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

export class Clouds {
  constructor() {
    this.tex = puffTexture();
    const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...atmoUniforms, tP: { value: this.tex } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: ATMO_GLSL + /* glsl */`attribute vec4 aP; attribute vec4 aC; varying vec2 vUv; varying vec3 vW, vN; varying float vA, vB;
        void main() {
          vec4 mv = viewMatrix * vec4(aP.xyz, 1.0); float a = aC.w * 6.2832, s = sin(a), c = cos(a); vec2 q = mat2(c, -s, s, c) * position.xy;
          vUv = position.xy * 0.5 + 0.5; vec2 o = q * aP.w; mv.xy += o;
          vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vW = aP.xyz + R * o.x + U * o.y; vN = (vW - aC.xyz); vB = aP.w;
          vA = smoothstep(aP.w * 0.25, aP.w * 1.3, -mv.z) * smoothstep(75000.0, 50000.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: ATMO_GLSL + /* glsl */`uniform sampler2D tP; varying vec2 vUv; varying vec3 vW, vN; varying float vA, vB;
        void main() {
          vec4 t = texture2D(tP, vUv); float a = t.a * vA * 0.9; if (a < 0.004) discard;
          vec3 n = normalize(vN * vec3(1.0, 1.9, 1.0) + vec3(0.0, 120.0, 0.0)), v = normalize(vW - uCam);
          float l = clamp(dot(n, uSunDir) * 0.5 + 0.5, 0.0, 1.0), up = clamp(n.y * 0.5 + 0.5, 0.0, 1.0), mu = max(dot(v, uSunDir), 0.0);
          vec3 c = uSunCol * (0.07 + 0.30 * l * l) * (0.65 + 0.5 * t.r) + uAmb * mix(0.42, 0.72, up) + uSunCol * pow(mu, 10.0) * 0.30 * (1.0 - t.a);
          c *= 0.86 + 0.2 * t.r;
          gl_FragColor = vec4(applyHaze(c, vW) * a, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  build(map, field, amount) {
    const rnd = mulberry(map.id.length * 991 + 5), P = [], C = [], base = map.id === 'kackar' ? 3300 : map.id === 'kapadokya' ? 3500 : 2050;
    const N = Math.round(105 * amount), sh = new Float32Array(256 * 256), blob = (x, z, r, k) => { const px = 256 / 61440, cx = x * px + 128, cz = z * px + 128, rr = Math.max(1.2, r * px); for (let j = Math.floor(cz - rr); j <= cz + rr; j++) for (let i = Math.floor(cx - rr); i <= cx + rr; i++) if (i >= 0 && j >= 0 && i < 256 && j < 256) { const d = Math.hypot(i - cx, j - cz) / rr; if (d < 1) sh[j * 256 + i] = Math.min(1, sh[j * 256 + i] + k * (1 - d * d)); } };
    for (let i = 0; i < N; i++) {
      const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 42000, cx = Math.cos(a) * r, cz = Math.sin(a) * r, big = 0.55 + rnd() * rnd() * 1.6, y = base + rnd() * 900;
      if (field.ground(cx, cz) > y - 500) continue;
      const w = 900 * big, h = 330 * big, n = Math.round(9 + big * 9);
      for (let k = 0; k < n; k++) {
        const t = rnd() * 6.283, q = Math.sqrt(rnd()), hh = (1 - q * q) * h * (0.4 + rnd() * 1.1), s = (330 - 130 * q + rnd() * 120) * big;
        const x = cx + Math.cos(t) * q * w, z = cz + Math.sin(t) * q * w * 0.75;
        P.push(x, y + hh + s * 0.35, z, s); C.push(cx, y - 30, cz, rnd()); if (r < 32000) blob(x, z, s * 1.15, 0.3);
      }
    }
    this.n = P.length / 4; this.P = new Float32Array(P); this.C = new Float32Array(C); this.ord = Uint32Array.from({ length: this.n }, (_, i) => i); this.key = new Float32Array(this.n);
    this.aP = new THREE.InstancedBufferAttribute(new Float32Array(P), 4); this.aC = new THREE.InstancedBufferAttribute(new Float32Array(C), 4);
    this.aP.setUsage(THREE.DynamicDrawUsage); this.aC.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute('aP', this.aP); this.geo.setAttribute('aC', this.aC); this.geo.instanceCount = this.n; this.last = null;
    this.shadow?.dispose(); const d = new Uint8Array(256 * 256); for (let i = 0; i < d.length; i++) d[i] = sh[i] * 255;
    this.shadow = new THREE.DataTexture(d, 256, 256, THREE.RedFormat); this.shadow.magFilter = this.shadow.minFilter = THREE.LinearFilter; this.shadow.needsUpdate = true;
    return this.shadow;
  }
  update(cam) {
    const c = cam.position; if (!this.n || (this.last && this.last.distanceToSquared(c) < 60 * 60)) return; // her karede sıralama gerekmez
    this.last = (this.last || new THREE.Vector3()).copy(c);
    const { P, C, key, ord } = this; for (let i = 0; i < this.n; i++) key[i] = (P[i * 4] - c.x) ** 2 + (P[i * 4 + 1] - c.y) ** 2 + (P[i * 4 + 2] - c.z) ** 2;
    ord.sort((a, b) => key[b] - key[a]);
    const a = this.aP.array, b = this.aC.array; for (let i = 0; i < this.n; i++) { const k = ord[i] * 4, q = i * 4; for (let j = 0; j < 4; j++) { a[q + j] = P[k + j]; b[q + j] = C[k + j]; } }
    this.aP.needsUpdate = this.aC.needsUpdate = true;
  }
}
