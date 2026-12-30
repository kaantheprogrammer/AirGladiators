// Eğitim uçuşu: tek oyuncu + hedef uçak. Her adım bir beceriyi öğretir, oyuncu yapınca sıradakine geçilir.
import { sub, len, dot, norm, qFwd, qLook, qRot, add } from '../shared/math.js';
import { AIRCRAFT, fullMask } from '../shared/aircraft.js';
import { DT, TICK, newFlight } from '../shared/flight.js';
import { newMissile } from '../shared/missile.js';
import { BTN } from '../shared/protocol.js';
import { LESSONS } from '../shared/rules.js';

export class Training {
  constructor(room) { this.room = room; this.s = 0; this.n = 0; this.t = 0; this.turned = 0; this.hold = 0; this.next = 0; this.shot = 0; this.wait = 0; this.lastDir = null; }
  get id() { return LESSONS[this.s]?.id; }
  get me() { return this.room.humans[0]; }
  get drone() { return [...this.room.players.values()].find(p => p.bot); }
  info() { return { s: this.s, n: this.n }; }
  progress(n) { if (n !== this.n) { this.n = n; this.room.sync(); } if (n >= LESSONS[this.s].goal) this.wait = this.wait || this.room.tick + 1.4 * TICK; }
  advance() { this.s = Math.min(this.s + 1, LESSONS.length - 1); this.n = 0; this.t = 0; this.wait = 0; this.next = this.room.tick + 4 * TICK; this.room.missiles = []; this.place(); this.room.sync(); }
  skip() { if (this.id !== 'bitti') this.advance(); }

  // Hedefi oyuncuya göre yerleştir: ileri/geri mesafe, yan kayma
  put(dist, side, speed) {
    const p = this.me, b = this.drone; if (!p?.alive || !b) return;
    const f = qFwd(p.flight.q), l = Math.hypot(f.x, f.z) || 1, hx = f.x / l, hz = f.z / l; this.room.spawn(b);
    const pos = { x: p.flight.p.x + hx * dist - hz * side, y: 0, z: p.flight.p.z + hz * dist + hx * side };
    pos.y = Math.max(p.flight.p.y, this.room.field.ground(pos.x, pos.z) + 700); b.flight = newFlight(pos, qLook(hx, hz), speed); b.safeUntil = 0;
  }
  place() {
    const b = this.drone; if (!b) return;
    if (this.id === 'fuze') { this.put(3600, 500, 225); b.hp = 40; } else if (this.id === 'top') { this.put(650, 60, 205); b.hp = 45; } else if (this.id === 'kacis') this.put(-3200, 0, 250); else { b.alive = false; b.respawnAt = 0; }
  }
  step() {
    const p = this.me, b = this.drone, R = this.room; if (!p || !b) return; this.t += DT; if (b.respawnAt) b.respawnAt = 0;
    if (!p.alive) return;
    const a = AIRCRAFT[p.lastPlane]; if (R.tick % 120 === 0) { p.hp = a.hp; p.ammo = a.ammo; p.flares = a.flares; if (!p.weapons.some(w => p.lastLoadout.some((l, i) => l === w && p.mask >> (i * 2) & 3))) p.mask = fullMask(p.lastLoadout); }
    if (this.wait) { if (R.tick >= this.wait) this.advance(); return; }
    const f = qFwd(p.flight.q), id = this.id;
    if (id === 'don') {
      const h = Math.atan2(f.x, -f.z); if (this.lastDir !== null) { let d = h - this.lastDir; d = Math.atan2(Math.sin(d), Math.cos(d)); this.turned += Math.abs(d); } this.lastDir = h;
      this.progress(Math.min(LESSONS[this.s].goal, Math.floor(this.turned * 57.3 / 30)));
    } else if (id === 'gaz') { if (p.input.thr > 0.5) this.hold += DT; this.progress(Math.min(LESSONS[this.s].goal, Math.floor(this.hold))); }
    else if (id === 'fuze' || id === 'top') {
      if (!b.alive) return void (this.n || this.wait ? 0 : this.place());
      const d = sub(b.flight.p, p.flight.p), D = len(d), off = dot(norm(d), f); this.far = D > (id === 'top' ? 2500 : 9000) || (off < -0.2 && D > 1500) ? (this.far || 0) + DT : 0;
      if (this.far > 5) { this.far = 0; this.place(); }
    } else if (id === 'kacis') {
      const live = R.missiles.some(m => m.owner === b.id);
      if (this.shot && !live) { this.shot = 0; if (!this.struck) this.progress(this.n + 1); this.struck = false; this.next = R.tick + 5 * TICK; }
      if (!live && !this.wait && R.tick >= this.next && b.alive) {
        // Füze oyuncunun arkasından, okunabilir bir mesafeden gelir
        this.put(-3200, 0, 250); const s = b.flight, dir = norm(sub(p.flight.p, s.p)), id2 = R.nextMissile = R.nextMissile % 65535 + 1, m = newMissile(id2, 'aim9x', b.id, p.id, add(s.p, qRot(s.q, { x: 3, y: -1, z: -8 })), s.v, dir);
        m.agi = 0.7; R.missiles.push(m); R.events.push({ e: 'launch', id: b.id, m: id2, w: 'aim9x', to: p.id, hp: 0 }); this.shot = 1;
      }
    }
  }
  killed(T, K) { if (T.bot && K === this.me && (this.id === 'fuze' || this.id === 'top')) this.progress(1); }
  // Eğitimde oyuncu füzeyle düşmez; isabet yalnızca denemeyi sayılmaz yapar
  hurt(T, dmg) { if (T.bot) return this.id === 'kacis' ? 0 : dmg; this.struck = true; return 1; }
  drive(b) { const w = Math.sin(this.t * 0.35) * (this.id === 'top' ? 0.12 : 0.3); b.input = { ...b.input, pitch: 0, roll: this.id === 'kacis' ? 0 : w, yaw: 0, thr: this.id === 'top' ? -0.45 : -0.25, btn: BTN.ASSIST }; }
}
