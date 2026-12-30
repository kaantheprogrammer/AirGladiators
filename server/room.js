// Bir maç odası: lobi durumu + 60 Hz yetkili simülasyon.
import { clamp, dist, dot, sub, norm, mad, len, qFwd, qRot, qLook, DEG, interceptTime, add, mul } from '../shared/math.js';
import { AIRCRAFT, AIRCRAFT_IDS, sanitizeLoadout, fullMask, weaponList, countWeapon, nextHardpoint, hardpointPos, flightSpec, gunOf } from '../shared/aircraft.js';
import { WEAPONS, BULLET_LIFE, FLARE_COOLDOWN } from '../shared/weapons.js';
import { newFlight, stepFlight, DT, TICK, AB } from '../shared/flight.js';
import { newMissile, stepMissile, seekerSees, decoyChance, lockRange } from '../shared/missile.js';
import { MAPS, TIMES, PLAY_RADIUS } from '../shared/maps.js';
import { BTN, encodeSnapshot } from '../shared/protocol.js';
import { RULES, MODES, BOT_FIRE, sanitizeSettings } from '../shared/rules.js';
import { Training } from './training.js';
import { botThink, botReset } from './bots.js';
import { loadField } from './fields.js';

const HIST = 128, HIT_R = 7.5, SNAP_EVERY = 2;
const NEUTRAL = { pitch: 0, roll: 0, yaw: 0, thr: 0, btn: BTN.ASSIST, wpn: 0, tgt: 255, fire: 0, flare: 0, view: 0 };
const BOT_NAMES = ['Şahin', 'Kartal', 'Atmaca', 'Kuzgun', 'Poyraz', 'Yıldırım', 'Bora', 'Kobra', 'Tayfun', 'Barut', 'Çakır', 'Alaz'];
const rnd = (a, b) => a + Math.random() * (b - a);

export class Room {
  constructor(code, settings, onEmpty) {
    this.code = code; this.onEmpty = onEmpty;
    this.settings = sanitizeSettings(settings);
    this.players = new Map(); this.host = null;
    this.state = 'lobby'; this.tick = 0; this.endTick = 0; this.stateUntil = 0;
    this.missiles = []; this.bullets = []; this.flares = []; this.events = []; this.nextMissile = 1;
    this.teamScore = [0, 0]; this.round = 0; this.result = null;
    this.useMap();
  }
  get humans() { return [...this.players.values()].filter(p => !p.bot); }
  get isTeam() { return this.settings.mode === 'team'; }
  get isDuel() { return this.settings.mode === 'duel'; }
  get isTraining() { return this.settings.mode === 'egitim'; }
  useMap() { this.map = MAPS[this.settings.map]; const f = loadField(this.settings.map); this.field = f.field; this.bases = f.bases; }

  // --- Katılım ---------------------------------------------------------------
  freeId() { for (let i = 0; i < RULES.maxPlayers; i++) if (!this.players.has(i)) return i; return -1; }
  makePlayer(id, name, bot) {
    const plane = bot ? AIRCRAFT_IDS[(Math.random() * AIRCRAFT_IDS.length) | 0] : 'f16';
    return {
      id, name, bot, send: null, team: 0, plane, loadout: AIRCRAFT[plane].default.slice(), alive: false, hp: 0, flight: newFlight({ x: 0, y: 3000, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, 0),
      mask: 0, ammo: 0, flares: 0, queue: new InputBuffer(), ack: 0, input: { ...NEUTRAL }, starve: 0, lock: 0, lockTarget: 255, ackFire: 0, ackFlare: 0, epoch: 0, respawnAt: 0,
      kills: 0, deaths: 0, assists: 0, rounds: 0, resupply: 0, firing: false, gunAcc: 0, nextFire: 0, nextFlare: 0, safeUntil: 0, dmgBy: new Map(), hist: new Array(HIST), ping: 0, active: false,
    };
  }
  canJoin() {
    if (this.isTraining && this.humans.length) return 'Bu oda tek kişilik eğitim uçuşu.';
    if (this.humans.length >= (this.isDuel ? 2 : RULES.maxPlayers)) return 'Oda dolu.';
    return null;
  }
  addHuman(name, send) {
    if (this.freeId() < 0 || (this.isDuel && this.players.size >= 2)) { const b = [...this.players.values()].find(p => p.bot); if (b) this.dropPlayer(b); }
    const p = this.makePlayer(this.freeId(), name, false);
    p.send = send; this.players.set(p.id, p);
    if (this.host === null) this.host = p.id;
    p.team = this.smallTeam(p);
    if (this.state !== 'lobby') { this.balanceBots(); p.active = !this.isDuel; if (p.active) p.respawnAt = this.tick + 5 * TICK; }
    this.sync();
    return p;
  }
  dropPlayer(p) {
    this.players.delete(p.id);
    this.missiles = this.missiles.filter(m => m.owner !== p.id);
    for (const m of this.missiles) if (m.target === p.id) m.lost = 1;
    this.bullets = this.bullets.filter(b => b.owner !== p.id);
    for (const q of this.players.values()) q.dmgBy.delete(p.id);
  }
  removeHuman(p) {
    if (!this.players.has(p.id)) return;
    this.dropPlayer(p);
    const h = this.humans;
    if (!h.length) { this.closed = true; this.onEmpty(this); return; }
    if (this.host === p.id) this.host = h[0].id;
    if (this.state !== 'lobby') { this.balanceBots(); if (this.isDuel && this.state === 'playing') this.newRound(); }
    this.sync();
  }
  smallTeam(me) { let a = 0, b = 0; for (const p of this.players.values()) if (p !== me) { if (p.team) b++; else a++; } return b < a ? 1 : 0; }
  balanceBots() {
    const want = this.isTraining ? 2 : this.isDuel ? (this.humans.length < 2 ? 2 : this.humans.length) : Math.max(this.humans.length, this.settings.fill);
    while (this.players.size > want) { const b = [...this.players.values()].filter(p => p.bot).sort((x, y) => (this.teamSize(y.team) - this.teamSize(x.team)))[0]; if (!b) break; this.dropPlayer(b); }
    while (this.players.size < want) {
      const id = this.freeId(); if (id < 0) break;
      const used = new Set([...this.players.values()].map(p => p.name)), name = BOT_NAMES.find(n => !used.has(n)) || 'Bot ' + id;
      const b = this.makePlayer(id, name, true); b.team = this.smallTeam(b); b.active = true; b.respawnAt = this.tick + 60; botReset(b);
      this.players.set(id, b);
    }
  }
  teamSize(t) { let n = 0; for (const p of this.players.values()) if (p.team === t) n++; return n; }

  // --- Lobi mesajları ----------------------------------------------------------
  onMessage(p, m) {
    if (m.t === 'loadout' && AIRCRAFT[m.plane] && Object.hasOwn(AIRCRAFT, m.plane)) { p.plane = m.plane; p.loadout = sanitizeLoadout(m.plane, m.loadout); this.sync(); }
    else if (m.t === 'team' && this.state === 'lobby' && this.isTeam) { p.team = m.team ? 1 : 0; this.sync(); }
    else if (m.t === 'settings' && p.id === this.host && this.state === 'lobby') {
      const s = sanitizeSettings({ ...this.settings, ...m.settings });
      if (s.mode === 'duel' && this.humans.length > 2) return p.send({ t: 'err', msg: 'Düello en fazla iki oyuncuyla oynanır.' });
      const c = s.map !== this.settings.map; this.settings = s; if (c) this.useMap(); this.sync();
    }
    else if (m.t === 'skip' && this.lesson && this.state === 'playing') this.lesson.skip();
    else if (m.t === 'start' && p.id === this.host && this.state === 'lobby') this.start();
    else if (m.t === 'tolobby' && p.id === this.host && this.state !== 'lobby') this.toLobby();
  }
  info() {
    return {
      t: 'room', code: this.code, state: this.state, settings: this.settings, host: this.host, tick: this.tick, endTick: this.endTick, until: this.stateUntil,
      teamScore: this.teamScore, round: this.round, result: this.result, bases: this.bases, lesson: this.lesson?.info(),
      players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, bot: p.bot, team: p.team, plane: p.plane, loadout: p.loadout, kills: p.kills, deaths: p.deaths, assists: p.assists, rounds: p.rounds, ping: p.ping, fp: p.lastPlane, fl: p.lastLoadout })),
    };
  }
  sync() { const i = this.info(); for (const p of this.humans) p.send({ ...i, you: p.id }); }

  // --- Maç akışı -----------------------------------------------------------------
  start() {
    this.missiles = []; this.bullets = []; this.flares = []; this.teamScore = [0, 0]; this.round = 0; this.result = null;
    for (const p of [...this.players.values()]) if (p.bot) this.dropPlayer(p);
    this.balanceBots(); this.lesson = this.isTraining ? new Training(this) : null; if (this.lesson) for (const p of this.players.values()) if (p.bot) { p.name = 'Hedef uçak'; p.plane = 'su35'; p.loadout = AIRCRAFT.su35.default.slice(); }
    if (this.isTeam && Math.abs(this.teamSize(0) - this.teamSize(1)) > 1) for (const p of this.players.values()) if (p.bot) p.team = this.smallTeam(p);
    for (const p of this.players.values()) { p.kills = p.deaths = p.assists = p.rounds = 0; p.active = true; p.alive = false; p.epoch = (p.epoch + 1) & 255; }
    this.state = 'countdown'; this.stateUntil = this.tick + 4 * TICK;
    this.endTick = this.stateUntil + this.settings.time * 60 * TICK;
    this.spawnAll(); if (this.lesson) this.lesson.place();
    if (this.isDuel) this.round = 1;
    this.sync();
  }
  toLobby() {
    this.state = 'lobby'; this.lesson = null; this.missiles = []; this.bullets = []; this.flares = []; this.result = null;
    for (const p of [...this.players.values()]) { p.alive = false; p.active = false; if (p.bot) this.dropPlayer(p); }
    this.sync();
  }
  newRound() {
    this.round++; this.missiles = []; this.bullets = []; this.flares = [];
    this.state = 'countdown'; this.stateUntil = this.tick + 3 * TICK; this.roundOver = 0;
    this.spawnAll(); this.sync();
  }
  finish() {
    this.state = 'ended'; this.stateUntil = this.tick + 15 * TICK; this.missiles = []; this.bullets = [];
    const ps = [...this.players.values()];
    if (this.isTeam) this.result = { team: this.teamScore[0] === this.teamScore[1] ? -1 : this.teamScore[0] > this.teamScore[1] ? 0 : 1 };
    else {
      const key = p => this.isDuel ? p.rounds : p.kills, s = ps.sort((a, b) => key(b) - key(a) || a.deaths - b.deaths);
      this.result = { winner: s.length > 1 && key(s[0]) === key(s[1]) && s[0].deaths === s[1].deaths ? -1 : s[0].id };
    }
    this.sync();
  }
  spawnAll() { const ps = [...this.players.values()].filter(p => p.active); ps.forEach((p, i) => this.spawn(p, i, ps.length)); }
  spawn(p, i = -1, n = 1) {
    let x, z, hx, hz;
    if (this.isDuel) { const s = i >= 0 ? (i ? 1 : -1) : (p.id ? 1 : -1); x = s * 3800; z = 0; hx = -s; hz = 0; }
    else if (this.isTeam) { const s = p.team ? 1 : -1; x = s * 7500; z = (i >= 0 ? (i - n / 2) : rnd(-3, 3)) * 450; hx = -s; hz = 0; }
    else {
      let best = -1;
      for (let k = 0; k < (i >= 0 ? 1 : 10); k++) {
        const a = i >= 0 ? i / n * Math.PI * 2 : rnd(0, Math.PI * 2), r = i >= 0 ? 6500 : rnd(5000, 10000), cx = Math.cos(a) * r, cz = Math.sin(a) * r;
        let d = 1e9; for (const q of this.players.values()) if (q !== p && q.alive) d = Math.min(d, Math.hypot(q.flight.p.x - cx, q.flight.p.z - cz));
        if (d > best) { best = d; x = cx; z = cz; }
      }
      const l = Math.hypot(x, z); hx = -x / l; hz = -z / l;
    }
    let y = this.map.spawnAlt;
    for (let d = 0; d <= 5000; d += 250) y = Math.max(y, this.field.ground(x + hx * d, z + hz * d) + 700);
    Object.assign(p, { alive: true, hp: AIRCRAFT[p.plane].hp, mask: fullMask(p.loadout), ammo: AIRCRAFT[p.plane].ammo, flares: AIRCRAFT[p.plane].flares, lock: 0, lockTarget: 255, resupply: 0, firing: false, gunAcc: 0, respawnAt: 0, epoch: (p.epoch + 1) & 255, safeUntil: this.tick + 3 * TICK });
    p.flight = newFlight({ x, y, z }, qLook(hx, hz), 250); p.dmgBy.clear(); p.hist.fill(null);
    p.lastPlane = p.plane; p.lastLoadout = p.loadout.slice(); // uçarken seçilen yeni donanım bir sonraki doğuşta geçerli olur
    p.weapons = weaponList(p.lastLoadout);
    if (p.bot) botReset(p);
    this.events.push({ e: 'spawn', id: p.id, plane: p.plane, loadout: p.loadout, epoch: p.epoch });
  }
  enemy(a, b) { return a !== b && (!this.isTeam || a.team !== b.team); }

  // --- Simülasyon ------------------------------------------------------------------
  step() {
    this.tick++;
    if (this.state === 'lobby') { if (this.tick % 120 === 0) this.pingInfo(); return; }
    if (this.state === 'countdown' && this.tick >= this.stateUntil) { this.state = 'playing'; this.sync(); }
    if (this.state === 'ended' && this.tick >= this.stateUntil) return this.toLobby();
    const live = this.state === 'playing';

    for (const p of this.players.values()) {
      if (p.bot) { if (p.alive) this.lesson ? this.lesson.drive(p) : botThink(this, p); }
      else this.takeInput(p);
      if (!p.active) continue;
      if (!p.alive) { if (live && !this.isDuel && p.respawnAt && this.tick >= p.respawnAt) this.spawn(p); continue; }
      const i = p.input, s = p.flight;
      const frozen = this.state === 'countdown';
      if (!frozen) stepFlight(s, { pitch: i.pitch, roll: i.roll, yaw: i.yaw, thr: i.thr, assist: !!(i.btn & BTN.ASSIST), gcas: p.bot }, flightSpec(p.lastPlane, p.lastLoadout, p.mask), DT, this.field.ground);
      p.hist[this.tick % HIST] = { t: this.tick, x: s.p.x, y: s.p.y, z: s.p.z };
      p.firing = false;
      if (live) { this.updateLock(p, i); this.updateGun(p, i); this.updateLaunch(p, i); this.updateBase(p); }
      else { p.ackFire = i.fire; p.ackFlare = i.flare; }
      if (s.p.y < this.field.ground(s.p.x, s.p.z) + 2) this.crash(p);
    }
    if (live && this.lesson) this.lesson.step();
    if (live) { this.stepMissiles(); this.stepBullets(); this.collide(); this.checkEnd(); }
    if (this.events.length) { const m = { t: 'ev', k: this.tick, l: this.events }; for (const p of this.humans) p.send(m); this.events = []; }
    if (this.tick % SNAP_EVERY === 0) { const ps = [...this.players.values()].filter(p => p.active); for (const m of this.missiles) m.burning = m.t < WEAPONS[m.w].burn; for (const p of this.humans) p.send(encodeSnapshot(this.tick, p, ps, this.missiles)); }
    if (this.tick % 180 === 0) this.pingInfo();
  }
  pingInfo() { const m = { t: 'pings', l: this.humans.map(p => [p.id, p.ping]) }; for (const p of this.humans) p.send(m); }
  takeInput(p) {
    p.ack++;
    const i = p.queue.take(p.ack);
    if (i) { p.input = i; p.starve = 0; }
    else if (++p.starve > 30) p.input = { ...NEUTRAL, fire: p.ackFire, flare: p.ackFlare, wpn: p.input.wpn };
  }
  onInputs(p, list) { for (const i of list) if (i.seq > p.ack && i.seq < p.ack + 120 && Number.isFinite(i.view)) p.queue.put(i); }

  updateLock(p, i) {
    const w = p.weapons[i.wpn], t = this.players.get(i.tgt);
    let ok = false;
    if (w && t && t.alive && this.enemy(p, t) && countWeapon(p.lastLoadout, p.mask, w)) {
      const d = sub(t.flight.p, p.flight.p), R = len(d), u = mul(d, 1 / R), W = WEAPONS[w];
      ok = R < lockRange(w, AIRCRAFT[t.lastPlane].stealth, t.flight.v, u) && dot(u, qFwd(p.flight.q)) > Math.cos(W.cone * DEG);
      if (ok && this.tick % 6 === 0) p.los = this.field.clear(p.flight.p, t.flight.p);
      if (ok && !p.los) ok = false;
      if (p.lockTarget !== i.tgt || p.lockW !== w) { p.lock = 0; p.lockTarget = i.tgt; p.lockW = w; p.los = this.field.clear(p.flight.p, t.flight.p); }
      // Kilit kısa süreli kaçırmalara dayanır: tamamlanınca 0,6 s, sonra yavaşça düşer
      if (ok) { p.lock = Math.min(1, p.lock + DT / (W.lock * (i.btn & BTN.ASSIST && !p.bot ? 0.7 : 1))); if (p.lock >= 1) p.lockHold = this.tick + 0.6 * TICK; }
      else if (this.tick >= (p.lockHold || 0)) p.lock = Math.max(0, p.lock - DT * 1.4);
    } else { p.lock = 0; p.lockTarget = 255; }
  }
  updateGun(p, i) {
    if (!(i.btn & BTN.GUN) || p.ammo < 1) return;
    const g = gunOf(p.lastPlane), s = p.flight; p.firing = true; p.safeUntil = 0;
    p.gunAcc += g.perTick;
    if (p.gunAcc < 1) return;
    p.gunAcc -= 1; p.ammo = Math.max(0, p.ammo - 1);
    const lag = p.bot ? 0 : clamp(this.tick - i.view, 0, 40);
    const gp = AIRCRAFT[p.lastPlane].gunPos, o = add(s.p, qRot(s.q, { x: gp[0], y: gp[1], z: gp[2] }));
    let d = qFwd(s.q);
    // Nişan yardımı: önleme noktası burna yakınsa namlu oraya döner
    const T = this.players.get(i.tgt);
    if (T && T.alive && this.enemy(p, T) && !p.bot) {
      const tp = this.past(T, this.tick - lag), t = tp && interceptTime(sub(tp, o), sub(T.flight.v, s.v), g.speed);
      if (t > 0 && t < BULLET_LIFE) { const a = norm(mad(sub(tp, o), sub(T.flight.v, s.v), t)); if (dot(a, d) > Math.cos(RULES.gunAssist * DEG)) d = a; }
    }
    const e = g.spread * (p.bot ? 1.6 : 1);
    d = norm({ x: d.x + rnd(-e, e), y: d.y + rnd(-e, e), z: d.z + rnd(-e, e) });
    this.bullets.push({ o: p.id, p: o, v: mad(s.v, d, g.speed), t: 0, lag, dmg: g.dmg });
  }
  past(p, tick) {
    const a = Math.floor(tick), f = tick - a, h0 = p.hist[((a % HIST) + HIST) % HIST], h1 = p.hist[(((a + 1) % HIST) + HIST) % HIST];
    if (!h0 || h0.t !== a) return null;
    if (!h1 || h1.t !== a + 1) return h0;
    return { x: h0.x + (h1.x - h0.x) * f, y: h0.y + (h1.y - h0.y) * f, z: h0.z + (h1.z - h0.z) * f };
  }
  updateLaunch(p, i) {
    if (i.flare !== p.ackFlare) {
      p.ackFlare = i.flare;
      if (p.flares > 0 && this.tick >= p.nextFlare) {
        p.flares--; p.nextFlare = this.tick + FLARE_COOLDOWN * TICK;
        this.events.push({ e: 'flare', id: p.id, p: round(p.flight.p), v: round(p.flight.v) });
        for (const m of this.missiles) if (m.target === p.id && !m.decoy && Math.random() < decoyChance(m, p.flight)) m.decoy = { p: { ...p.flight.p }, v: mul(p.flight.v, 0.35), t: 0 };
      }
    }
    if (i.fire !== p.ackFire) {
      p.ackFire = i.fire;
      const w = p.weapons[i.wpn];
      if (!w || this.tick < p.nextFire) return;
      if (p.lock < 0.9 || p.lockTarget !== i.tgt) return;
      const hp = nextHardpoint(p.lastLoadout, p.mask, w); if (hp < 0) return;
      p.mask &= ~(1 << hp); p.nextFire = this.tick + 0.6 * TICK; p.safeUntil = 0;
      const s = p.flight, pos = add(s.p, qRot(s.q, hardpointPos(AIRCRAFT[p.lastPlane], hp))), id = this.nextMissile = this.nextMissile % 65535 + 1;
      const m = newMissile(id, w, p.id, i.tgt, pos, s.v, qFwd(s.q)), T = this.players.get(i.tgt); this.missiles.push(m);
      if (p.bot && T && !T.bot) { m.agi = BOT_FIRE[this.settings.level].agi; T.shotAt = this.tick; }
      this.events.push({ e: 'launch', id: p.id, m: id, w, to: i.tgt, hp });
    }
  }
  updateBase(p) {
    let near = false;
    if (!this.isDuel) for (const b of this.bases) if (Math.hypot(p.flight.p.x - b.x, p.flight.p.z - b.z) < RULES.baseRadius && p.flight.p.y - b.y < RULES.baseAlt) near = true;
    const full = p.hp >= AIRCRAFT[p.lastPlane].hp && p.mask === fullMask(p.lastLoadout) && p.ammo >= AIRCRAFT[p.lastPlane].ammo && p.flares >= AIRCRAFT[p.lastPlane].flares;
    p.resupply = near && !full ? p.resupply + DT / RULES.baseTime : Math.max(0, p.resupply - DT);
    if (p.resupply >= 1) {
      const a = AIRCRAFT[p.lastPlane];
      Object.assign(p, { resupply: 0, hp: a.hp, mask: fullMask(p.lastLoadout), ammo: a.ammo, flares: a.flares });
      this.events.push({ e: 'supply', id: p.id });
    }
  }
  stepMissiles() {
    const keep = [];
    for (const m of this.missiles) {
      const T = this.players.get(m.target), W = WEAPONS[m.w];
      let aim = null;
      if (m.decoy) { const d = m.decoy; d.t += DT; d.p = mad(d.p, d.v, DT); d.p.y -= 14 * DT; aim = d.t < 1.6 ? d : null; if (!aim) m.lost = 1; }
      else if (T && T.alive && m.lost <= 0.9) {
        aim = T.flight;
        let sees = m.t < 0.6 || seekerSees(m, aim.p);
        if (sees && (this.tick + m.id) % 8 === 0) m.blind = !this.field.clear(m.p, aim.p);
        if (m.blind) sees = false;
        if (sees && W.type === 'SARH') { const o = this.players.get(m.owner); if (!o || !o.alive || dot(qFwd(o.flight.q), norm(sub(aim.p, o.flight.p))) < Math.cos(52 * DEG)) sees = false; }
        m.lost = sees ? 0 : m.lost + DT;
      } else m.lost = 1;
      const r = stepMissile(m, m.lost > 0.9 && !m.decoy ? null : aim, DT, this.field.ground);
      if (r === 'fly') { if (m.lost > 0.9) { m.free = (m.free || 0) + DT; if (m.free > 2.5) { this.boom(m.p, 0.5); continue; } } keep.push(m); continue; }
      if (r === 'hit' && !m.decoy && T) { this.boom(m.p, 1); this.damage(T, W.dmg * (1 - 0.35 * m.miss / 11), m.owner, m.w); }
      else this.boom(m.p, r === 'hit' ? 0.7 : 0.6);
    }
    this.missiles = keep;
  }
  stepBullets() {
    const keep = [];
    for (const b of this.bullets) {
      const a = b.p, n = mad(b.p, b.v, DT); let hit = null; const O = this.players.get(b.o);
      if (O) for (const T of this.players.values()) {
        if (!T.alive || !this.enemy(O, T)) continue;
        const c1 = this.past(T, this.tick - b.lag); if (!c1) continue;
        if (Math.abs(c1.x - n.x) > 60 || Math.abs(c1.y - n.y) > 60 || Math.abs(c1.z - n.z) > 60) continue;
        const c0 = this.past(T, this.tick - 1 - b.lag) || c1;
        const r0 = sub(a, c0), dv = sub(sub(n, c1), r0), k = clamp(-dot(r0, dv) / (dot(dv, dv) || 1), 0, 1);
        if (len(mad(r0, dv, k)) < HIT_R) { hit = T; break; }
      }
      b.p = n; b.t += DT;
      if (hit) { this.damage(hit, b.dmg, b.o, 'gun'); continue; }
      if (b.t > BULLET_LIFE || n.y < this.field.ground(n.x, n.z)) continue;
      keep.push(b);
    }
    this.bullets = keep;
  }
  collide() {
    const ps = [...this.players.values()].filter(p => p.alive);
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      if (dist(ps[i].flight.p, ps[j].flight.p) < 10 && this.tick > Math.max(ps[i].safeUntil, ps[j].safeUntil) && this.enemy(ps[i], ps[j])) { this.damage(ps[i], 999, ps[j].id, 'ram'); this.damage(ps[j], 999, ps[i].id, 'ram'); }
    }
  }
  boom(p, s) { this.events.push({ e: 'boom', p: round(p), s }); }
  damage(T, dmg, by, w) {
    if (!T.alive || this.tick < T.safeUntil || this.state !== 'playing') return;
    if (this.lesson) dmg = this.lesson.hurt(T, dmg); if (!dmg) return;
    if (T.bot && this.players.get(by)?.bot === false) dmg *= BOT_FIRE[this.settings.level].take;
    const r = T.dmgBy.get(by) || { d: 0, t: 0 }; r.d += dmg; r.t = this.tick; T.dmgBy.set(by, r);
    T.hp -= dmg;
    this.events.push({ e: 'hit', id: T.id, by, d: Math.round(dmg), g: w === 'gun' ? 1 : 0 });
    if (T.hp <= 0) this.kill(T, by, w);
  }
  crash(p) {
    if (this.state !== 'playing') { p.flight.p.y = this.field.ground(p.flight.p.x, p.flight.p.z) + 400; p.epoch = (p.epoch + 1) & 255; return; }
    let by = -1, t = this.tick - 10 * TICK;
    for (const [id, r] of p.dmgBy) if (r.t > t && id !== p.id) { t = r.t; by = id; }
    this.kill(p, by, 'crash');
  }
  kill(T, by, w) {
    T.alive = false; T.hp = 0; T.deaths++; T.firing = false; T.respawnAt = this.tick + RULES.respawn * TICK; T.lock = 0; T.lockTarget = 255;
    const K = this.players.get(by), help = [];
    if (K && K !== T) { K.kills++; if (this.isTeam) this.teamScore[K.team]++; }
    for (const [id, r] of T.dmgBy) if (id !== by && r.d >= 25 && this.tick - r.t < 15 * TICK) { const h = this.players.get(id); if (h) { h.assists++; help.push(id); } }
    this.events.push({ e: 'kill', v: T.id, k: K && K !== T ? by : -1, w, h: help, p: round(T.flight.p), vel: round(T.flight.v) });
    this.lesson?.killed(T, K); this.sync();
  }
  checkEnd() {
    if (this.lesson) { if (this.tick >= this.endTick) this.finish(); return; }
    const ps = [...this.players.values()];
    if (this.isDuel) {
      const up = ps.filter(p => p.active && p.alive), pl = ps.filter(p => p.active);
      if (pl.length < 2) return;
      if (up.length < 2 && !this.roundOver) { this.roundOver = this.tick + 3 * TICK; this.roundWin = up[0] || null; } // raundu ilk düşüren alır; aynı anda düşerlerse berabere
      if (this.roundOver && this.tick >= this.roundOver) {
        if (this.roundWin && this.players.has(this.roundWin.id)) this.roundWin.rounds++;
        this.roundOver = 0;
        if (pl.some(p => p.rounds >= RULES.duelRounds) || this.tick >= this.endTick) return this.finish();
        for (const p of ps) p.active = true;
        return this.newRound();
      }
      if (this.tick >= this.endTick && !this.roundOver) this.finish();
      return;
    }
    const lim = this.settings.score;
    if (this.tick >= this.endTick || (this.isTeam ? Math.max(...this.teamScore) >= lim : ps.some(p => p.kills >= lim))) this.finish();
  }
}

class InputBuffer {
  constructor() { this.m = new Map(); this.max = 0; }
  put(i) { if (this.m.size < 160) { this.m.set(i.seq, i); if (i.seq > this.max) this.max = i.seq; } }
  take(seq) { const i = this.m.get(seq); if (i) this.m.delete(seq); if (this.m.size && seq % 60 === 0) for (const k of this.m.keys()) if (k <= seq) this.m.delete(k); this.last = seq; return i; }
  get length() { return clamp(this.max - (this.last || 0), -120, 120); } // istemcinin kaç adım önde olduğu
}
const round = v => ({ x: +v.x.toFixed(1), y: +v.y.toFixed(1), z: +v.z.toFixed(1) });
export { MODES, TIMES, PLAY_RADIUS, AB };
