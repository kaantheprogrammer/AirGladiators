// Alçak uçuşta ölçek hissi veren ayrıntılar: ağaçlar (tamamen GPU'da yerleşir), köyler ve hava üsleri.
import * as THREE from 'three';
import { ATMO_GLSL, atmoUniforms, mulberry } from './atmosphere.js';
import { FIELD_GLSL } from './terrain.js';

const LIT = /* glsl */`vec3 lit(vec3 c, vec3 n, float sh){ return c * (uSunCol * max(dot(n, uSunDir), 0.0) * sh + uAmb * (0.55 + 0.45 * n.y) * 0.6); }`;

export class Scenery {
  constructor(terrain) {
    this.group = new THREE.Group(); this.terrain = terrain;
    // --- Ağaçlar: kamerayı izleyen ızgara
    const S = this.step = 24, H = 62, blob = new THREE.IcosahedronGeometry(1, 0), g = new THREE.InstancedBufferGeometry();
    const p = blob.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, Math.max(-0.62, p.getY(i)));
    g.setAttribute('position', p); blob.computeVertexNormals(); g.setAttribute('normal', blob.attributes.normal);
    const cells = []; for (let j = -H; j < H; j++) for (let i = -H; i < H; i++) if (Math.hypot(i, j) < H) cells.push([i, j, Math.hypot(i, j)]); cells.sort((a, b) => a[2] - b[2]);
    g.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(cells.flatMap(c => [c[0], c[1]])), 2)); this.treeMax = cells.length; g.instanceCount = cells.length;
    const u = this.tu = { ...terrain.uniforms, uOrg: { value: new THREE.Vector2() }, uFar: { value: H * S } };
    this.trees = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: ATMO_GLSL + FIELD_GLSL + LIT + /* glsl */`attribute vec2 aCell; uniform vec2 uOrg; uniform float uFar; uniform vec3 cForest; varying vec3 vC, vW; 
        float h1(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main() {
          vec2 id = aCell + uOrg, p = (id + vec2(h1(id), h1(id + 71.3)) * 0.9) * ${S.toFixed(1)}; float h = heightAt(p), r = h1(id + 9.7);
          vec4 t = textureLod(tNN, uvN(p), 0.0), lm = textureLod(tLM, uvN(p), 0.0); vec2 q = t.xy * 2.0 - 1.0; float ny = sqrt(max(0.02, 1.0 - dot(q, q)));
          float fm = forestMask(p, h, ny, textureLod(tNoise, p / 9200.0, 0.0).g, textureLod(tNoise, p / 1500.0, 0.0).r * 0.55 + textureLod(tNoise, p / 290.0, 0.0).g * 0.45, lm.y);
          fm = max(fm, 0.10 * (1.0 - smoothstep(uBio1.y - 200.0, uBio1.y + 200.0, h)) * uBio1.z * 2.0);
          float d = distance(p, uCam.xz), k = step(r, fm) * step(4.0, h) * smoothstep(uFar, uFar * 0.72, d) * step(0.6, ny);
          float con = step(0.45, uBio1.z * 0.75 + (r - 0.5) * 0.3 + h * 0.00012), sz = 5.0 + 4.5 * h1(id + 3.3);
          vec3 s = mix(vec3(1.0, 0.85, 1.0), vec3(0.62, 1.55, 0.62), con) * sz * k, l = position; l.xz *= mix(1.0, clamp(1.0 - l.y * 0.75, 0.15, 1.4), con);
          vW = vec3(p.x, h, p.y) + vec3(l.x, l.y + 0.55, l.z) * s;
          vec3 n = normalize(normal + vec3(0.0, 0.5, 0.0)); vC = lit(cForest * (0.75 + 0.9 * h1(id + 5.5)) * (0.62 + 0.55 * l.y), n, lm.x * 1.15);
          gl_Position = k > 0.0 ? projectionMatrix * viewMatrix * vec4(vW, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
        }`,
      fragmentShader: ATMO_GLSL + `varying vec3 vC, vW; void main(){ gl_FragColor = vec4(applyHaze(vC, vW), 1.0); }`,
    }));
    this.trees.frustumCulled = false; this.group.add(this.trees);
    this.boxMat = new THREE.ShaderMaterial({
      uniforms: atmoUniforms, side: THREE.DoubleSide,
      vertexShader: ATMO_GLSL + LIT + /* glsl */`attribute vec3 aCol; attribute vec3 aRoof; varying vec3 vC, vW, vL; varying float vR;
        void main() { vec4 w = instanceMatrix * vec4(position, 1.0); vec3 n = normalize(mat3(instanceMatrix) * normal); vR = step(0.1, normal.y); vL = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          float d = distance(w.xyz, uCam); vC = lit(mix(aCol, aRoof, vR), n, 1.0); vW = w.xyz; gl_Position = d > 14000.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * w; }`,
      fragmentShader: ATMO_GLSL + `varying vec3 vC, vW, vL; varying float vR; void main(){ vec3 c = vC; if (vR < 0.5) { vec2 f = fract(vec2((vL.x + vL.z) / 3.2, vL.y / 3.0)); float w = step(0.3, f.x) * step(f.x, 0.7) * step(0.35, f.y) * step(f.y, 0.8) * smoothstep(1800.0, 700.0, distance(vW, uCam)); c *= 1.0 - 0.6 * w; } gl_FragColor = vec4(applyHaze(c, vW), 1.0); }`,
    });
  }
  build(map, field, bases, quality) {
    this.houses?.geometry.dispose(); if (this.houses) this.group.remove(this.houses);
    const rnd = mulberry(4242), L = [], add = (x, z, w, h, d, a, col, roof, y) => L.push([x, y ?? field.ground(x, z) - 1.5, z, w, h, d, a, col, roof]);
    const sea = map.sea, ege = map.id === 'ege', cell = 2700, seaRoof = [[0.36, 0.14, 0.08], [0.32, 0.13, 0.08], [0.30, 0.16, 0.10]];
    for (let j = -9; j < 9; j++) for (let i = -9; i < 9; i++) {
      if (rnd() > map.biome.village) continue;
      const cx = (i + 0.15 + rnd() * 0.7) * cell, cz = (j + 0.15 + rnd() * 0.7) * cell, h = field.ground(cx, cz), n = Math.round(18 + rnd() * rnd() * 90);
      if (h < 4 || h > map.biome.treeLine || bases.some(b => Math.hypot(b.x - cx, b.z - cz) < 2600)) continue;
      const ang = rnd() * 3.14, R = 70 + n * 3.4;
      for (let k = 0; k < n; k++) {
        const a = rnd() * 6.283, q = Math.pow(rnd(), 0.7) * R, x = Math.round((cx + Math.cos(a) * q) / 22) * 22 + rnd() * 5, z = Math.round((cz + Math.sin(a) * q * 0.7) / 22) * 22 + rnd() * 5, y = field.ground(x, z);
        if (y < 3 || Math.abs(field.ground(x + 15, z) - y) > 6 || Math.abs(field.ground(x, z + 15) - y) > 6) continue;
        const w = 0.42 + rnd() * 0.2, big = rnd() < 0.08 ? 1.9 : 1;
        add(x, z, (8 + rnd() * 5) * big, (4.5 + Math.floor(rnd() * 3) * 2.8) * (big > 1 ? 1.4 : 1), (7 + rnd() * 5) * big, ang + (rnd() < 0.5 ? 0 : 1.571), [w + 0.04, w + 0.02, w - 0.05], ege && rnd() < 0.45 ? [0.5, 0.49, 0.46] : seaRoof[(rnd() * 3) | 0]);
      }
    }
    const conc = [0.34, 0.34, 0.32], metal = [0.24, 0.27, 0.28];
    for (const b of bases) {
      const s = Math.sin(b.hdg), c = Math.cos(b.hdg), at = (ac, al) => [b.x + ac * c + al * s, b.z + ac * s - al * c];
      for (let k = -4; k <= 4; k++) { const [x, z] = at(425, k * 95); add(x, z, 42, 13, 60, -b.hdg, conc, metal, b.y - 1); }
      { const [x, z] = at(410, 560); add(x, z, 9, 30, 9, -b.hdg, [0.5, 0.5, 0.48], [0.2, 0.2, 0.2], b.y - 1); add(x, z, 13, 5, 13, -b.hdg, [0.08, 0.1, 0.12], [0.3, 0.3, 0.3], b.y + 28); }
      for (let k = 0; k < 10; k++) { const [x, z] = at(510 + (k % 2) * 60, 340 - k * 70); add(x, z, 34, 8 + (k % 3) * 3, 18, -b.hdg, [0.45, 0.43, 0.38], [0.33, 0.16, 0.1], b.y - 1); }
    }
    // Birim ev: gövde + beşik çatı
    const v = [], q = (a, b, c, d) => v.push(...a, ...b, ...c, ...a, ...c, ...d), t = (a, b, c) => v.push(...a, ...b, ...c), e = 0.5;
    q([-e, 0, e], [e, 0, e], [e, 1, e], [-e, 1, e]); q([e, 0, -e], [-e, 0, -e], [-e, 1, -e], [e, 1, -e]); q([e, 0, e], [e, 0, -e], [e, 1, -e], [e, 1, e]); q([-e, 0, -e], [-e, 0, e], [-e, 1, e], [-e, 1, -e]);
    q([-0.56, 0.97, 0.56], [0.56, 0.97, 0.56], [0.56, 1.32, 0], [-0.56, 1.32, 0]); q([0.56, 0.97, -0.56], [-0.56, 0.97, -0.56], [-0.56, 1.32, 0], [0.56, 1.32, 0]); t([e, 1, e], [e, 1, -e], [e, 1.32, 0]); t([-e, 1, -e], [-e, 1, e], [-e, 1.32, 0]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
    const m = this.houses = new THREE.InstancedMesh(g, this.boxMat, L.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), cA = [], cB = [];
    L.forEach((o, i) => { M.compose(new THREE.Vector3(o[0], o[1], o[2]), Q.setFromAxisAngle(Y, o[6]), new THREE.Vector3(o[3], o[4], o[5])); m.setMatrixAt(i, M); cA.push(...o[7]); cB.push(...o[8]); });
    g.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(cA), 3)); g.setAttribute('aRoof', new THREE.InstancedBufferAttribute(new Float32Array(cB), 3)); m.frustumCulled = false; this.group.add(m);
    this.field = field; this.setQuality(quality);
  }
  setQuality(q) { this.treeQ = q.trees; this.trees.geometry.instanceCount = Math.floor(this.treeMax * q.trees); this.tu.uFar.value = 62 * this.step * Math.sqrt(q.trees || 1); }
  update(cam) {
    if (!this.field) return;
    const agl = cam.position.y - this.field.ground(cam.position.x, cam.position.z);
    this.trees.visible = this.treeQ > 0 && agl < 1300; this.houses.visible = agl < 9000;
    this.tu.uOrg.value.set(Math.floor(cam.position.x / this.step), Math.floor(cam.position.z / this.step));
  }
}
