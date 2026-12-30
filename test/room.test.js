import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/room.js';
import { encodeInputs, decodeInputs, decodeSnapshot, encodeSnapshot, BTN, quantize } from '../shared/protocol.js';
import { newMissile, stepMissile } from '../shared/missile.js';
import { newFlight, stepFlight, copyFlight, DT } from '../shared/flight.js';
import { AIRCRAFT, AIRCRAFT_IDS, sanitizeLoadout, fullMask, nextHardpoint, countWeapon, flightSpec } from '../shared/aircraft.js';
import { WEAPONS } from '../shared/weapons.js';
import { sanitizeSettings } from '../shared/rules.js';
import { qLook, sub, norm, dist, mad, interceptTime } from '../shared/math.js';

const mk = (settings, names = ['A', 'B']) => {
  const r = new Room('TEST1', settings, x => { x.emptied = true; });
  return [r, ...names.map(n => { const log = []; const p = r.addHuman(n, m => log.push(m)); p.log = log; return p; })];
};
const steps = (r, n) => { for (let i = 0; i < n; i++) r.step(); };
const inp = (p, o = {}) => ({ seq: p.ack + 1, pitch: 0, roll: 0, yaw: 0, thr: 0, btn: BTN.ASSIST, wpn: 0, tgt: 255, fire: p.ackFire, flare: p.ackFlare, view: 0, ...o });
const place = (p, x, y, z, hx, hz, v = 250) => { p.flight = newFlight({ x, y, z }, qLook(hx, hz), v); p.safeUntil = 0; };
const evs = (p, e) => p.log.filter(m => m.t === 'ev').flatMap(m => m.l).filter(x => x.e === e);

test('protokol gidiş-dönüş', () => {
  const l = [{ seq: 7, pitch: quantize(0.5), roll: -1, yaw: 0, thr: 1, btn: 3, wpn: 1, tgt: 4, fire: 9, flare: 2, view: 123.5 }];
  const d = decodeInputs(Buffer.from(encodeInputs(l)))[0];
  assert.equal(d.seq, 7); assert.ok(Math.abs(d.pitch - l[0].pitch) < 1e-9); assert.equal(d.roll, -1); assert.equal(d.view, 123.5);
  assert.equal(decodeInputs(Buffer.from([1, 5, 0, 0, 0, 0])), null); assert.equal(decodeInputs(Buffer.from([9])), null);
  const [r, a] = mk({ fill: 4 }); r.start(); steps(r, 10);
  const s = decodeSnapshot(encodeSnapshot(r.tick, a, [...r.players.values()], []));
  assert.equal(s.tick, r.tick); assert.equal(s.planes.length, 4); assert.ok(Math.abs(s.self.p.y - a.flight.p.y) < 0.01);
});
test('ayarlar ve donanım temizlenir', () => {
  const s = sanitizeSettings({ mode: '__proto__', map: 'x', fill: 999, score: 'abc', time: -4 });
  assert.deepEqual([s.mode, s.map, s.fill, s.score, s.time], ['ffa', 'ege', 12, 10, 3]);
  assert.deepEqual(sanitizeLoadout('f22', ['meteor', null]), ['aim9x', null, 'aim120c']);
  for (const id of AIRCRAFT_IDS) { const p = AIRCRAFT[id]; assert.deepEqual(sanitizeLoadout(id, p.default), p.default); for (const s of p.stations) for (const w of s.options) assert.ok(WEAPONS[w]); }
});
test('füzeler yüklenen sayıda ve sırayla iki yandan ateşlenir', () => {
  const l = AIRCRAFT.f15.default; let m = fullMask(l), n = 0; assert.equal(countWeapon(l, m, 'aim9x'), 4);
  const sides = []; for (let h; (h = nextHardpoint(l, m, 'aim9x')) >= 0; n++) { sides.push(h & 1); m &= ~(1 << h); }
  assert.equal(n, 4); assert.notEqual(sides[0], sides[1]);
});
test('düz uçan hedefi her füze vurur, sert kaçınma isabeti düşürür', () => {
  for (const w of Object.keys(WEAPONS)) {
    const run = (evade, R) => {
      const t = newFlight({ x: 0, y: 4000, z: -R }, qLook(evade ? 1 : 0.6, evade ? 0 : -1), 260), sp = flightSpec('f16', [null, null, null], 0);
      const m = newMissile(1, w, 0, 1, { x: 0, y: 4000, z: 0 }, { x: 0, y: 0, z: -260 }, { x: 0, y: 0, z: -1 });
      for (let i = 0; i < 60 * 30; i++) {
        const near = dist(m.p, t.p) < 1500;
        stepFlight(t, { pitch: evade && near ? 1 : 0, roll: evade && near ? (i % 90 < 45 ? 1 : -1) : 0, yaw: 0, thr: 1, assist: true }, sp, DT, null);
        const s = stepMissile(m, t, DT, null); if (s !== 'fly') return s === 'hit';
      }
    };
    const R = WEAPONS[w].range * 0.5; assert.ok(run(false, R), w + ' düz hedefi kaçırdı');
  }
});
test('kilit + ateş: füze hedefi düşürür ve skor yazılır', () => {
  const [r, a, b] = mk({ fill: 2 }); r.start(); steps(r, 245); assert.equal(r.state, 'playing');
  place(a, 0, 6000, 0, 0, -1); place(b, 0, 6000, -2500, 0, -1); b.hp = 40;
  for (let i = 0; i < 90; i++) { r.onInputs(a, [inp(a, { tgt: b.id })]); r.step(); }
  assert.equal(a.lock, 1); const before = a.mask;
  for (let i = 0; i < 60 * 9 && b.alive; i++) { r.onInputs(a, [inp(a, { tgt: b.id, fire: 1 })]); r.step(); }
  assert.notEqual(a.mask, before); assert.equal(evs(a, 'launch').length, 1); assert.equal(b.alive, false); assert.equal(a.kills, 1); assert.equal(b.deaths, 1);
  steps(r, 60 * 6); assert.equal(b.alive, true);
});
test('kilit olmadan füze ateşlenmez', () => {
  const [r, a, b] = mk({ fill: 2 }); r.start(); steps(r, 245);
  place(a, 0, 6000, 0, 0, 1); place(b, 0, 6000, -2500, 0, -1);
  for (let i = 0; i < 90; i++) { r.onInputs(a, [inp(a, { tgt: b.id, fire: 1 })]); r.step(); }
  assert.equal(r.missiles.length, 0); assert.equal(a.mask, fullMask(a.loadout));
});
test('top: gecikme telafisi, atıcının gördüğü konuma göre isabet verir', () => {
  const [r, a, b] = mk({ fill: 2 }); r.start(); steps(r, 245);
  place(a, 0, 6000, 0, 0, -1); place(b, 0, 6000, -500, 1, 0); steps(r, 12);
  const LAG = 10; let hits = 0;
  for (let i = 0; i < 40; i++) {
    const seen = r.past(b, r.tick + 1 - LAG); if (!seen) { r.step(); continue; }
    const s = a.flight, r0 = sub(seen, s.p), d = norm(mad(r0, b.flight.v, interceptTime(r0, b.flight.v, 1300))); s.q = qLook(d.x, d.z); s.v = { x: d.x * 250, y: 0, z: d.z * 250 };
    r.onInputs(a, [inp(a, { btn: BTN.GUN, tgt: b.id, view: r.tick + 1 - LAG })]); r.step();
  }
  steps(r, 60); hits = evs(a, 'hit').length; assert.ok(hits > 10, 'isabet ' + hits);
});
test('takım modunda dost ateşi yok', () => {
  const [r, a, b] = mk({ mode: 'team', fill: 2 }); a.team = b.team = 0; r.start(); a.team = b.team = 0; steps(r, 245);
  place(a, 0, 6000, 0, 0, -1); place(b, 0, 6000, -400, 0, -1);
  for (let i = 0; i < 120; i++) { r.onInputs(a, [inp(a, { btn: BTN.GUN, tgt: b.id, view: r.tick })]); r.step(); }
  assert.equal(b.hp, AIRCRAFT[b.plane].hp); assert.equal(a.lock, 0);
});
test('düello: raundlar oynanır, 3 raund alan kazanır', () => {
  const [r, a, b] = mk({ mode: 'duel' }); assert.equal(r.canJoin(), 'Oda dolu.'); r.start();
  for (let k = 0; k < 3; k++) { while (r.state !== 'playing') r.step(); r.damage(b, 999, a.id, 'gun'); steps(r, 185); steps(r, 5); }
  assert.equal(a.rounds, 3); assert.equal(r.state, 'ended'); assert.equal(r.result.winner, a.id);
  steps(r, 60 * 16); assert.equal(r.state, 'lobby');
});
test('düello: karşılıklı vuruşta raundu ilk düşüren alır, aynı anda düşerlerse berabere', () => {
  const [r, a, b] = mk({ mode: 'duel' }); r.start(); while (r.state !== 'playing') r.step();
  r.damage(b, 999, a.id, 'gun'); steps(r, 60); r.damage(a, 999, b.id, 'gun'); steps(r, 130);
  assert.deepEqual([a.rounds, b.rounds], [1, 0]);
  while (r.state !== 'playing') r.step();
  r.damage(b, 999, a.id, 'gun'); r.damage(a, 999, b.id, 'gun'); steps(r, 190);
  assert.deepEqual([a.rounds, b.rounds], [1, 0]);
});
test('oyuncu ayrılınca bot doldurur, ev sahipliği devrolur, boş oda kapanır', () => {
  const [r, a, b] = mk({ fill: 5 }); r.start(); assert.equal(r.players.size, 5);
  r.removeHuman(a); assert.equal(r.host, b.id); assert.equal(r.players.size, 5); steps(r, 400);
  r.removeHuman(b); assert.ok(r.emptied);
});
test('hava üssünde alçak uçan uçak ikmal alır', () => {
  const [r, a] = mk({ fill: 1 }, ['A']); r.start(); steps(r, 245); const B = r.bases[0];
  place(a, B.x, B.y + 400, B.z, 0, -1, 120); a.mask = 0; a.ammo = 0; a.hp = 20;
  for (let i = 0; i < 60 * 6; i++) { a.flight.p.x = B.x; a.flight.p.z = B.z; r.step(); }
  assert.equal(a.mask, fullMask(a.lastLoadout)); assert.equal(a.hp, AIRCRAFT[a.plane].hp);
});
test('istemci tahmini sunucuyla birebir örtüşür', () => {
  const [r, a] = mk({ fill: 1 }, ['A']); r.start(); steps(r, 245);
  const c = copyFlight(a.flight), sp = flightSpec(a.lastPlane, a.lastLoadout, a.mask);
  for (let i = 0; i < 400; i++) {
    const q = decodeInputs(Buffer.from(encodeInputs([inp(a, { pitch: Math.sin(i / 30), roll: Math.cos(i / 41), thr: 1 })])))[0];
    stepFlight(c, { ...q, assist: true, gcas: false }, sp, DT, r.field.ground); r.onInputs(a, [q]); r.step();
  }
  assert.ok(dist(c.p, a.flight.p) < 1e-6);
});
test('acemi botlar insana peş peşe füze yağdırmaz', () => {
  const [r, a] = mk({ fill: 6, level: 'acemi', time: 5 }, ['A']); r.start(); steps(r, 245); const at = []; let most = 0;
  for (let i = 0; i < 60 * 90; i++) {
    if (a.alive) { a.hp = 100; a.safeUntil = r.tick + 5; }
    r.step(); most = Math.max(most, r.missiles.filter(m => m.target === a.id && !m.decoy && m.lost < 0.5).length);
  }
  assert.ok(most <= 1, 'aynı anda ' + most);
});
test('eğitim: adımlar yapıldıkça ilerler, füze oyuncuyu düşürmez', () => {
  const [r, a] = mk({ mode: 'egitim' }, ['A']); assert.equal(r.canJoin() !== null, true); r.start(); steps(r, 245); assert.equal(r.lesson.id, 'don'); assert.equal(r.players.size, 2);
  const run = (n, o) => { for (let i = 0; i < n; i++) { r.onInputs(a, [inp(a, typeof o === 'function' ? o() : o)]); r.step(); } };
  run(60 * 20, { roll: 1 }); assert.equal(r.lesson.id, 'gaz'); run(60 * 4, { thr: 1 }); assert.equal(r.lesson.id, 'fuze');
  const b = [...r.players.values()].find(p => p.bot); assert.ok(b.alive); r.damage(b, 999, a.id, 'aim9x'); steps(r, 100); assert.equal(r.lesson.id, 'top'); assert.ok(b.alive);
  r.damage(b, 999, a.id, 'gun'); steps(r, 100); assert.equal(r.lesson.id, 'kacis');
  let seen = 0; for (let i = 0; i < 60 * 40; i++) { run(1, { roll: 0 }); seen = Math.max(seen, r.missiles.length); } assert.equal(seen, 1); assert.ok(a.alive); assert.equal(a.deaths, 0); assert.equal(r.lesson.id, 'kacis');
  for (let i = 0; i < 6 && r.lesson.id === 'kacis'; i++) { for (let k = 0; k < 900 && !r.missiles.length; k++) run(1, { roll: 0 }); if (r.missiles.length) { r.missiles[0].lost = 9; steps(r, 700); } } assert.equal(r.lesson.id, 'bitti');
});
test('eğitim adımı atlanabilir', () => { const [r, a] = mk({ mode: 'egitim' }, ['A']); r.start(); steps(r, 245); for (let i = 0; i < 5; i++) r.onMessage(a, { t: 'skip' }); assert.equal(r.lesson.id, 'bitti'); r.onMessage(a, { t: 'skip' }); assert.equal(r.lesson.id, 'bitti'); });
