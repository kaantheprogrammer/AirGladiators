// Yapay zekâ pilotlar. Oyuncuyla aynı uçuş modelini ve aynı girdileri kullanırlar, hile yapmazlar.
import { clamp, dot, sub, norm, len, mad, mul, cross, qFwd, qUp, qRight, interceptTime, dist, DEG } from '../shared/math.js';
import { AIRCRAFT, countWeapon, gunOf, fullMask } from '../shared/aircraft.js';
import { WEAPONS, BULLET_LIFE } from '../shared/weapons.js';
import { lockRange, timeToImpact, FLARE_WINDOW } from '../shared/missile.js';
import { PLAY_RADIUS } from '../shared/maps.js';
import { BOT_FIRE } from '../shared/rules.js';

const SKILL = {
  acemi: { pull: 0.55, react: 1.3, flare: 0.25, aim: 2.6, hold: 2.6, gun: 420, thr: 0.5 },
  normal: { pull: 0.8, react: 0.7, flare: 0.5, aim: 1.5, hold: 1.2, gun: 750, thr: 0.85 },
  usta: { pull: 1, react: 0.3, flare: 0.8, aim: 0.8, hold: 0.35, gun: 850, thr: 1 },
};
export function botReset(b) { b.ai = { tgt: -1, next: 0, way: null, lockT: 0, warn: 0, side: Math.random() < 0.5 ? 1 : -1, ox: 0, oy: 0, extend: 0 }; b.input = { pitch: 0, roll: 0, yaw: 0, thr: 0, btn: 0, wpn: 0, tgt: 255, fire: b.ackFire, flare: b.ackFlare, view: 0 }; }

export function botThink(room, b) {
  const S = SKILL[room.settings.level], ai = b.ai, s = b.flight, i = b.input, T = room.tick;
  const f = qFwd(s.q), u = qUp(s.q), r = qRight(s.q), sp = len(s.v);
  i.btn = 0;
  if (T >= ai.next) { ai.next = T + 60 + Math.random() * 60; pickTarget(room, b); ai.ox = (Math.random() - 0.5) * S.aim; ai.oy = (Math.random() - 0.5) * S.aim; }
  const t = room.players.get(ai.tgt), tgt = t && t.alive && room.enemy(b, t) ? t : null;
  let dir = null, thr = 0.35, pullMax = S.pull;

  // En yakın tehdit füzesi
  let th = null, thD = 1e9;
  for (const m of room.missiles) if (m.target === b.id && !m.decoy && m.lost < 0.5) { const d = dist(m.p, s.p); if (d < thD) { thD = d; th = m; } }
  // Her yeni füze için bir kez karar: fark edip kaçacak mı, fişeği ne zaman atacak?
  if (th && ai.mis !== th.id) { ai.mis = th.id; ai.dodge = Math.random() < BOT_FIRE[room.settings.level].dodge; ai.flareAt = Math.random() < S.flare ? 0.8 + Math.random() * (FLARE_WINDOW - 0.8) : 0; }
  if (th) ai.warn++; else ai.warn = 0;

  const empty = !b.weapons.some(w => countWeapon(b.lastLoadout, b.mask, w)) && b.ammo < 40;
  if (th && ai.dodge && ai.warn > S.react * 60 && thD < 4200) {
    // Füzeyi yanına al, sonra sert kır ve fişek at
    const l = norm(sub(th.p, s.p));
    let side = norm(cross(l, { x: 0, y: 1, z: 0 })); if (dot(side, f) < 0) side = mul(side, -1);
    dir = thD > 1300 ? norm({ x: side.x, y: side.y - 0.15, z: side.z }) : norm(mad(u, l, 0.4));
    pullMax = Math.max(S.pull, 0.75); thr = 1;
    if (ai.flareAt && T >= b.nextFlare && b.flares > 0 && timeToImpact(th.p, th.v, s.p, s.v) < ai.flareAt) { i.flare = (i.flare + 1) & 255; ai.flareAt -= 0.8; }
  } else if (empty && !room.isDuel) {
    const base = room.bases.slice().sort((p, q) => Math.hypot(p.x - s.p.x, p.z - s.p.z) - Math.hypot(q.x - s.p.x, q.z - s.p.z))[0];
    const d = Math.hypot(base.x - s.p.x, base.z - s.p.z), a = b.resupply > 0 || d < 1500 ? T / 200 : 0;
    dir = norm(sub({ x: base.x + Math.cos(a) * (a ? 1100 : 0), y: base.y + 450 + Math.max(0, d - 3000) * 0.25, z: base.z + Math.sin(a) * (a ? 1100 : 0) }, s.p)); thr = d < 2500 ? -0.1 : 0.6;
  } else if (tgt) {
    const d = sub(tgt.flight.p, s.p), R = len(d), los = mul(d, 1 / R), off = Math.acos(clamp(dot(los, f), -1, 1)) / DEG, g = gunOf(b.lastPlane);
    const it = interceptTime(d, sub(tgt.flight.v, s.v), g.speed), lead = it > 0 ? norm(mad(d, sub(tgt.flight.v, s.v), Math.min(it, 1.5))) : los;
    i.tgt = tgt.id;
    // Silah seçimi: menzile giren en uygun füze
    let w = -1; for (let k = 0; k < b.weapons.length; k++) { const id = b.weapons[k]; if (countWeapon(b.lastLoadout, b.mask, id) && R < lockRange(id, AIRCRAFT[tgt.lastPlane].stealth, tgt.flight.v, los)) { w = k; break; } }
    if (w >= 0) i.wpn = w;
    if (R < 1100 && it > 0 && it < BULLET_LIFE) {
      dir = norm({ x: lead.x + (r.x * ai.ox + u.x * ai.oy) * DEG, y: lead.y + (r.y * ai.ox + u.y * ai.oy) * DEG, z: lead.z + (r.z * ai.ox + u.z * ai.oy) * DEG });
      const err = Math.acos(clamp(dot(dir, f), -1, 1)) / DEG;
      if (R < S.gun && err < 1.6 && b.ammo > 0) i.btn |= 1;
    } else dir = R > 2500 ? norm(mad(d, tgt.flight.v, clamp(R / 900, 0, 4))) : los;
    thr = R > 1500 ? S.thr : dot(tgt.flight.v, los) > 0 && R < 600 && sp > len(tgt.flight.v) + 15 ? -0.6 : sp < 190 ? S.thr : 0.4;
    if (b.lock >= 1 && off < 35) {
      ai.lockT++;
      const W = WEAPONS[b.weapons[i.wpn]], inAir = room.missiles.filter(m => m.owner === b.id && m.target === tgt.id && !m.decoy && m.lost < 0.5).length;
      const good = W && (R > 700 || off < 12) && R < W.range * (W.type === 'IR' ? 0.75 : 0.8);
      const F = BOT_FIRE[room.settings.level], fair = tgt.bot || ((tgt.shotAt ?? -1e9) + F.gap * 60 < T && room.missiles.filter(m => m.target === tgt.id && !m.decoy && m.lost < 0.5).length < F.max);
      if (good && fair && ai.lockT > S.hold * 60 && inAir < (S.hold < 0.5 ? 2 : 1) && T >= b.nextFire) { i.fire = (i.fire + 1) & 255; ai.lockT = -60 * S.hold; }
    } else if (ai.lockT > 0) ai.lockT = 0;
  } else {
    if (!ai.way || Math.hypot(ai.way.x - s.p.x, ai.way.z - s.p.z) < 1500) { const a = Math.random() * 6.28, d = Math.random() * 9000; ai.way = { x: Math.cos(a) * d, z: Math.sin(a) * d }; }
    dir = norm({ x: ai.way.x - s.p.x, y: room.map.spawnAlt - s.p.y, z: ai.way.z - s.p.z });
  }
  if (Math.hypot(s.p.x, s.p.z) > PLAY_RADIUS - 500) dir = norm({ x: -s.p.x, y: 0, z: -s.p.z });

  // Havada çarpışmadan kaçın: en yakın geçiş mesafesini öngör
  for (const p of room.players.values()) {
    if (p === b || !p.alive) continue;
    const d = sub(p.flight.p, s.p), dv = sub(p.flight.v, s.v), tc = -dot(d, dv) / (dot(dv, dv) || 1);
    if (tc <= 0 || tc > 2 || len(d) > 1400) continue;
    const m = mad(d, dv, tc); if (len(m) > 55) continue;
    const away = len(m) > 4 ? mul(norm(m), -1) : mad(mul(r, ai.side), u, 0.6);
    dir = norm(mad(f, away, 0.9)); pullMax = 1; if (tc < 0.8) i.btn = 0;
  }

  // Araziye saygı: önündeki en yüksek noktanın üstünde kal
  const h = Math.max(room.field.ground(s.p.x, s.p.z), room.field.ground(s.p.x + s.v.x * 3, s.p.z + s.v.z * 3), room.field.ground(s.p.x + s.v.x * 7, s.p.z + s.v.z * 7));
  const clr = s.p.y - h; if (clr < 450) { const need = clamp((450 - clr) / 500, 0, 1.2) - 0.25; if (dir.y < need) dir = norm({ x: dir.x, y: need, z: dir.z }); }
  if (sp < 120 && dir.y > 0.05) { dir = norm({ x: dir.x, y: 0.02, z: dir.z }); thr = 1; }

  // Yönü çubuk komutuna çevir: taşıma vektörünü hedefe yatır ve çek
  const x = dot(dir, r), y = dot(dir, u), z = dot(dir, f), ang = Math.acos(clamp(z, -1, 1));
  const roll = Math.atan2(x, y), blend = clamp(ang / (6 * DEG), 0, 1), bank = Math.atan2(-r.y, u.y);
  i.roll = clamp(roll * 1.6 * blend - (1 - blend) * bank * 0.6, -1, 1);
  i.pitch = clamp((blend * Math.max(0, Math.cos(roll)) * ang * 3.2) + (1 - blend) * y * 9, -0.4, pullMax);
  i.yaw = clamp((1 - blend) * x * 14, -1, 1);
  i.thr = thr;
}

function pickTarget(room, b) {
  let best = -1, bs = 1e18; const s = b.flight, f = qFwd(s.q);
  for (const p of room.players.values()) {
    if (!p.alive || !room.enemy(b, p) || room.tick < p.safeUntil) continue;
    const d = sub(p.flight.p, s.p), R = len(d); let c = R * (1.5 - dot(d, f) / R);
    for (const q of room.players.values()) if (q.bot && q !== b && q.ai && q.ai.tgt === p.id) c += 2600; // aynı hedefe yığılma
    if (p.id === b.ai.tgt) c *= 0.75;
    if (c < bs) { bs = c; best = p.id; }
  }
  b.ai.tgt = best;
}
export { fullMask };
