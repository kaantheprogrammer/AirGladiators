// Füze uçuşu ve güdümü (yalnızca sunucu çalıştırır; testler de kullanır).
import { DEG, clamp, sat, len, sub, dot, cross, norm, dist } from './math.js';
import { airDensity, G } from './flight.js';
import { WEAPONS } from './weapons.js';

export const FUSE = 9;   // yakınlık tapası (m)
export const AGILITY = { IR: 0.45, ARH: 0.42, SARH: 0.42 }; // füzenin kâğıt üzerindeki g'sinin ne kadarını kullanabildiği
export const FLARE_WINDOW = 3.4; // s: çarpmaya bu kadar kala atılan fişek en etkilidir

export function newMissile(id, w, owner, target, p, v, dir) {
  return { id, w, owner, target, p: { ...p }, v: { ...v }, d: { ...dir }, t: 0, lost: 0, decoy: null, best: 1e9 };
}

// aim: güdülen nokta {p, v} veya null. Dönüş: 'fly' | 'hit' | 'end'
export function stepMissile(m, aim, dt, ground) {
  const W = WEAPONS[m.w], tv = 1 - sat((m.t - 1.1) / 1.2), agi = (m.agi ?? 1) * (AGILITY[W.type] + (W.type === 'IR' ? 0.75 : 0.3) * tv); // motor yanarken itki yönlendirmesi sert döndürür
  m.t += dt;
  let V = len(m.v), d = norm(m.v);
  const rho = airDensity(m.p.y);

  if (aim && m.t > 0.35) {
    const r = sub(aim.p, m.p), R = len(r) || 1, vr = sub(aim.v, m.v);
    // Oransal seyrüsefer: görüş hattı dönüş hızının 4 katı kadar dön
    const los = cross(r, vr), k = 4.2 / (R * R);
    let w = { x: los.x * k, y: los.y * k, z: los.z * k };
    const u = { x: r.x / R, y: r.y / R, z: r.z / R };
    // Fırlatmadan hemen sonra burnu hedefe çevir
    if (dot(u, d) < 0.9) { const c = cross(d, u); w = { x: w.x + c.x * 1.5, y: w.y + c.y * 1.5, z: w.z + c.z * 1.5 }; }
    const wm = len(w), max = W.g * agi * G * sat(rho * V * V / 220000) / Math.max(V, 200) * sat((m.t - 0.3) * 3);
    const s = wm > max ? max / wm : 1, a = cross({ x: w.x * s, y: w.y * s, z: w.z * s }, d);
    d = norm({ x: d.x + a.x * dt, y: d.y + a.y * dt, z: d.z + a.z * dt });
    const turn = Math.min(wm, max) * V / G;
    V -= (turn * turn * 0.016) * dt;
  }
  if (m.t > 0.15) {
    if (m.t < W.burn) V += (W.vmax - 250) / Math.min(W.burn, 4) * sat((W.vmax * 1.04 - V) / 120) * dt;
    else V -= (rho * V * V * 0.000115 + G * d.y) * dt;
  }
  V = Math.max(V, 60);
  m.v = { x: d.x * V, y: d.y * V, z: d.z * V }; m.d = d;
  const px = m.p.x, py = m.p.y, pz = m.p.z;
  m.p.x += m.v.x * dt; m.p.y += m.v.y * dt; m.p.z += m.v.z * dt;

  if (aim) {
    // Adım boyunca en yakın geçiş mesafesi
    const rx = aim.p.x - px, ry = aim.p.y - py, rz = aim.p.z - pz;
    const wx = (m.v.x - aim.v.x), wy = (m.v.y - aim.v.y), wz = (m.v.z - aim.v.z), ww = wx * wx + wy * wy + wz * wz || 1;
    const tc = clamp((rx * wx + ry * wy + rz * wz) / ww, 0, dt), miss = Math.hypot(rx - wx * tc, ry - wy * tc, rz - wz * tc);
    m.best = Math.min(m.best, miss);
    if (m.t > 0.4 && miss < FUSE) { m.miss = miss; return 'hit'; }
  }
  if (m.t > W.life || (m.t > W.burn + 1 && V < 260) || m.p.y > 20000) return 'end';
  if (ground && m.p.y < ground(m.p.x, m.p.z)) return 'end';
  return 'fly';
}

// Arayıcı başlık hedefi hâlâ görüyor mu? (gimbal sınırı)
export function seekerSees(m, tp) { return dot(m.d, norm(sub(tp, m.p))) > Math.cos((WEAPONS[m.w].type === 'IR' ? 75 : 65) * DEG); }

// Çarpmaya kalan süre (s). Sunucu da arayüz de aynı hesabı kullanır.
export function timeToImpact(mp, mv, tp, tv) {
  const d = sub(tp, mp), R = len(d) || 1, c = ((mv.x - tv.x) * d.x + (mv.y - tv.y) * d.y + (mv.z - tv.z) * d.z) / R;
  return R / Math.max(c, 90);
}

// Bir fişek/çaf salvosunun bu füzeyi kandırma olasılığı. Zamanlama ve sert dönüş belirler.
export function decoyChance(m, target) {
  const W = WEAPONS[m.w], t = timeToImpact(m.p, m.v, target.p, target.v), u = norm(sub(target.p, m.p));
  if (dist(target.p, m.p) < 45) return 0;
  const time = t < FLARE_WINDOW ? 1 : sat(1 - (t - FLARE_WINDOW) / 4) * 0.6;       // erken atılan fişek boşa gider
  const turn = sat((Math.abs(target.g ?? 1) - 2.5) / 3.5);                         // sert dönüş
  const beam = 1 - sat(Math.abs(dot(norm(target.v), u)) / 0.5);                     // füzeye yan durmak radarı şaşırtır
  const base = 0.50 + (0.7 - W.resist) * 1.2 + 0.30 * turn + (W.type === 'IR' ? 0.05 : 0.15) * beam;
  return clamp(base * time * (m.agi < 0.8 ? 1.2 : 1), 0, 0.96);
}

// Kilit koşulları. s/t: {p,q?,v}, fwd: atıcının burun yönü. Menzil hedefe ve silaha göre değişir.
export function lockRange(w, stealth, tv, losDir) {
  const W = WEAPONS[w];
  if (W.type === 'IR') return W.range * (0.62 + 0.38 * sat(0.5 + dot(norm(tv), losDir) * 0.8)); // arkadan daha uzak
  return W.range * stealth;
}
