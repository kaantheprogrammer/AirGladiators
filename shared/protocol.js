// İkili ağ mesajları. Olaylar ve lobi JSON metin olarak gider.
import { WEAPON_IDS } from './weapons.js';

export const MSG_INPUT = 1, MSG_SNAP = 2;
export const BTN = { GUN: 1, ASSIST: 2 };
export const PF = { ALIVE: 1, GUN: 2, GCAS: 4, LOCKING: 8 };
const IN_SIZE = 13;

export function encodeInputs(list) {
  const b = new ArrayBuffer(6 + list.length * IN_SIZE), d = new DataView(b);
  d.setUint8(0, MSG_INPUT); d.setUint8(1, list.length); d.setUint32(2, list[0].seq, true);
  let o = 6;
  for (const i of list) {
    d.setInt8(o, i.pitch * 127); d.setInt8(o + 1, i.roll * 127); d.setInt8(o + 2, i.yaw * 127); d.setInt8(o + 3, i.thr * 127);
    d.setUint8(o + 4, i.btn); d.setUint8(o + 5, i.wpn); d.setUint8(o + 6, i.tgt); d.setUint8(o + 7, i.fire); d.setUint8(o + 8, i.flare);
    d.setFloat32(o + 9, i.view, true); o += IN_SIZE;
  }
  return b;
}
export function decodeInputs(buf) {
  const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (d.byteLength < 6 || d.getUint8(0) !== MSG_INPUT) return null;
  const n = d.getUint8(1), s0 = d.getUint32(2, true), out = [];
  if (n > 32 || d.byteLength !== 6 + n * IN_SIZE) return null;
  for (let i = 0, o = 6; i < n; i++, o += IN_SIZE) out.push({
    seq: s0 + i, pitch: d.getInt8(o) / 127, roll: d.getInt8(o + 1) / 127, yaw: d.getInt8(o + 2) / 127, thr: d.getInt8(o + 3) / 127,
    btn: d.getUint8(o + 4), wpn: d.getUint8(o + 5), tgt: d.getUint8(o + 6), fire: d.getUint8(o + 7), flare: d.getUint8(o + 8), view: d.getFloat32(o + 9, true),
  });
  return out;
}
// İstemci tahmini, sunucunun göreceği yuvarlanmış değerlerle çalışmalı
export const quantize = v => ((v * 127) | 0) / 127;

const P_SIZE = 34, M_SIZE = 24, SELF_FLOATS = 21, HEAD = 26;
const q16 = (v, s) => Math.max(-32767, Math.min(32767, Math.round(v * s)));

// self: {flight,...} veya null
export function encodeSnapshot(tick, me, planes, missiles) {
  const self = me && me.alive ? me.flight : null;
  const b = new ArrayBuffer(HEAD + (self ? SELF_FLOATS * 4 : 0) + 2 + planes.length * P_SIZE + missiles.length * M_SIZE), d = new DataView(b);
  d.setUint8(0, MSG_SNAP); d.setUint8(1, self ? 1 : 0); d.setUint32(2, tick, true); d.setUint32(6, me ? me.ack : 0, true);
  d.setInt8(10, me ? me.queue.length : 0); d.setUint8(11, me ? me.lockTarget : 255); d.setUint8(12, me ? Math.min(255, me.lock * 255) : 0);
  d.setUint16(13, me ? Math.ceil(me.ammo) : 0, true); d.setUint8(15, me ? me.flares : 0); d.setUint8(16, me ? Math.min(255, me.resupply * 255) : 0);
  d.setUint8(17, me ? me.ackFire : 0); d.setUint8(18, me ? me.ackFlare : 0); d.setUint16(19, me ? me.mask : 0, true); d.setUint8(21, me ? me.epoch : 0);
  d.setFloat32(22, me ? me.respawnAt : 0, true);
  let o = HEAD;
  if (self) {
    for (const v of [self.p.x, self.p.y, self.p.z, self.q.x, self.q.y, self.q.z, self.q.w, self.v.x, self.v.y, self.v.z, self.wp, self.wr, self.wy, self.th, self.sp, self.sr, self.sy, self.gc, self.g, self.stall ? 1 : 0, 0]) { d.setFloat32(o, v, true); o += 4; }
  }
  d.setUint8(o, planes.length); d.setUint8(o + 1, missiles.length); o += 2;
  for (const p of planes) {
    const s = p.flight;
    d.setUint8(o, p.id); d.setUint8(o + 1, (p.alive ? PF.ALIVE : 0) | (p.firing ? PF.GUN : 0) | (s.gc > 0 ? PF.GCAS : 0) | (me && p !== me && p.alive && p.lockTarget === me.id && p.lock > 0.3 ? PF.LOCKING : 0));
    d.setUint8(o + 2, Math.max(0, Math.ceil(p.hp))); d.setUint8(o + 3, s.th * 255);
    d.setFloat32(o + 4, s.p.x, true); d.setFloat32(o + 8, s.p.y, true); d.setFloat32(o + 12, s.p.z, true);
    d.setInt16(o + 16, q16(s.q.x, 32767), true); d.setInt16(o + 18, q16(s.q.y, 32767), true); d.setInt16(o + 20, q16(s.q.z, 32767), true); d.setInt16(o + 22, q16(s.q.w, 32767), true);
    d.setInt16(o + 24, q16(s.v.x, 40), true); d.setInt16(o + 26, q16(s.v.y, 40), true); d.setInt16(o + 28, q16(s.v.z, 40), true);
    d.setUint16(o + 30, p.mask, true); d.setInt8(o + 32, Math.max(-127, Math.min(127, s.g * 8))); d.setUint8(o + 33, p.epoch);
    o += P_SIZE;
  }
  for (const m of missiles) {
    d.setUint16(o, m.id, true); d.setUint8(o + 2, WEAPON_IDS.indexOf(m.w)); d.setUint8(o + 3, m.owner); d.setUint8(o + 4, m.decoy || m.lost > 0 ? 255 : m.target); d.setUint8(o + 5, m.burning ? 1 : 0);
    d.setFloat32(o + 6, m.p.x, true); d.setFloat32(o + 10, m.p.y, true); d.setFloat32(o + 14, m.p.z, true);
    d.setInt16(o + 18, q16(m.v.x, 20), true); d.setInt16(o + 20, q16(m.v.y, 20), true); d.setInt16(o + 22, q16(m.v.z, 20), true);
    o += M_SIZE;
  }
  return b;
}
export function decodeSnapshot(ab) {
  const d = new DataView(ab), f = i => d.getFloat32(i, true);
  const s = {
    tick: d.getUint32(2, true), ack: d.getUint32(6, true), queue: d.getInt8(10), lockTarget: d.getUint8(11), lock: d.getUint8(12) / 255,
    ammo: d.getUint16(13, true), flares: d.getUint8(15), resupply: d.getUint8(16) / 255, ackFire: d.getUint8(17), ackFlare: d.getUint8(18), mask: d.getUint16(19, true), epoch: d.getUint8(21),
    respawnAt: f(22), self: null, planes: [], missiles: [],
  };
  let o = HEAD;
  if (d.getUint8(1)) {
    const a = []; for (let i = 0; i < SELF_FLOATS; i++, o += 4) a.push(f(o));
    s.self = { p: { x: a[0], y: a[1], z: a[2] }, q: { x: a[3], y: a[4], z: a[5], w: a[6] }, v: { x: a[7], y: a[8], z: a[9] }, wp: a[10], wr: a[11], wy: a[12], th: a[13], sp: a[14], sr: a[15], sy: a[16], gc: a[17], g: a[18], stall: !!a[19] };
  }
  const np = d.getUint8(o), nm = d.getUint8(o + 1); o += 2;
  const i16 = (i, k) => d.getInt16(i, true) / k;
  for (let i = 0; i < np; i++, o += P_SIZE) {
    const fl = d.getUint8(o + 1);
    s.planes.push({
      id: d.getUint8(o), alive: !!(fl & PF.ALIVE), firing: !!(fl & PF.GUN), locking: !!(fl & PF.LOCKING), hp: d.getUint8(o + 2), th: d.getUint8(o + 3) / 255,
      p: { x: f(o + 4), y: f(o + 8), z: f(o + 12) }, q: { x: i16(o + 16, 32767), y: i16(o + 18, 32767), z: i16(o + 20, 32767), w: i16(o + 22, 32767) },
      v: { x: i16(o + 24, 40), y: i16(o + 26, 40), z: i16(o + 28, 40) }, mask: d.getUint16(o + 30, true), g: d.getInt8(o + 32) / 8, epoch: d.getUint8(o + 33),
    });
  }
  for (let i = 0; i < nm; i++, o += M_SIZE) s.missiles.push({
    id: d.getUint16(o, true), w: WEAPON_IDS[d.getUint8(o + 2)], owner: d.getUint8(o + 3), target: d.getUint8(o + 4), burning: !!d.getUint8(o + 5),
    p: { x: f(o + 6), y: f(o + 10), z: f(o + 14) }, v: { x: i16(o + 18, 20), y: i16(o + 20, 20), z: i16(o + 22, 20) },
  });
  return s;
}
