// Hedef ve silah seçimi: oyuncunun baktığı düşmanı ve o mesafeye uygun füzeyi kendiliğinden seçer.
import { clamp, dot, sub, len, DEG } from './math.js';
import { WEAPONS } from './weapons.js';
import { AIRCRAFT, countWeapon } from './aircraft.js';
import { lockRange } from './missile.js';

// Burunla hedef arasındaki açı (radyan) ve mesafe
export function aspect(p, nose, q) { const d = sub(q, p), R = len(d) || 1; return { R, u: { x: d.x / R, y: d.y / R, z: d.z / R }, a: Math.acos(clamp(dot(d, nose) / R, -1, 1)) }; }
export const targetScore = (p, nose, q) => { const s = aspect(p, nose, q); return s.a * 6000 + s.R; };

// foes: [{id, p}] · cur: seçili id · held: kilit ilerlemesi (0..1). Yeni hedef açık farkla daha iyiyse ona geçer.
export function chooseTarget(p, nose, foes, cur, held = 0) {
  let best = null, bs = Infinity, cs = Infinity;
  for (const f of foes) { const s = targetScore(p, nose, f.p); if (s < bs) { bs = s; best = f; } if (f.id === cur) cs = s; }
  if (!best) return 255;
  return cs < Infinity && bs > cs * (held > 0.3 ? 0.4 : 0.72) ? cur : best.id;
}

// T: {p, v, fp}. Menzile giren en kısa menzilli füze; hiçbiri yetişmiyorsa en uzun menzilli olan.
export function chooseWeapon(list, loadout, mask, p, T, cur) {
  const have = list.filter(w => countWeapon(loadout, mask, w)); if (!have.length) return cur;
  if (!T) return have.includes(cur) ? cur : have[0];
  const d = sub(T.p, p), R = len(d) || 1, u = { x: d.x / R, y: d.y / R, z: d.z / R }, range = w => lockRange(w, AIRCRAFT[T.fp].stealth, T.v, u);
  // Titremeyi önle: seçili füze menzildeyken, kısa menzilliye ancak rahatça yetişince geç
  for (const w of have) if (R < range(w) * (w === cur ? 1 : 0.88)) return w;
  return have.includes(cur) && R < range(cur) * 1.1 ? cur : have.reduce((a, b) => range(a) > range(b) ? a : b);
}

// Kilit neden olmuyor? Arayüz bunu oyuncuya söyler.
export function lockProblem(w, p, nose, T, clear) {
  if (!w) return 'silah'; if (!T) return 'hedef';
  const s = aspect(p, nose, T.p);
  if (s.a > WEAPONS[w].cone * DEG) return 'aci';
  if (s.R > lockRange(w, AIRCRAFT[T.fp].stealth, T.v, s.u)) return 'uzak';
  return clear ? '' : 'arazi';
}

// Kilit varken atış iyi mi? Çok yakından ya da koninin kenarından atılan füze çoğunlukla dönemeyip ıskalar.
export function shotAdvice(w, p, nose, T) {
  const W = WEAPONS[w], s = aspect(p, nose, T.p);
  if (s.R < W.range * (W.type === 'IR' ? 0.24 : 0.12)) return 'yakin';
  return s.a > W.cone * 0.45 * DEG ? 'ortala' : '';
}
