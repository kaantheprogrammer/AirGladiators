// Uçuş modeli. Sunucu da istemci tahmini de AYNI fonksiyonu çalıştırır; yan etkisi yoktur, yalnızca s'yi günceller.
import { clamp, sat, len, smoothstep, wrapPi, qRight, qUp, qFwd, qIntegrate, DEG } from './math.js';
import { PLAY_RADIUS, CEILING } from './maps.js';

export const TICK = 60, DT = 1 / TICK;
export const G = 9.81;
export const TURN = 1.4;        // dönüş oranı çarpanı (oynanabilirlik)
export const CRUISE = 0.55;     // gaz bırakılınca dönülen seyir ayarı
export const AB = 0.82;         // bu eşiğin üstü art yakıcı

export function newFlight(pos, q, speed) {
  const f = qFwd(q);
  return { p: { ...pos }, q: { ...q }, v: { x: f.x * speed, y: f.y * speed, z: f.z * speed }, wp: 0, wr: 0, wy: 0, th: CRUISE, sp: 0, sr: 0, sy: 0, gc: 0, g: 1, stall: false };
}
export const copyFlight = s => ({ ...s, p: { ...s.p }, q: { ...s.q }, v: { ...s.v } });

const thrustCurve = t => t < CRUISE ? 0.04 + (t / CRUISE) * 0.27 : t < AB ? 0.31 + (t - CRUISE) / (AB - CRUISE) * 0.31 : 0.62 + (t - AB) / (1 - AB) * 0.38;
export const airDensity = y => Math.exp(-Math.max(0, y) / 9500);
export const soundSpeed = y => Math.max(295, 340 - 0.0041 * y);

// inp: { pitch, roll, yaw, thr: -1..1, assist: bool, gcas: bool }   (pitch + = burun yukarı, roll + = sağa)
export function stepFlight(s, inp, sp, dt, ground) {
  let ix = inp.roll, iy = inp.pitch, iyaw = inp.yaw, assist = inp.assist;
  const p = s.p, r = qRight(s.q), u = qUp(s.q), f = qFwd(s.q);

  // Savaş alanı sınırı: dışarı çıkan uçağı otomatik geri döndür
  const R = Math.hypot(p.x, p.z);
  if (R > PLAY_RADIUS + 1500) {
    const cx = -p.x / R, cz = -p.z / R, fl = Math.hypot(f.x, f.z) || 1, d = (f.x * cx + f.z * cz) / fl;
    if (d < 0.8) { ix = f.x * cz - f.z * cx > 0 ? 1 : -1; iy = clamp(-f.y * 2, -1, 1); iyaw = 0; assist = true; }
  }

  // Klavye için yumuşatılmış çubuk
  const ramp = (c, t, up, dn) => { const k = (Math.abs(t) > Math.abs(c) && t * c >= 0 ? up : dn) * dt; return c + clamp(t - c, -k, k); };
  s.sp = ramp(s.sp, iy, 4.2, 7); s.sr = ramp(s.sr, ix, 4.6, 8); s.sy = ramp(s.sy, iyaw, 4, 7);
  // Kolay uçuşta gaza dokunulmazsa hız kendiliğinden korunur; yavaşlayan uçak dönemez
  const hold = inp.assist && inp.thr === 0 ? (AB - 0.02 - CRUISE) * sat((225 - len(s.v)) / 45) : 0;
  const tt = inp.thr >= 0 ? CRUISE + (1 - CRUISE) * inp.thr + hold : CRUISE * (1 + inp.thr);
  s.th += clamp(tt - s.th, -1.1 * dt, 0.95 * dt);

  let V = Math.hypot(s.v.x, s.v.y, s.v.z) || 1;
  const vx = s.v.x / V, vy = s.v.y / V, vz = s.v.z / V;
  const rho = airDensity(p.y), nl = rho * V * V / (sp.stall * sp.stall);
  const lift = sat(nl);
  let wMax = TURN * G * Math.min(sp.g, nl) / Math.max(V, 45);
  wMax = Math.max(wMax, 0.1) + sp.tvc * 0.42 * (1 - smoothstep(sp.stall * 1.5, sp.stall * 3.4, V)) * sat(s.th * 1.4);
  const rollMax = sp.roll * Math.sqrt(sat(nl / 3.2)) + sp.tvc * 0.35;

  const cosP = Math.sqrt(Math.max(1e-6, 1 - f.y * f.y)), bank = Math.atan2(-r.y, u.y);
  let x = s.sr, y = s.sp, pitch, rollRate, level = 0;

  // Otomatik yer çarpışması önleme (gerçek F-16'daki Auto-GCAS gibi)
  if (s.gc > 0) s.gc = Math.max(0, s.gc - dt);
  if ((assist || inp.gcas) && ground) {
    const tr = 0.25 + Math.abs(bank) / Math.max(rollMax, 0.6), w = Math.min(wMax, 0.55) * 0.8, g0 = Math.asin(clamp(vy, -1, 1));
    if (p.y < 9000) for (let t = 0.7; t < 6; t += 0.85) {
      const a = Math.min(t, tr), b = Math.max(0, t - tr), g1 = Math.min(g0 + w * b, 1.1);
      const yy = p.y + V * (vy * a + (b > 0 ? (Math.cos(g0) - Math.cos(g1)) / w : 0));
      if (yy < ground(p.x + s.v.x * t, p.z + s.v.z * t) + 24 + V * 0.05) { s.gc = 0.35; break; }
    }
  }
  if (s.gc > 0) { assist = true; x *= 0.25; y = 1; }

  if (assist) {
    // Yön tabanlı kontrol: A/D yatay, W/S dikey. Uçak gereken yatışı kendi yapar.
    let w = smoothstep(0.2, 0.5, cosP);
    if (s.gc <= 0 && u.y < 0 && y > 0.2 && Math.abs(x) < 0.35) w = 0; // takla sırasında düzeltme yapma
    const ax = Math.abs(x), ly = y > 0 ? y : 0.6 * y * Math.min(1, 1.6 * ax);
    const err = wrapPi(Math.atan2(x, ly + 0.05 + 0.3 * (1 - ax) * (1 - ax)) - bank);
    const al = Math.max(0, Math.cos(err)), pull = Math.min(1, Math.hypot(x, ly)) * al * al;
    const pA = pull + Math.min(0, y) * (1 - Math.min(1, ax * 1.6)) * 0.45;
    pitch = (y > 0 ? y : y * 0.45) * (1 - w) + pA * w;
    rollRate = x * rollMax * (1 - w) + clamp(err * 4.5, -rollMax, rollMax) * w;
    // Dikey girdi yokken tırmanış açısını koru; ufka yakınsa yavaşça düzle
    const want = -s.wp * u.y / cosP * sat(1 - Math.abs(y) * 4);
    level = clamp(want, -0.5 * wMax, 0.5 * wMax) * w;
    if (ax < 0.02 && Math.abs(y) < 0.02 && Math.abs(f.y) < 0.24) level += clamp(-f.y * 0.9, -0.12, 0.12) * w;
  } else {
    pitch = y > 0 ? y : y * 0.5;
    rollRate = x * rollMax;
    level = -0.45 * G / Math.max(V, 60) * clamp(1 - u.y, 0, 1) * cosP * (1 - Math.min(1, Math.abs(pitch)) * 0.6);
  }

  const k = (t) => 1 - Math.exp(-dt / t);
  s.wp += (pitch * wMax - s.wp) * k(0.13);
  s.wr += (rollRate - s.wr) * k(0.09);
  s.wy += (s.sy * 0.2 * (0.35 + 0.65 * lift) - s.wy) * k(0.2);
  s.stall = nl < 1.25;

  // Dünya ekseninde toplam açısal hız
  let ox = r.x * s.wp + f.x * s.wr - u.x * s.wy, oy = r.y * s.wp + f.y * s.wr - u.y * s.wy, oz = r.z * s.wp + f.z * s.wr - u.z * s.wy;
  // f × Y ekseni burnu yukarı kaldırır
  let lvl = level / cosP;
  if (nl < 1.25) lvl -= 0.55 * (1.25 - nl) * (1 - sp.tvc * 0.6);
  if (p.y > CEILING) lvl -= clamp((p.y - CEILING) / 900, 0, 0.6) * (f.y > -0.1 ? 1 : 0);
  ox += -f.z * lvl; oz += f.x * lvl;
  s.q = qIntegrate(s.q, ox * dt, oy * dt, oz * dt);

  // Hız vektörü burnu gecikmeyle izler (hücum açısı)
  const n = s.wp * V / (TURN * G), nf = qFwd(s.q);
  const a = k(0.16 + 0.22 * (1 - sat(nl / 9))) * (0.15 + 0.85 * lift);
  let dx = vx + (nf.x - vx) * a, dy = vy + (nf.y - vy) * a, dz = vz + (nf.z - vz) * a;
  const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;

  const rv = rho * V * V, k0 = sp.thrust / (sp.vmax * sp.vmax * 1.25), mach = V / soundSpeed(p.y), brake = Math.max(0, -inp.thr);
  const drag = k0 * rv * (1 + 0.25 * smoothstep(0.93, 1.08, mach)) + 8200 * sp.bleed * n * n / Math.max(rv, 2500) + brake * (k0 * rv * 1.5 + 5);
  V = Math.max(20, V + (sp.thrust * thrustCurve(s.th) * Math.pow(rho, 0.7) - drag - G * dy) * dt);
  s.v.x = dx * V; s.v.y = dy * V; s.v.z = dz * V;
  // Taşıma yetmezse yer çekimi uçağı aşağı çeker
  const sink = (1 - lift) * G * dt;
  s.v.x += sink * dx * dy; s.v.y -= sink * (1 - dy * dy); s.v.z += sink * dz * dy;
  p.x += s.v.x * dt; p.y += s.v.y * dt; p.z += s.v.z * dt;
  s.g = n + u.y;
  return s;
}
export { DEG };
