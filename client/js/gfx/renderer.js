// WebGL2 çizici: HDR hedef + ışıma (bloom) + ton eşleme, otomatik çözünürlük ölçeği.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const QUALITY = {
  dusuk: { name: 'Düşük', scale: 0.75, msaa: 0, fxaa: true, bloom: false, trees: 0, shadow: 0, lod: 1.6, detail: 0, clouds: 0.5 },
  orta: { name: 'Orta', scale: 1, msaa: 0, fxaa: true, bloom: true, trees: 0.55, shadow: 1024, lod: 2.1, detail: 1, clouds: 0.8 },
  yuksek: { name: 'Yüksek', scale: 1, msaa: 4, bloom: true, trees: 1, shadow: 2048, lod: 2.7, detail: 1, clouds: 1 },
};

const quad = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const mat = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ uniforms, vertexShader: quad, fragmentShader, depthTest: false, depthWrite: false });

export class Renderer {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    r.setPixelRatio(1); r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    if (!r.extensions.get('OES_texture_float_linear') || !r.extensions.get('EXT_color_buffer_float')) throw new Error('Ekran kartı gerekli WebGL2 özelliklerini desteklemiyor.');
    const t = { value: null };
    this.down = mat({ t, px: { value: new THREE.Vector2() }, th: { value: 1 } }, `uniform sampler2D t; uniform vec2 px; uniform float th; varying vec2 vUv;
      vec3 s(vec2 o){ vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(24.0)); float l = max(c.r, max(c.g, c.b)); return c * (th > 0.0 ? smoothstep(th, th * 2.2, l) : 1.0); }
      void main(){ gl_FragColor = vec4((s(vec2(-1.0,-1.0)) + s(vec2(1.0,-1.0)) + s(vec2(-1.0,1.0)) + s(vec2(1.0,1.0))) * 0.25, 1.0); }`);
    this.blur = mat({ t: { value: null }, d: { value: new THREE.Vector2() } }, `uniform sampler2D t; uniform vec2 d; varying vec2 vUv;
      void main(){ vec3 c = texture2D(t, vUv).rgb * 0.227; c += (texture2D(t, vUv + d * 1.385).rgb + texture2D(t, vUv - d * 1.385).rgb) * 0.316; c += (texture2D(t, vUv + d * 3.231).rgb + texture2D(t, vUv - d * 3.231).rgb) * 0.0703; gl_FragColor = vec4(c, 1.0); }`);
    this.final = mat({ t: { value: null }, b1: { value: null }, b2: { value: null }, bloom: { value: 0.5 }, vig: { value: 0 }, red: { value: 0 }, gray: { value: 0 }, exposure: { value: 0.70 }, time: { value: 0 } }, `uniform sampler2D t, b1, b2; uniform float bloom, vig, red, gray, exposure, time; varying vec2 vUv;
      vec3 aces(vec3 v){ v = mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777) * v; vec3 a = v * (v + 0.0245786) - 0.000090537, b = v * (0.983729 * v + 0.4329510) + 0.238081; return clamp(mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602) * (a / b), 0.0, 1.0); }
      void main(){
        vec3 c = texture2D(t, vUv).rgb; if (bloom > 0.0) c += (texture2D(b1, vUv).rgb * 0.55 + texture2D(b2, vUv).rgb * 0.6) * bloom;
        c = aces(c * exposure * 1.55); c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        vec2 q = vUv - 0.5; float r = dot(q, q);
        c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))), gray); c *= 1.0 - r * 0.2 - smoothstep(0.02, 0.5, r) * vig;
        c = mix(c, vec3(0.75, 0.05, 0.02), smoothstep(0.12, 0.55, r) * red);
        float n = fract(sin(dot(vUv * 913.7 + time, vec2(12.9898, 78.233))) * 43758.5453); c += (n - 0.5) / 255.0;
        gl_FragColor = vec4(c, dot(c, vec3(0.3, 0.59, 0.11)));
      }`);
    // FXAA: MSAA'nın çok altında maliyetle kenar yumuşatma (parlaklık alfa kanalında gelir)
    this.fxaa = mat({ t, px: { value: new THREE.Vector2() } }, `uniform sampler2D t; uniform vec2 px; varying vec2 vUv;
      void main(){
        vec4 m = texture2D(t, vUv); float nw = texture2D(t, vUv + vec2(-0.5, 0.5) * px).a, ne = texture2D(t, vUv + vec2(0.5, 0.5) * px).a, sw = texture2D(t, vUv + vec2(-0.5, -0.5) * px).a, se = texture2D(t, vUv + vec2(0.5, -0.5) * px).a;
        float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se)));
        if (hi - lo < max(0.03, hi * 0.09)) { gl_FragColor = vec4(m.rgb, 1.0); return; }
        vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se)); float r = max((nw + ne + sw + se) * 0.03125, 0.0078);
        d = clamp(d / (min(abs(d.x), abs(d.y)) + r), -8.0, 8.0) * px;
        vec3 a = 0.5 * (textureLod(t, vUv - d / 6.0, 0.0).rgb + textureLod(t, vUv + d / 6.0, 0.0).rgb), b = a * 0.5 + 0.25 * (textureLod(t, vUv - d * 0.5, 0.0).rgb + textureLod(t, vUv + d * 0.5, 0.0).rgb);
        float l = dot(b, vec3(0.3, 0.59, 0.11)); gl_FragColor = vec4(l < lo || l > hi ? a : b, 1.0);
      }`);
    this.fsq = new FullScreenQuad(this.final); this.dyn = 1; this.ft = 16; this.setQuality('orta');
  }
  setQuality(id) { this.q = QUALITY[id] || QUALITY.orta; this.qid = QUALITY[id] ? id : 'orta'; this.r.shadowMap.enabled = this.q.shadow > 0; this.dyn = 1; this.w = 0; this.resize(); }
  resize() {
    const cw = this.r.domElement.clientWidth || innerWidth, ch = this.r.domElement.clientHeight || innerHeight, pr = Math.min(devicePixelRatio || 1, 1.5);
    const s = this.q.scale * this.dyn * Math.min(pr, Math.sqrt(2560 * 1440 / (cw * ch))), w = Math.max(320, Math.round(cw * s)), h = Math.max(180, Math.round(ch * s));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h; this.r.setSize(w, h, false);
    for (const k of ['rt', 'a1', 'a2', 'c1', 'c2', 'ldr']) this[k]?.dispose();
    const o = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: false, // R11G11B10: yarı bellek trafiği
      magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter };
    this.rt = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: true, samples: this.q.msaa }); this.rt.depthTexture = null;
    this.ldr = this.q.fxaa ? new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter }) : null;
    const q = d => [Math.max(8, w / d | 0), Math.max(8, h / d | 0)];
    this.a1 = new THREE.WebGLRenderTarget(...q(4), o); this.a2 = new THREE.WebGLRenderTarget(...q(4), o); this.c1 = new THREE.WebGLRenderTarget(...q(16), o); this.c2 = new THREE.WebGLRenderTarget(...q(16), o);
  }
  // Kare süresine göre çözünürlüğü ayarla (zayıf ekran kartları için)
  adapt(dt) {
    this.ft += (Math.min(dt, 0.1) * 1000 - this.ft) * 0.04; this.cool = (this.cool || 0) - dt; if (this.cool > 0) return;
    // En düşük çözünürlükte bile yavaşsa bir alt kaliteye geçilmesini iste
    if (this.ft > 24 && this.dyn <= 0.6) { this.slow = (this.slow || 0) + 1; this.cool = 1.5; if (this.slow >= 3) { this.slow = 0; this.onSlow?.(); } return; } this.slow = 0;
    if (this.ft > 21 && this.dyn > 0.55) { this.dyn = Math.max(0.55, this.dyn - 0.08); this.cool = 1.5; this.resize(); }
    else if (this.ft < 17.2 && this.dyn < 1) { this.dyn = Math.min(1, this.dyn + 0.04); this.cool = 5; this.resize(); }
  }
  pass(m, target) { this.fsq.material = m; this.r.setRenderTarget(target); this.fsq.render(this.r); }
  render(scene, cam, fx = {}) {
    const r = this.r; r.info.reset(); r.setRenderTarget(this.rt); r.clear(); r.render(scene, cam);
    const F = this.final.uniforms; F.t.value = this.rt.texture; F.bloom.value = 0;
    if (this.q.bloom) {
      const D = this.down.uniforms, B = this.blur.uniforms, bl = (a, b) => { B.t.value = a.texture; B.d.value.set(1 / a.width, 0); this.pass(this.blur, b); B.t.value = b.texture; B.d.value.set(0, 1 / a.height); this.pass(this.blur, a); };
      D.t.value = this.rt.texture; D.px.value.set(1 / this.w, 1 / this.h); D.th.value = 1.5; this.pass(this.down, this.a1); bl(this.a1, this.a2);
      D.t.value = this.a1.texture; D.px.value.set(1 / this.a1.width, 1 / this.a1.height); D.th.value = 0; this.pass(this.down, this.c1); bl(this.c1, this.c2); bl(this.c1, this.c2);
      F.b1.value = this.a1.texture; F.b2.value = this.c1.texture; F.bloom.value = 0.75;
    }
    F.vig.value = fx.vig || 0; F.red.value = fx.red || 0; F.gray.value = fx.gray || 0; F.time.value = (F.time.value + 0.37) % 7;
    this.pass(this.final, this.ldr); if (this.ldr) { this.fxaa.uniforms.t.value = this.ldr.texture; this.fxaa.uniforms.px.value.set(1 / this.w, 1 / this.h); this.pass(this.fxaa, null); }
  }
}
