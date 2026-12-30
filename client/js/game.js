// Oyun döngüsü: dünya, istemci tahmini, diğer uçakların enterpolasyonu, kamera, hedefleme.
import * as THREE from 'three';
import { Sky, makeNoiseTexture, setTimeOfDay, atmoUniforms } from './gfx/atmosphere.js';
import { Terrain } from './gfx/terrain.js';
import { Clouds } from './gfx/clouds.js';
import { Scenery } from './gfx/scenery.js';
import { PlaneModel, initAircraftAssets, loadPlanes, makeMissileMesh } from './gfx/aircraft.js';
import { Effects } from './gfx/effects.js';
import { HUD_COLORS as HC } from './hud.js';
import { MAPS } from '/shared/maps.js';
import { AIRCRAFT, flightSpec, weaponList, countWeapon, fullMask, gunOf, hardpointPos } from '/shared/aircraft.js';
import { WEAPONS, BULLET_LIFE } from '/shared/weapons.js';
import { stepFlight, copyFlight, DT } from '/shared/flight.js';
import { lockRange, timeToImpact, FLARE_WINDOW } from '/shared/missile.js';
import { chooseTarget, chooseWeapon, lockProblem, shotAdvice } from '/shared/targeting.js';
import { encodeInputs, quantize, BTN } from '/shared/protocol.js';
import { RULES, LESSONS } from '/shared/rules.js';
import { clamp, lerp, smoothstep, sub, mad, dot, len, norm, dist, cross, mul, add, qFwd, qUp, qRight, qRot, qSlerp, interceptTime, DEG } from '/shared/math.js';

const tq = new THREE.Quaternion(), tm = new THREE.Matrix4(), tv = new THREE.Vector3();
const CAUSE = { gun: 'TOP', crash: 'YERE ÇAKILDI', ram: 'ÇARPIŞMA' };

export class Game {
  constructor(R, net, audio, input, hud) {
    Object.assign(this, { R, net, audio, input, hud }); this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(60, 1, 2, 190000);
    const noise = this.noise = makeNoiseTexture(); initAircraftAssets(noise, R.r);
    this.sky = new Sky(noise); this.terrain = new Terrain(R.r, noise); this.clouds = new Clouds(); this.scenery = new Scenery(this.terrain); this.fx = new Effects(this.clouds.tex);
    this.scene.add(this.sky.mesh, this.terrain.mesh, this.scenery.group, this.clouds.mesh, this.fx.group); this.scene.environmentIntensity = 1.45;
    this.sun = new THREE.DirectionalLight(0xffffff, 1.65); this.sun.castShadow = true; Object.assign(this.sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 130 }); this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.03; this.scene.add(this.sun, this.sun.target);
    this.pm = new THREE.PMREMGenerator(R.r); this.envScene = new THREE.Scene(); this.envScene.add(new Sky(noise, true).mesh);
    this.mode = 'menu'; this.planes = new Map(); this.missiles = new Map(); this.assist = true; this.tips = true; this.view = 0; this.shake = 0; this.orbit = { az: 0.75, el: 0.2, auto: true, d: 1 }; this.menuT = Math.random() * 100;
    this.ground = (x, z) => this.terrain.field ? this.terrain.field.ground(x, z) : 0; this.applyQuality(); this.reset();
  }
  applyQuality() { const q = this.R.q; this.terrain.lodScale = q.lod; this.terrain.uniforms.uDetail.value = q.detail; this.scenery.setQuality(q); if (q.shadow) { this.sun.shadow.mapSize.set(q.shadow, q.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; } this.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }

  // --- Dünya ------------------------------------------------------------------------
  loadWorld(map, time) {
    const key = map + '|' + time; if (this.worldKey === key) return this.worldP || Promise.resolve(); this.worldKey = key; this.worldReady = false;
    const run = async () => {
      const M = MAPS[map], meta = await (await fetch(`/data/maps/${map}.json`)).json(); if (this.worldKey !== key) return;
      const s = setTimeOfDay(time); this.sun.color.copy(s.color); this.sunDir = s.dir;
      const env = this.pm.fromScene(this.envScene, 0, 0.1, 1000); this.env?.dispose(); this.env = env; this.scene.environment = env.texture;
      await Promise.all([this.terrain.load(M, s.dir, meta.bases), loadPlanes()]); if (this.worldKey !== key) return;
      this.terrain.uniforms.tCloud.value = this.clouds.build(M, this.terrain.field, this.R.q.clouds); this.scenery.build(M, this.terrain.field, meta.bases, this.R.q); this.map = M; await this.warmUp(); this.worldReady = true;
    };
    // Aynı anda iki harita yüklenmesin
    return this.worldP = (this.worldP || Promise.resolve()).catch(() => {}).then(() => this.worldKey === key ? run() : undefined).catch(e => { this.worldKey = null; throw e; });
  }

  // Maçta ilk kez görünecek her şeyi yükleme sırasında bir kez çiz: shader derlemesi oyun içinde takılma yapmasın
  async warmUp() {
    if (this.warm === this.R.qid) return; this.warm = this.R.qid; const r = this.R.r, W = this.warmGroup ||= (() => { const g = new THREE.Group(), a = new PlaneModel('f16', AIRCRAFT.f16.default, 0), b = new PlaneModel('typhoon', AIRCRAFT.typhoon.default, 1); a.update(1, 0, 0, .5, 1); b.setDistance(500); b.group.position.x = 25; g.add(a.group, b.group, makeMissileMesh('aim9x')); return g; })();
    const c = this.cam, F = this.fx, vis = [F.pm.visible, F.rm.visible]; c.position.set(0, 4000, 0); c.rotation.set(-.2, 0, 0); c.updateMatrixWorld(); W.position.set(0, 3990, -60); W.visible = true; this.scene.add(W); F.pm.visible = F.rm.visible = true; F.pg.instanceCount = 1; F.tg.instanceCount = 1; this.placeSun(W.position); this.terrain.update(c); this.clouds.update(c); this.scenery.update(c);
    try { r.setRenderTarget(this.R.rt); await r.compileAsync(this.scene, c); r.setRenderTarget(this.R.rt); r.render(this.scene, c); this.R.render(this.scene, c, {}); } finally { this.scene.remove(W); [F.pm.visible, F.rm.visible] = vis; F.pg.instanceCount = F.tg.instanceCount = 0; r.setRenderTarget(null); }
  }

  // --- Menü: seçili uçak gerçek arazinin üstünde uçar ------------------------------------
  setMenuPlane(id, loadout) { this.menuSel = { id, loadout: loadout.slice() }; this.menuDirty = true; }
  frameMenu(dt) {
    if (this.menuDirty || !this.menuModel) { if (!this.menuSel) return; if (this.menuModel) { this.scene.remove(this.menuModel.group); this.menuModel.dispose(); } this.menuModel = new PlaneModel(this.menuSel.id, this.menuSel.loadout); this.scene.add(this.menuModel.group); this.menuDirty = false; }
    this.menuT += dt; const M = this.map, a = this.menuT * 0.022, r = 7500, alt = (M?.spawnAlt || 2500) - 500, x = Math.cos(a) * r, z = Math.sin(a) * r, y = Math.max(alt, this.ground(x, z) + 500, this.ground(Math.cos(a + .1) * r, Math.sin(a + .1) * r) + 450); this.menuY = this.menuY ? lerp(this.menuY, y, Math.min(1, dt * .4)) : y;
    const g = this.menuModel.group, L = AIRCRAFT[this.menuSel.id].len; g.position.set(x, this.menuY + Math.sin(this.menuT * .7) * .4, z); g.rotation.set(.03, -a - Math.PI, -.16 + Math.sin(this.menuT * .5) * .03, 'YXZ'); g.visible = true;
    this.menuModel.update(.62, 0, Math.sin(this.menuT * .5) * .1, 0, dt);
    const o = this.orbit; if (o.auto) o.az += dt * .06; const az = o.az - a, d = L * 1.95 * o.d, c = this.cam; c.position.set(g.position.x + Math.sin(az) * Math.cos(o.el) * d, g.position.y + Math.sin(o.el) * d, g.position.z - Math.cos(az) * Math.cos(o.el) * d); c.up.set(0, 1, 0); c.lookAt(g.position.x, g.position.y - .4, g.position.z);
    this.camFov(38); this.placeSun(g.position);
  }
  clearMenu() { if (this.menuModel) { this.scene.remove(this.menuModel.group); this.menuModel.dispose(); this.menuModel = null; } }

  // --- Maç durumu --------------------------------------------------------------------------
  reset() {
    for (const p of this.planes.values()) this.removePlane(p); this.planes.clear(); for (const m of this.missiles.values()) this.scene.remove(m.mesh); this.missiles.clear(); this.fx.clear();
    Object.assign(this, { me: -1, self: null, pred: null, prev: null, epoch: -1, pending: [], seq: 0, acc: 0, rate: 1, snaps: [], latest: null, off: null, jit: 0, renderTick: 0, serverTick: 0, evq: [], target: 255, weapon: null, wlist: [], wsel: 0, fire: 0, flare: 0, err: { x: 0, y: 0, z: 0 }, threats: [], lead: null, room: null, killedBy: '', wrecks: [], camPos: null, camUp: { x: 0, y: 1, z: 0 }, camDir: null, nose: { x: 0, y: 0, z: -1 }, deadT: 0, spect: -1, needSupply: false, pullUp: false, gray: 0, red: 0, lastFire: 0, manualT: 0, manualW: 0, wantFire: 0, wantFlare: 0, lockedBy: null, inbound: null, guiding: false, gunReady: false, hasMissile: true, aimAngles: null, problem: '', clearLine: true, better: 0 });
  }
  enter(room) { this.reset(); this.mode = 'play'; this.clearMenu(); this.setRoom(room); }
  leave() { this.reset(); this.mode = 'menu'; this.hud.clear(); this.menuDirty = true; }
  setRoom(r) {
    const old = this.room; this.room = r; this.me = r.you;
    for (const [id, p] of this.planes) if (!r.players.some(q => q.id === id)) { this.removePlane(p); this.planes.delete(id); }
    for (const q of r.players) if (q.fp) this.ensurePlane(q.id, q.fp, q.fl, r.settings.mode === 'team' ? q.team : -1);
    if (old && old.state !== r.state && r.state === 'playing' && !r.lesson) this.hud.say('SAVAŞ!', HC.amber, 1300, 44);
    if (r.lesson && old?.lesson && r.state === 'playing') { const d = r.lesson.s - old.lesson.s; if (d > 0) { this.audio.supply(); if (LESSONS[r.lesson.s].id === 'bitti') this.onLessonDone?.(); } else if (r.lesson.n > old.lesson.n) { this.audio.kill(); if (r.lesson.n >= LESSONS[r.lesson.s].goal) this.hud.say('TAMAM', HC.base, 1200, 40); } }
    if (old && old.state === 'playing' && (r.state === 'countdown' || r.state === 'ended')) { for (const m of this.missiles.values()) this.scene.remove(m.mesh); this.missiles.clear(); }
  }
  name(id) { return this.room?.players.find(p => p.id === id)?.name ?? '?'; }
  team(id) { return this.room?.players.find(p => p.id === id)?.team; }
  isEnemy(p) { return p.id !== this.me && (this.room.settings.mode !== 'team' || this.team(p.id) !== this.team(this.me)); }
  colorOf(id) { return id === this.me ? '#ffffff' : this.isEnemy({ id }) ? HC.foe : HC.friend; }
  ensurePlane(id, fp, fl, team) {
    const key = fp + fl.join() + team; let p = this.planes.get(id); if (p && p.key === key) return p;
    if (p) this.removePlane(p); const n = p || { id, alive: false, p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, th: .5, g: 1, hp: 0, mask: fullMask(fl), epoch: -1, gunAcc: 0 };
    n.key = key; n.fp = fp; n.fl = fl; n.model = new PlaneModel(fp, fl, team); n.model.group.visible = false; this.scene.add(n.model.group); this.planes.set(id, n);
    if (id === this.me) { this.self = n; this.wlist = weaponList(fl); this.wsel = 0; this.weapon = this.wlist[0] ?? null; } return n;
  }
  removePlane(p) { if (p.model) { this.scene.remove(p.model.group); p.model.dispose(); p.model = null; } this.fx.dropRibbon(p.id * 2); this.fx.dropRibbon(p.id * 2 + 1); }
  spec(mask) { return flightSpec(this.self.fp, this.self.fl, mask); }
  distTo(p) { return this.self ? dist(p.p, this.self.p) : 1e9; }
  maxRange(p) { const u = norm(sub(p.p, this.self.p)); return lockRange(this.weapon, AIRCRAFT[p.fp].stealth, p.v, u); }

  // --- Ağ -----------------------------------------------------------------------------------
  onSnap(s) {
    if (this.mode !== 'play' || !this.room || (this.latest && s.tick <= this.latest.tick)) return; this.latest = s; this.snaps.push(s); if (this.snaps.length > 45) this.snaps.shift();
    const o = s.tick - performance.now() * .06; if (this.off === null) { this.off = o; this.renderTick = s.tick - 7; } if (o > this.off) this.off = o; else { this.jit += (Math.min(20, this.off - o) - this.jit) * .06; this.off += (o - this.off) * .02; }
    this.tickBase = s.tick - s.ack;
    if (this.seq <= s.ack || this.seq > s.ack + 110) { this.seq = s.ack + Math.ceil(this.net.rtt * .06) + 5; this.pending = []; this.rate = 1; }
    else this.rate = 1 + clamp((3.5 + Math.min(4, this.jit * .7) - s.queue) * .009, -.06, .06);
    const me = this.self; if (!me) return;
    if (!s.self) { this.pred = null; return; }
    if (s.epoch !== this.epoch) { this.epoch = s.epoch; this.pending = []; this.err = { x: 0, y: 0, z: 0 }; this.pred = this.prev = null; this.camDir = null; this.killedBy = ''; this.fire = s.ackFire; this.flare = s.ackFlare; this.seq = Math.max(this.seq, s.ack + 1); }
    this.pending = this.pending.filter(i => i.seq > s.ack);
    const old = this.pred, st = copyFlight(s.self), sp = this.spec(s.mask); let pv = st;
    this.pending.forEach((i, k) => { if (k === this.pending.length - 1) pv = copyFlight(st); if (!this.frozen(i.seq)) stepFlight(st, i.f, sp, DT, this.ground); });
    if (old) { const e = sub(old.p, st.p); if (len(e) < 60) { this.err.x += e.x; this.err.y += e.y; this.err.z += e.z; } }
    this.pred = st; this.prev = pv;
  }
  frozen(seq) { return this.room.state === 'countdown' && this.tickBase + seq < this.room.until; }
  onEvents(k, l) { for (const e of l) this.evq.push({ k, ...e }); }

  handle(e) {
    const P = this.planes, me = this.me, near = p => this.self ? dist(p, this.cam.position) : 1e9, H = this.hud;
    if (e.e === 'spawn') { const p = this.ensurePlane(e.id, e.plane, e.loadout, this.room.settings.mode === 'team' ? this.team(e.id) : -1); p.model.setMask(fullMask(e.loadout)); }
    else if (e.e === 'flare') { this.fx.flareSalvo(e.id === me && this.self ? this.self.p : e.p, e.v); const d = near(e.p); if (d < 900) this.audio.flare(); }
    else if (e.e === 'launch') { const p = P.get(e.id); if (p) { this.audio.launch(e.id === me ? 0 : this.distTo(p)); if (e.id === me) this.shake = Math.max(this.shake, .35); } }
    else if (e.e === 'boom') { this.fx.explosion(e.p, e.s); this.boomSound(e.p, e.s); }
    else if (e.e === 'hit') {
      const p = P.get(e.id); if (p && e.g) this.fx.hitSparks(p.p, p.v);
      if (e.by === me && e.id !== me) { H.hitT = performance.now(); H.hitBig = !e.g; if (e.g) this.audio.hit(); else H.say('İSABET', HC.amber, 900, 26); }
      if (e.id === me) { this.red = Math.min(1, this.red + e.d / 45); this.shake = Math.max(this.shake, e.g ? .5 : 1.6); this.audio.hit(); }
    }
    else if (e.e === 'kill') {
      const p = P.get(e.v), pos = e.v === me && this.self ? this.self.p : e.p; this.fx.explosion(pos, 1.5, e.vel); this.boomSound(pos, 1.6); const sea = this.map?.sea && this.ground(e.p.x, e.p.z) <= 0;
      if (e.w === 'crash') this.fx.splash({ ...e.p, y: Math.max(e.p.y, this.ground(e.p.x, e.p.z)) }, sea); else this.wrecks.push({ p: { ...pos }, v: { ...e.vel }, t: 0, acc: 0, sea });
      if (p) { p.alive = false; if (p.model) p.model.group.visible = false; }
      const w = CAUSE[e.w] || WEAPONS[e.w]?.short || ''; H.addFeed({ parts: e.k >= 0 ? [[this.name(e.k) + ' ', this.colorOf(e.k)], ['▸ ' + w + ' ▸ ', HC.dim], [this.name(e.v), this.colorOf(e.v)]] : [[this.name(e.v) + ' ', this.colorOf(e.v)], [w.toLocaleLowerCase('tr'), HC.dim]] });
      if (e.k === me) { H.say(`${this.name(e.v).toLocaleUpperCase('tr')} DÜŞTÜ`, HC.amber, 2600, 36); this.audio.kill(); } else if (e.h?.includes(me)) H.say('YARDIM: ' + this.name(e.v), HC.base, 1800, 24);
      if (e.v === me) { this.killedBy = e.k >= 0 ? `${this.name(e.k)} seni düşürdü (${w})` : 'Uçağını kaybettin'; this.spect = e.k; this.deadT = 0; this.gray = 0; }
      if (e.v === this.target) this.target = 255;
    }
    else if (e.e === 'supply') { if (e.id === me) { H.say('İKMAL TAMAM', HC.base, 1800, 28); this.audio.supply(); } }
  }
  boomSound(p, s) { const c = this.cam.position, d = dist(p, c); tv.set(p.x - c.x, p.y - c.y, p.z - c.z).applyQuaternion(tq.copy(this.cam.quaternion).invert()); this.audio.explosion(d, s, clamp(tv.x / (d || 1), -.8, .8)); if (d < 160) this.shake = Math.max(this.shake, 1.4 * (1 - d / 160)); }

  // --- Kare --------------------------------------------------------------------------------
  frame(dt, now) {
    atmoUniforms.uTime.value += dt; const w = innerWidth / innerHeight; if (this.cam.aspect !== w) this.cam.aspect = w;
    if (this.mode === 'menu') this.frameMenu(dt); else this.framePlay(dt, now);
    this.cam.updateMatrixWorld(); atmoUniforms.uCam.value.copy(this.cam.position);
    this.terrain.update(this.cam); this.clouds.update(this.cam); this.scenery.update(this.cam); this.fx.update(dt, this.ground);
    this.R.render(this.scene, this.cam, { vig: this.vig || 0, red: this.red || 0, gray: this.gray || 0 });
    if (this.mode === 'play') this.hud.draw(this);
  }
  framePlay(dt, now) {
    const s = this.latest; if (!s) { this.R.r.domElement.style.opacity = 1; return; }
    this.serverTick = now * .06 + this.off;
    // Uzak uçakların gösterim zamanı: ağ dalgalanmasına göre geriden gelir
    const want = this.serverTick - clamp(4.5 + this.jit * 2.2, 5, 18), dr = want - this.renderTick; this.renderTick += Math.abs(dr) > 30 ? dr : dt * 60 + dr * Math.min(1, dt * 2.5);
    this.interpolate(); this.actions(); const inp = this.input.read(); this.stepSelf(dt, inp);
    while (this.evq.length && this.evq[0].k <= this.renderTick) this.handle(this.evq.shift()); if (this.evq.length > 400) this.evq.splice(0, 200);
    this.updatePlanes(dt); this.updateMissiles(dt); this.updateWrecks(dt); this.pickTarget(); this.info(); this.camera(dt, inp);
    const me = this.self, live = me && me.alive && this.pred, ir = WEAPONS[this.weapon]?.type === 'IR'; let near = 1e9; for (const p of this.planes.values()) if (p !== me && p.alive) near = Math.min(near, this.distTo(p));
    this.audio.frame({ on: this.room.state !== 'lobby' && !!live, th: me?.th || 0, speed: live ? len(this.pred.v) : 0, gun: live && this.gunOn, lock: live && s.lockTarget === this.target ? s.lock : 0, ir, threat: this.threats[0]?.d || 0, hot: (this.threats[0]?.tti ?? 99) <= FLARE_WINDOW, warn: this.lockedBy !== null, near, stall: live && this.pred.stall });
    this.red *= Math.exp(-dt * 2.2); const G = live ? clamp((this.pred.g - 7.2) / 2.2, 0, 1) : 0; this.gLoad = lerp(this.gLoad || 0, G, dt * .6); this.vig = this.gLoad * .75; this.gray = this.gLoad * .45;
  }
  interpolate() {
    const S = this.snaps, t = this.renderTick; while (S.length > 2 && S[1].tick <= t) S.shift();
    const a = S[0], b = S[1] || a, k = b.tick > a.tick ? clamp((t - a.tick) / (b.tick - a.tick), 0, 8) : 0, h = (b.tick - a.tick) * DT, map = l => new Map(l.map(o => [o.id, o])), A = map(a.planes);
    const pos = (x, y) => { // hız bilgili Hermite; veri gecikirse kısa süre ileri kestirim
      if (k > 1) { const e = Math.min((t - b.tick) * DT, .25); return mad(y.p, y.v, e); } const k2 = k * k, k3 = k2 * k, h0 = 2 * k3 - 3 * k2 + 1, h1 = k3 - 2 * k2 + k, h2 = 3 * k2 - 2 * k3, h3 = k3 - k2; const f = c => x.p[c] * h0 + x.v[c] * h * h1 + y.p[c] * h2 + y.v[c] * h * h3; return { x: f('x'), y: f('y'), z: f('z') };
    };
    for (const y of b.planes) {
      const p = this.planes.get(y.id); if (!p) continue; let x = A.get(y.id) || y; if (x.epoch !== y.epoch) x = y;
      if (y.id !== this.me) { p.p = pos(x, y); p.q = qSlerp(x.q, y.q, Math.min(1, k)); p.v = { x: lerp(x.v.x, y.v.x, Math.min(1, k)), y: lerp(x.v.y, y.v.y, Math.min(1, k)), z: lerp(x.v.z, y.v.z, Math.min(1, k)) }; p.th = y.th; p.g = y.g; p.firing = y.firing; p.alive = y.alive; } else p.alive = this.latest.self !== null;
      p.hp = y.hp; p.mask = y.mask; p.epoch = y.epoch; p.locking = y.locking;
    }
    const M = map(a.missiles), seen = new Set(), fresh = this.latest;
    for (const y of b.missiles) { seen.add(y.id); let m = this.missiles.get(y.id); const x = M.get(y.id) || y, np = pos(x, y);
      if (!m) { m = { id: y.id, w: y.w, owner: y.owner, mesh: makeMissileMesh(y.w), t: 0, o: null }; this.scene.add(m.mesh); this.missiles.set(y.id, m); if (y.owner === this.me && this.self) { const o = sub(this.self.p, np); if (len(o) < 220) m.o = add(o, qRot(this.self.q, { x: 0, y: -1.5, z: 0 })); } }
      if (m.o) { m.p = add(np, m.o); } else m.p = np; m.v = y.v; m.target = y.target; m.burning = y.burning; }
    if (k >= 1 || S.length < 2) for (const y of fresh.missiles) seen.add(y.id);
    for (const [id, m] of this.missiles) if (!seen.has(id)) { this.scene.remove(m.mesh); this.missiles.delete(id); }
  }
  actions() {
    for (const a of this.input.actions()) {
      if (a === 'menu') { this.onMenu?.(); continue; } if (a === 'skip') { if (this.room.lesson) this.net.send({ t: 'skip' }); continue; }
      if (a === 'camera') this.view = (this.view + 1) % 3; if (a === 'assist') { this.assist = !this.assist; this.hud.say(this.assist ? 'KOLAY UÇUŞ' : 'USTA UÇUŞ', HC.base, 1200, 26); this.onAssist?.(this.assist); }
      if (a === 'target') this.cycleTarget(); const s = this.latest; if (!this.pred || !s || this.room.state !== 'playing') continue;
      if (a === 'weapon' && this.wlist.length) { for (let i = 0; i < this.wlist.length; i++) { this.wsel = (this.wsel + 1) % this.wlist.length; if (countWeapon(this.self.fl, s.mask, this.wlist[this.wsel])) break; } this.weapon = this.wlist[this.wsel]; this.manualW = performance.now(); this.wantFire = 0; this.audio.click(); }
      // Kolay uçuşta erken basılan X unutulmaz: fişek en etkili anda atılır. İkinci basış hemen atar.
      if (a === 'flare') { const th = this.threats[0]; if (s.flares < 1) this.audio.deny(); else if (this.assist && th && th.tti > FLARE_WINDOW && !this.wantFlare) { this.wantFlare = performance.now(); this.audio.click(); } else this.dropFlare(); }
      if (a === 'missile') {
        const n = this.weapon && countWeapon(this.self.fl, s.mask, this.weapon), why = { hedef: 'HEDEF YOK', uzak: 'HEDEF UZAK, YAKLAŞ', aci: 'HEDEFİ ÖNÜNE AL', arazi: 'ARAYA DAĞ GİRİYOR' }[this.problem];
        if (!n) { this.hud.say('FÜZE KALMADI', HC.amber, 1200, 24); this.audio.deny(); } else if (this.locked()) this.launch();
        else { this.wantFire = performance.now(); if (why) { this.hud.say(why, HC.amber, 1400, 26); this.audio.deny(); } else this.audio.click(); }
      }
    }
    // Bekleyen komutlar: kilit tamamlanınca füze, doğru anda fişek
    const now = performance.now(), th = this.threats[0];
    if (this.wantFire) { if (this.locked()) this.launch(); else if (now - this.wantFire > 5000 || !this.pred) this.wantFire = 0; }
    if (this.wantFlare) { if (!th || !this.pred) this.wantFlare = 0; else if (th.tti <= FLARE_WINDOW * .8) this.dropFlare(); }
    // Seçili füze bittiyse sıradakine geç
    const s = this.latest; if (s?.self && this.weapon && !countWeapon(this.self.fl, s.mask, this.weapon)) { const i = this.wlist.findIndex(w => countWeapon(this.self.fl, s.mask, w)); if (i >= 0) { this.wsel = i; this.weapon = this.wlist[i]; } }
  }
  locked() { const s = this.latest; return s && s.lock >= .97 && s.lockTarget === this.target; }
  launch() { this.wantFire = 0; if (performance.now() - this.lastFire > 650) { this.fire = (this.fire + 1) & 255; this.lastFire = performance.now(); } }
  dropFlare() { this.wantFlare = 0; this.flare = (this.flare + 1) & 255; }
  stepSelf(dt, inp) {
    this.acc = Math.min(this.acc + dt * 60 * this.rate, 20); const out = []; this.gunOn = false;
    while (this.acc >= 1) {
      this.acc -= 1; this.seq++; let { pitch, roll } = inp; const T = this.planes.get(this.target);
      // Hedef namlunun önündeyken çubuk hassaslaşır
      if (T?.alive && this.pred && this.lead) { const a = dot(norm(sub(this.lead, this.self.p)), this.nose), d = this.distTo(T); if (d < 1500 && a > Math.cos(9 * DEG)) { const k = lerp(.42, 1, smoothstep(2 * DEG, 9 * DEG, Math.acos(Math.min(1, a)))); pitch *= k; roll *= k; } }
      const gun = inp.gun && this.pred && this.latest.ammo > 0 && this.room.state === 'playing', i = { seq: this.seq, pitch: quantize(pitch), roll: quantize(roll), yaw: quantize(inp.yaw), thr: quantize(inp.thr), btn: (gun ? BTN.GUN : 0) | (this.assist ? BTN.ASSIST : 0), wpn: this.wsel, tgt: this.target, fire: this.fire, flare: this.flare, view: this.renderTick };
      i.f = { pitch: i.pitch, roll: i.roll, yaw: i.yaw, thr: i.thr, assist: this.assist, gcas: false }; out.push(i);
      if (this.pred) { this.pending.push(i); if (this.pending.length > 130) this.pending.shift(); this.prev = copyFlight(this.pred); if (!this.frozen(this.seq)) stepFlight(this.pred, i.f, this.spec(this.latest.mask), DT, this.ground); if (gun) { this.gunOn = true; this.tracer(this.self, T); } }
    }
    if (out.length) this.net.send(encodeInputs(out));
    const me = this.self; if (me && this.pred) {
      const k = Math.exp(-dt * 9), e = this.err; e.x *= k; e.y *= k; e.z *= k; const a = this.acc, A = this.prev, B = this.pred;
      me.p = { x: lerp(A.p.x, B.p.x, a) + e.x, y: lerp(A.p.y, B.p.y, a) + e.y, z: lerp(A.p.z, B.p.z, a) + e.z }; me.q = qSlerp(A.q, B.q, a); me.v = B.v; me.th = B.th; me.g = B.g; me.firing = this.gunOn; me.alive = true; me.mask = this.latest.mask; this.nose = qFwd(me.q);
    }
  }
  tracer(p, T) {
    const g = gunOf(p.fp); p.gunAcc += g.perTick * .6; if (p.gunAcc < 1) return; p.gunAcc -= 1; const gp = AIRCRAFT[p.fp].gunPos, o = add(p.p, qRot(p.q, { x: gp[0], y: gp[1], z: gp[2] })); let d = qFwd(p.q);
    if (p === this.self && T?.alive) { const r = sub(T.p, o), v = sub(T.v, p.v), t = interceptTime(r, v, g.speed); if (t > 0 && t < BULLET_LIFE) { const a = norm(mad(r, v, t)); if (dot(a, d) > Math.cos(RULES.gunAssist * DEG)) d = a; } }
    const e = g.spread, R = () => (Math.random() - .5) * 2 * e; this.fx.bullet(o, mad(p.v, { x: d.x + R(), y: d.y + R(), z: d.z + R() }, g.speed)); this.fx.emit(o.x + d.x, o.y + d.y, o.z + d.z, p.v.x, p.v.y, p.v.z, .04, 1.1, 1.8, 5, 3, 1.2, .9, 2);
  }
  updatePlanes(dt) {
    const camp = this.cam.position, fr = this.terrain.fr, sph = this.sph ||= new THREE.Sphere(new THREE.Vector3(), 45);
    for (const p of this.planes.values()) {
      const M = p.model; if (!M) continue; const vis = p.alive && !(p === this.self && this.view === 2 && !this.looking); sph.center.set(p.p.x, p.p.y, p.p.z); M.group.visible = vis && (p === this.self || fr.intersectsSphere(sph)); if (!p.alive) continue;
      M.group.position.set(p.p.x, p.p.y, p.p.z); M.group.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w); const d = dist(p.p, camp), hp = p.hp / AIRCRAFT[p.fp].hp;
      M.setMask(p.mask); M.setDistance(d); M.setShadow(p === this.self || d < 45); const S = p === this.self ? this.pred : null; p.gs = lerp(p.gs || 0, S ? S.sp : clamp((p.g - 1) / 7, -.5, 1), Math.min(1, dt * 6)); M.update(p.th, p.gs, S ? S.sr : 0, hp < .45 ? 1 - hp : 0, dt);
      if (hp < .5 && d < 9000) this.fx.damageSmoke(p, p.p, p.v, dt, 1 - hp * 2); if (p !== this.self && p.firing && d < 4000) for (let i = 0; i < Math.min(4, Math.round(dt * 60)); i++) this.tracer(p);
      // Yüksek G'de kanat ucu buharı
      const on = d < 5000 ? smoothstep(4.6, 7.5, Math.abs(p.g)) : 0, sp = AIRCRAFT[p.fp].span / 2; for (const s of [0, 1]) { const w = add(p.p, qRot(p.q, { x: (s ? -1 : 1) * sp, y: 0, z: 2.6 })); this.fx.ribbon(p.id * 2 + s, w, on); }
    }
    if (this.self?.alive) this.placeSun(this.self.p);
  }
  placeSun(p) { if (!this.sunDir) return; this.sun.position.set(p.x + this.sunDir.x * 60, p.y + this.sunDir.y * 60, p.z + this.sunDir.z * 60); this.sun.target.position.set(p.x, p.y, p.z); this.sun.target.updateMatrixWorld(); }
  updateMissiles(dt) {
    this.threats = [];
    for (const m of this.missiles.values()) {
      m.t += dt; if (m.o) { const k = Math.exp(-dt * 2.2); m.o = mul(m.o, k); if (len(m.o) < .3) m.o = null; }
      const d = norm(m.v); m.mesh.position.set(m.p.x, m.p.y, m.p.z); tm.lookAt(tv.set(0, 0, 0), new THREE.Vector3(d.x, d.y, d.z), Math.abs(d.y) > .98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)); m.mesh.quaternion.setFromRotationMatrix(tm); m.mesh.visible = dist(m.p, this.cam.position) < 3000;
      if (m.t > .12) this.fx.missileTrail(m, m.p, m.v, dt, m.burning, dist(m.p, this.cam.position) > 5000 ? .5 : 1); const mine = m.target === this.me && this.self?.alive;
      if (mine) { m.mine = true; this.threats.push({ d: this.distTo(m), p: m.p, tti: timeToImpact(m.p, m.v, this.self.p, this.self.v) }); } else if (m.mine && this.self?.alive) { m.mine = false; this.hud.say('FÜZE ŞAŞTI', HC.base, 1300, 30); this.audio.note(880, .16, .1); }
    }
    this.threats.sort((a, b) => a.tti - b.tti);
  }
  updateWrecks(dt) {
    this.wrecks = this.wrecks.filter(w => { w.t += dt; w.v.y -= 9.8 * dt; const k = Math.exp(-dt * .25); w.v.x *= k; w.v.z *= k; w.p = mad(w.p, w.v, dt); const g = this.ground(w.p.x, w.p.z); if (w.p.y < g) { this.fx.explosion({ ...w.p, y: g + 2 }, 1.1); this.fx.splash({ ...w.p, y: g }, w.sea); this.boomSound(w.p, 1); return false; } w.acc += dt * 40; while (w.acc > 1) { w.acc--; const q = Math.random() * dt, x = w.p.x - w.v.x * q, y = w.p.y - w.v.y * q, z = w.p.z - w.v.z * q; this.fx.emit(x, y, z, w.v.x * .3, w.v.y * .3, w.v.z * .3, .35, 3.5, 6, 3.2, 1.4, .4, .9, 1); this.fx.emit(x, y, z, 0, 2, 0, 3.4, 3, 13, .09, .085, .08, .6); } return w.t < 14; });
  }

  // --- Hedefleme ------------------------------------------------------------------------------
  foes() { return [...this.planes.values()].filter(p => p.alive && this.isEnemy(p)); }
  score(p) { const d = sub(p.p, this.self.p), R = len(d), a = Math.acos(clamp(dot(d, this.nose) / R, -1, 1)); return a * 6000 + R; }
  // Baktığın düşman hedef olur. T ile elle seçilen hedef 10 saniye boyunca korunur.
  pickTarget() {
    if (!this.self?.alive) return; const T = this.planes.get(this.target), F = this.foes(), now = performance.now(); if (!F.length) { this.target = 255; return; }
    if (T?.alive && now - this.manualT < 10000) return; const id = chooseTarget(this.self.p, this.nose, F, T?.alive ? this.target : 255, this.latest?.lockTarget === this.target ? this.latest.lock : 0);
    if (id === this.target) { this.better = 0; return; } if (!this.better) this.better = now; if (!T?.alive || now - this.better > 350) { this.target = id; this.better = 0; }
  }
  cycleTarget() { if (!this.self) return; const F = this.foes().sort((a, b) => this.score(a) - this.score(b)); if (!F.length) return; const i = F.findIndex(p => p.id === this.target); this.target = i === 0 && performance.now() - (this.cycT || 0) > 1500 ? (F[1] || F[0]).id : F[(i + 1) % F.length].id; this.cycT = this.manualT = performance.now(); this.audio.click(); }
  info() {
    const me = this.self, T = this.planes.get(this.target), s = this.latest, now = performance.now(); this.lead = null; this.gunReady = false; this.aimAngles = null; this.lockedBy = null; if (!me?.alive || !this.pred) return;
    this.hasMissile = this.wlist.some(w => countWeapon(me.fl, s.mask, w));
    // Mesafeye uygun füzeyi kendiliğinden seç (R ile elle seçim 12 saniye geçerli)
    if (now - this.manualW > 12000 && !this.locked()) { const w = chooseWeapon(this.wlist, me.fl, s.mask, me.p, T?.alive ? T : null, this.weapon); if (w && w !== this.weapon) { this.weapon = w; this.wsel = this.wlist.indexOf(w); } }
    if (T?.alive) {
      const g = gunOf(me.fp), r = sub(T.p, me.p), v = sub(T.v, me.v), t = interceptTime(r, v, g.speed), R = len(r); if (t > 0 && t < BULLET_LIFE && R < 1500) this.lead = mad(T.p, v, t);
      if (this.lead) this.gunReady = dot(norm(sub(this.lead, me.p)), this.nose) > Math.cos(RULES.gunAssist * DEG) && R < 1100;
      const n = this.nose; this.aimAngles = { h: Math.atan2(n.x * r.z - n.z * r.x, n.x * r.x + n.z * r.z), v: Math.asin(clamp(r.y / R, -1, 1)) - Math.asin(clamp(n.y, -1, 1)) };
      if (now - (this.clearT || 0) > 200) { this.clearT = now; this.clearLine = this.terrain.field.clear(me.p, T.p); }
    }
    this.problem = lockProblem(this.hasMissile ? this.weapon : null, me.p, this.nose, T?.alive ? T : null, this.clearLine);
    this.advice = this.hasMissile && T?.alive && WEAPONS[this.weapon] ? shotAdvice(this.weapon, me.p, this.nose, T) : '';
    for (const p of this.planes.values()) if (p !== me && p.alive && p.locking) this.lockedBy = p.id;
    this.inbound = [...this.missiles.values()].find(m => m.owner === this.me && m.target !== 255 && m.target === this.target) || null;
    this.guiding = [...this.missiles.values()].some(m => m.owner === this.me && m.target !== 255 && WEAPONS[m.w].type === 'SARH');
    const A = AIRCRAFT[me.fp]; this.needSupply = me.hp < A.hp * .6 || s.flares < 2 || this.wlist.every(w => !countWeapon(me.fl, s.mask, w)); const p = me.p, q = mad(p, me.v, 3); this.pullUp = !this.assist && (q.y < this.ground(q.x, q.z) + 60);
  }

  // --- Kamera ------------------------------------------------------------------------------------
  camFov(f) { this.fov = lerp(this.fov || f, f, .08); if (Math.abs(this.cam.fov - this.fov) > .01) { this.cam.fov = this.fov; } this.cam.updateProjectionMatrix(); }
  camera(dt, inp) {
    const me = this.self, c = this.cam; this.shake *= Math.exp(-dt * 4); if (this.red > .02 && this.shake < .02) this.shake = 0;
    if (!me || !me.alive || !this.pred) {
      this.deadT += dt; const k = this.planes.get(this.spect), t = this.deadT > 2.4 ? (k?.alive ? k : this.foes()[0] || [...this.planes.values()].find(p => p.alive)) : null;
      if (t) { const f = norm(t.v), L = AIRCRAFT[t.fp].len, want = add(mad(t.p, f, -L * 2.2), { x: 0, y: L * .45, z: 0 }), e = 1 - Math.exp(-dt * 5); if (dist(want, c.position) > 2500) c.position.set(want.x, want.y, want.z); else c.position.set(lerp(c.position.x, want.x, e), lerp(c.position.y, want.y, e), lerp(c.position.z, want.z, e)); c.up.set(0, 1, 0); c.lookAt(t.p.x, t.p.y, t.p.z); }
      else if (this.wrecks.length) { const w = this.wrecks.at(-1); c.up.set(0, 1, 0); if (this.killedBy) c.lookAt(w.p.x, w.p.y, w.p.z); }
      c.position.y = Math.max(c.position.y, this.ground(c.position.x, c.position.z) + 12); this.camFov(60); return;
    }
    this.deadT = 0; const A = AIRCRAFT[me.fp], f = this.nose, u = qUp(me.q), V = len(me.v), jx = () => (Math.random() - .5) * this.shake, T = this.planes.get(this.target);
    this.looking = inp.look && !!T?.alive;
    if (this.view === 2 && !this.looking) { const p = add(me.p, qRot(me.q, { x: 0, y: 1.1, z: -A.len * .30 })); c.position.set(p.x, p.y, p.z); c.quaternion.set(me.q.x, me.q.y, me.q.z, me.q.w); c.rotateX(jx() * .01); c.rotateY(jx() * .01); this.camFov(68); this.camDir = f; this.camUp = u; return; }
    // Takip kamerası: burnu hafif gecikmeyle izler; Kolay modda ufku büyük ölçüde sabit tutar
    const roll = this.assist ? Math.max(.28, smoothstep(.72, .93, Math.abs(f.y)), smoothstep(.5, .85, -u.y)) : 1; let up = norm({ x: u.x * roll, y: u.y * roll + (1 - roll), z: u.z * roll });
    let dir = f, side = 0; if (this.looking) { dir = norm(sub(T.p, me.p)); up = { x: 0, y: 1, z: 0 }; }
    if (!this.camDir) { this.camDir = dir; this.camUp = up; } const kd = 1 - Math.exp(-dt * (this.looking ? 9 : 6.5)), ku = 1 - Math.exp(-dt * 5); let cd = add(this.camDir, mul(sub(dir, this.camDir), kd)); if (len(cd) < .15) cd = add(cd, mul(qRight(me.q), .2)); this.camDir = cd = norm(cd); this.camUp = norm(add(this.camUp, mul(sub(up, this.camUp), ku)));
    let r = cross(cd, this.camUp); if (len(r) < .05) r = qRight(me.q); r = norm(r); const cu = cross(r, cd), D = A.len * (this.view ? 1.02 : 1.42) + clamp((V - 180) * .012, 0, 4), h = A.len * (this.view ? .20 : .27);
    const p = add(add(add(me.p, mul(cd, -D)), mul(cu, h)), mul(r, side)); p.y = Math.max(p.y, this.ground(p.x, p.z) + 4); c.position.set(p.x + jx() * .5, p.y + jx() * .5, p.z + jx() * .5);
    const look = add(me.p, add(mul(cd, 260), mul(cu, h * .55))); tm.lookAt(c.position, tv.set(look.x, look.y, look.z), new THREE.Vector3(cu.x, cu.y, cu.z)); c.quaternion.setFromRotationMatrix(tm); const ab = Math.max(0, (me.th - .82) / .18); if (ab > 0) { c.rotateZ((Math.random() - .5) * .0016 * ab); } this.camFov(60 + clamp((V - 200) * .035, 0, 8) + ab * 4);
  }
}
export { hardpointPos };
