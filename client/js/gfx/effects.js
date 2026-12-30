// Parçacıklar, kanat ucu izleri, izli mermiler, füze dumanı, fişek ve patlamalar.
import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms } from './atmosphere.js';

const CAP = 12000, TR = 420, RIB = 40, RPT = 72;
const rnd = (a, b) => a + Math.random() * (b - a);

export class Effects {
  constructor(puff) {
    this.group = new THREE.Group(); this.now = 0; this.head = 0; this.flares = []; this.bullets = [];
    this.pu = { ...atmoUniforms, tP: { value: puff }, uNow: { value: 0 } };
    // --- Parçacıklar: konum GPU'da hesaplanır, CPU yalnızca doğanları yazar
    const g = this.pg = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = CAP;
    this.at = ['aA', 'aB', 'aC', 'aD'].map(n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    this.at[0].array.fill(-1e6);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.pu, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: ATMO_GLSL + /* glsl */`attribute vec4 aA, aB, aC, aD; uniform float uNow; varying vec2 vUv; varying vec4 vC; varying vec3 vW; varying float vAdd;
        void main() { float age = uNow - aA.w, t = age / aB.w; if (t < 0.0 || t >= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          vec3 p = aA.xyz + aB.xyz * (1.0 - exp(-1.6 * age)) / 1.6; float s = mix(aC.x, aC.y, 1.0 - pow(1.0 - t, 2.2)), a = aC.z + t * 0.7; vec4 mv = viewMatrix * vec4(p, 1.0);
          float c = cos(a), n = sin(a); mv.xy += mat2(c, -n, n, c) * position.xy * s; vUv = position.xy * 0.5 + 0.5; vW = p; vAdd = aC.w;
          float f = aC.w > 0.5 ? pow(1.0 - t, 1.4) : smoothstep(0.0, 0.06, t) * pow(1.0 - t, 1.3); vC = vec4(aD.rgb, aD.a * f * smoothstep(0.4, 3.0, -mv.z)); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: ATMO_GLSL + /* glsl */`uniform sampler2D tP; varying vec2 vUv; varying vec4 vC; varying vec3 vW; varying float vAdd;
        void main() { vec4 t = texture2D(tP, vUv); float r = length(vUv - 0.5) * 2.0;
          if (vAdd > 0.5) { float a = (vAdd > 1.5 ? pow(max(1.0 - r, 0.0), 2.2) : t.a * t.r * 1.3) * vC.a; gl_FragColor = vec4(vC.rgb * a, 0.0); }
          else { float a = t.a * vC.a; if (a < 0.003) discard; vec3 c = vC.rgb * (uSunCol * 0.36 * (0.6 + 0.6 * t.r) + uAmb * 0.42); gl_FragColor = vec4(applyHaze(c, vW) * a, a); } }`,
    }));
    m.frustumCulled = false; m.renderOrder = 10; this.group.add(m); this.pm = m; this.top = 0; this.until = -1;
    // --- İzli mermiler
    const tg = this.tg = new THREE.InstancedBufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); tg.setIndex([0, 1, 2, 0, 2, 3]);
    this.ta = new THREE.InstancedBufferAttribute(new Float32Array(TR * 3), 3); this.tb = new THREE.InstancedBufferAttribute(new Float32Array(TR * 3), 3); this.ta.setUsage(THREE.DynamicDrawUsage); this.tb.setUsage(THREE.DynamicDrawUsage); tg.setAttribute('aP', this.ta); tg.setAttribute('aQ', this.tb); tg.instanceCount = 0;
    const tm = new THREE.Mesh(tg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aP, aQ; varying vec2 vU; void main(){ vec4 a = viewMatrix * vec4(aP, 1.0), b = viewMatrix * vec4(aQ, 1.0); vec4 m = mix(a, b, position.y); vec2 d = normalize(b.xy / -min(b.z, -1.0) - a.xy / -min(a.z, -1.0) + 1e-5); m.xy += vec2(-d.y, d.x) * position.x * max(0.13, -m.z * 0.0016); vU = position.xy; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec2 vU; void main(){ float a = pow(clamp(1.0 - abs(vU.x), 0.0, 1.0), 1.5) * pow(clamp(vU.y, 0.0, 1.0), 1.1); gl_FragColor = vec4(vec3(6.5, 3.2, 0.95) * a, 1.0); }` }));
    tm.frustumCulled = false; tm.renderOrder = 11; this.group.add(tm);
    // --- Şeritler: kanat ucu buharı
    this.rib = Array.from({ length: RIB }, () => ({ key: null, n: 0, pts: new Float32Array(RPT * 5), idle: 0 }));
    const rg = this.rg = new THREE.BufferGeometry(), nv = RIB * RPT * 2; this.rp = new THREE.BufferAttribute(new Float32Array(nv * 3), 3); this.rt = new THREE.BufferAttribute(new Float32Array(nv * 4), 4); this.rp.setUsage(THREE.DynamicDrawUsage); this.rt.setUsage(THREE.DynamicDrawUsage); rg.setAttribute('position', this.rp); rg.setAttribute('aT', this.rt);
    const ix = []; for (let r = 0; r < RIB; r++) for (let i = 0; i < RPT - 1; i++) { const a = (r * RPT + i) * 2; ix.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } rg.setIndex(ix);
    const rm = new THREE.Mesh(rg, new THREE.ShaderMaterial({ uniforms: atmoUniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: ATMO_GLSL + `attribute vec4 aT; varying float vA, vS; varying vec3 vW; void main(){ vec4 m = viewMatrix * vec4(position, 1.0); vec3 t = mat3(viewMatrix) * aT.xyz; vec2 d = normalize(t.xy + 1e-5); float s = sign(aT.w), a = abs(aT.w) - 1.0; m.xy += vec2(-d.y, d.x) * s * (0.10 + (1.0 - a) * 0.55); vA = a; vS = s; vW = position; gl_Position = projectionMatrix * m; }`,
      fragmentShader: ATMO_GLSL + `varying float vA, vS; varying vec3 vW; void main(){ float a = vA * vA * 0.55 * (1.0 - vS * vS); if (a < 0.003) discard; gl_FragColor = vec4(applyHaze(uSunCol * 0.27 + uAmb * 0.45, vW) * a, a); }` }));
    rm.frustumCulled = false; rm.renderOrder = 9; this.group.add(rm); this.rm = rm;
  }
  // add: 0 duman, 1 ateş (dokulu, toplamalı), 2 yumuşak parıltı
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, add = 0) {
    const i = this.head, [A, B, C, D] = this.at.map(q => q.array), k = i * 4; this.head = (i + 1) % CAP; this.wrote = (this.wrote || 0) + 1; if (i >= this.top) this.top = i + 1; if (this.now + life > this.until) this.until = this.now + life;
    A[k] = x; A[k + 1] = y; A[k + 2] = z; A[k + 3] = this.now; B[k] = vx; B[k + 1] = vy; B[k + 2] = vz; B[k + 3] = life; C[k] = s0; C[k + 1] = s1; C[k + 2] = Math.random() * 6.28; C[k + 3] = add; D[k] = r; D[k + 1] = g; D[k + 2] = b; D[k + 3] = a;
  }
  explosion(p, s = 1, v = { x: 0, y: 0, z: 0 }) {
    const e = (n, sp, f) => { for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), c = rnd(-1, 1), q = Math.sqrt(1 - c * c), k = sp * rnd(0.35, 1); f(Math.cos(a) * q * k + v.x * .4, c * k + v.y * .4, Math.sin(a) * q * k + v.z * .4); } }, { x, y, z } = p;
    this.emit(x, y, z, v.x * .3, v.y * .3, v.z * .3, .16, 14 * s, 34 * s, 3.6, 2.4, 1.3, 1, 2);
    e(Math.ceil(9 * s), 34 * s, (a, b, c) => this.emit(x, y, z, a, b, c, rnd(.4, .9), 4 * s, 13 * s, 2.6, .95, .22, .9, 1));
    e(Math.ceil(12 * s), 30 * s, (a, b, c) => this.emit(x, y, z, a, b + 3, c, rnd(1.8, 4.2), 6 * s, 21 * s, .12, .11, .10, .72));
    e(Math.ceil(20 * s), 150 * s, (a, b, c) => this.emit(x, y, z, a, b, c, rnd(.4, 1.3), .9, .3, 4, 2.2, .8, 1, 2));
  }
  splash(p, sea) { for (let i = 0; i < 26; i++) { const a = rnd(0, 6.283), r = rnd(4, 26); this.emit(p.x, p.y + 1, p.z, Math.cos(a) * r, rnd(18, 70), Math.sin(a) * r, rnd(1.6, 3.6), 4, rnd(14, 26), ...(sea ? [1.5, 1.55, 1.6] : [.42, .34, .25]), .7); } }
  hitSparks(p, v) { for (let i = 0; i < 7; i++) this.emit(p.x + rnd(-3, 3), p.y + rnd(-1.5, 1.5), p.z + rnd(-3, 3), v.x + rnd(-40, 40), v.y + rnd(-40, 40), v.z + rnd(-40, 40), rnd(.15, .4), 1.3, .3, 4, 2.4, 1, 1, 2); this.emit(p.x, p.y, p.z, v.x * .9, v.y * .9, v.z * .9, .6, 1.5, 5, .3, .3, .3, .5); }
  missileTrail(m, p, v, dt, burning, scale = 1) { // duman aralığı hızdan bağımsız kalsın diye mesafeyle yayılır
    const L = Math.hypot(v.x, v.y, v.z) || 1, d = L * dt; m.acc = (m.acc || 0) + d; const step = 3.4 / scale;
    if (burning) this.emit(p.x - v.x / L * 2.2, p.y - v.y / L * 2.2, p.z - v.z / L * 2.2, v.x, v.y, v.z, .05, 1.8, 1.2, 5, 3, 1.4, 1, 2);
    while (m.acc > step) { m.acc -= step; const k = m.acc / L; if (burning || Math.random() < .25) this.emit(p.x - v.x * k, p.y - v.y * k, p.z - v.z * k, rnd(-1.5, 1.5), rnd(-1, 2), rnd(-1.5, 1.5), burning ? rnd(2.2, 3.4) : 1.2, 1.3, burning ? rnd(4.5, 7) : 2.5, .92, .92, .94, burning ? .42 : .14); }
  }
  damageSmoke(o, p, v, dt, k) { o.dsm = (o.dsm || 0) + dt * 34; while (o.dsm > 1) { o.dsm--; const q = Math.random() * dt; this.emit(p.x - v.x * q, p.y - v.y * q, p.z - v.z * q, v.x * .12, v.y * .12 + 1, v.z * .12, rnd(1, 2.4), 1.2, 6 + 6 * k, .10, .095, .09, .28 + .4 * k); if (k > .65 && Math.random() < .5) this.emit(p.x, p.y, p.z, v.x * .8, v.y * .8, v.z * .8, .22, 1.5, 3, 3, 1.3, .35, .8, 1); } }
  flareSalvo(p, v) { for (let i = 0; i < 4; i++) this.flares.push({ p: { ...p }, v: { x: v.x * .72 + rnd(-26, 26), y: v.y * .72 - rnd(6, 26), z: v.z * .72 + rnd(-26, 26) }, t: 0, d: i * .09, acc: 0 }); }
  bullet(p, v) { if (this.bullets.length < TR) this.bullets.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, t: 0 }); }
  ribbon(key, p, on) {
    let r = this.rib.find(q => q.key === key); if (!r) { if (!on) return; r = this.rib.find(q => q.key === null); if (!r) return; r.key = key; r.n = 0; }
    const P = r.pts; if (r.n === 0 || Math.hypot(P[0] - p.x, P[1] - p.y, P[2] - p.z) > 7) { P.copyWithin(5, 0, (RPT - 1) * 5); r.n = Math.min(RPT, r.n + 1); } P[0] = p.x; P[1] = p.y; P[2] = p.z; P[3] = this.now; P[4] = on; r.idle = 0;
  }
  dropRibbon(key) { for (const r of this.rib) if (r.key === key) r.key = 'x' + Math.random(); }
  update(dt, ground) {
    this.now += dt; this.pu.uNow.value = this.now;
    // Fişekler
    this.flares = this.flares.filter(f => { if ((f.d -= dt) > 0) { f.p.x += f.v.x * dt; f.p.y += f.v.y * dt; f.p.z += f.v.z * dt; return true; } f.t += dt; const k = Math.exp(-1.1 * dt); f.v.x *= k; f.v.z *= k; f.v.y = f.v.y * k - 9 * dt; f.p.x += f.v.x * dt; f.p.y += f.v.y * dt; f.p.z += f.v.z * dt; const a = Math.min(1, (3.2 - f.t) * 1.5); this.emit(f.p.x, f.p.y, f.p.z, f.v.x, f.v.y, f.v.z, .05, 7 * a, 4 * a, 5, 3.6, 2, 1, 2); f.acc += dt; if (f.acc > .035) { f.acc = 0; this.emit(f.p.x, f.p.y, f.p.z, f.v.x * .1, f.v.y * .1, f.v.z * .1, rnd(1.4, 2.4), 1, 4.5, .85, .85, .87, .34); } return f.t < 3.2; });
    // Mermiler
    let n = 0; const A = this.ta.array, B = this.tb.array;
    this.bullets = this.bullets.filter(b => { b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.t > 1.35 || (ground && b.y < ground(b.x, b.z))) return false; const s = Math.min(b.t, .034); A[n * 3] = b.x - b.vx * s; A[n * 3 + 1] = b.y - b.vy * s; A[n * 3 + 2] = b.z - b.vz * s; B[n * 3] = b.x; B[n * 3 + 1] = b.y; B[n * 3 + 2] = b.z; n++; return true; });
    this.tg.instanceCount = n; if (n) { this.ta.needsUpdate = this.tb.needsUpdate = true; }
    // Şeritler
    const P = this.rp.array, T = this.rt.array;
    let live0 = 0; // yalnız etkin şeritler yazılır ve çizilir
    for (let r = 0; r < RIB; r++) { const R = this.rib[r]; if (R.key !== null && (R.idle += dt) > 1.6) R.key = null; if (R.key === null || R.n < 2) continue; let lx = 0, ly = 0, lz = 0; const slot = live0++;
      for (let i = 0; i < RPT; i++) { const o = (slot * RPT + i) * 2, live = i < R.n, q = Math.min(i, Math.max(0, R.n - 1)) * 5; let a = 0; if (live) { a = Math.max(0, 1 - (this.now - R.pts[q + 3]) / 1.5) * R.pts[q + 4]; const j = Math.min(i + 1, R.n - 1) * 5, h = Math.max(i - 1, 0) * 5; lx = R.pts[h] - R.pts[j]; ly = R.pts[h + 1] - R.pts[j + 1]; lz = R.pts[h + 2] - R.pts[j + 2]; }
        for (let s = 0; s < 2; s++) { const k = (o + s) * 3, t = (o + s) * 4; P[k] = R.pts[q]; P[k + 1] = R.pts[q + 1]; P[k + 2] = R.pts[q + 2]; T[t] = lx; T[t + 1] = ly; T[t + 2] = lz; T[t + 3] = (s ? 1 : -1) * (1 + a); } } }
    this.rm.visible = live0 > 0; if (live0) { this.rg.setDrawRange(0, live0 * (RPT - 1) * 6); for (const [a, s] of [[this.rp, 3], [this.rt, 4]]) { a.clearUpdateRanges(); a.addUpdateRange(0, live0 * RPT * 2 * s); a.needsUpdate = true; } }
    // Yeni parçacıkları GPU'ya gönder
    if (this.wrote) { const w = Math.min(this.wrote, CAP), s = (this.head - w + CAP) % CAP; for (const a of this.at) { a.clearUpdateRanges(); if (s + w <= CAP) a.addUpdateRange(s * 4, w * 4); else { a.addUpdateRange(s * 4, (CAP - s) * 4); a.addUpdateRange(0, (s + w - CAP) * 4); } a.needsUpdate = true; } this.wrote = 0; }
    this.pm.visible = this.now < this.until; this.pg.instanceCount = this.top; if (!this.pm.visible) this.head = this.top = 0;
  }
  clear() { this.at[0].array.fill(-1e6); for (const a of this.at) { a.clearUpdateRanges(); a.needsUpdate = true; } this.wrote = this.head = this.top = 0; this.until = -1; this.flares = []; this.bullets = []; for (const r of this.rib) r.key = null; }
}
