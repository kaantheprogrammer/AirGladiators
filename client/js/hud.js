// Kokpit göstergesi (HUD): 2B kanvas.
import * as THREE from 'three';
import { WEAPONS } from '/shared/weapons.js';
import { AIRCRAFT, countWeapon } from '/shared/aircraft.js';
import { soundSpeed } from '/shared/flight.js';
import { PLAY_RADIUS } from '/shared/maps.js';
import { FLARE_WINDOW } from '/shared/missile.js';
import { LESSONS } from '/shared/rules.js';
import { coach } from './coach.js';

const C = { base: '#c9ffe0', dim: 'rgba(201,255,224,.78)', foe: '#ff7a59', friend: '#7cc7ff', warn: '#ff3b30', amber: '#ffc14d', lock: '#ff3b30' };
const MONO = '"Chivo Mono", ui-monospace, monospace', DISP = '"Saira Extra Condensed", "Arial Narrow", sans-serif', BODY = '"Saira Semi Condensed", "Segoe UI", sans-serif', T = Math.PI * 2;
const v = new THREE.Vector3();
export const km = m => m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(m / 10) * 10 + ' m';

export class Hud {
  constructor(canvas) { this.cv = canvas; this.x = canvas.getContext('2d'); this.feed = []; this.msgs = []; this.hitT = 0; }
  resize() { const d = Math.min(devicePixelRatio || 1, 2), w = innerWidth, h = innerHeight; if (this.w !== w || this.h !== h || this.d !== d) { this.w = w; this.h = h; this.d = d; this.cv.width = w * d; this.cv.height = h * d; } this.u = Math.max(0.78, Math.min(1.35, h / 900)); }
  clear() { this.x.setTransform(1, 0, 0, 1, 0, 0); this.x.clearRect(0, 0, this.cv.width, this.cv.height); }
  addFeed(f) { this.feed.unshift({ ...f, t: performance.now() }); this.feed.length = Math.min(this.feed.length, 6); }
  say(text, col = C.base, ms = 2200, size = 34) { this.msgs = this.msgs.filter(m => m.text !== text).slice(-2); this.msgs.push({ text, col, size, until: performance.now() + ms }); }
  text(s, x, y, size = 14, col = C.base, al = 'left', font = MONO, bold = false) { const c = this.x; c.font = `${bold ? 700 : 400} ${size * this.u}px ${font}`; c.textAlign = al; c.textBaseline = 'middle'; const ss = c.strokeStyle, lw = c.lineWidth; c.lineJoin = 'round'; c.strokeStyle = 'rgba(0,14,12,.62)'; c.lineWidth = 3.2; c.strokeText(s, x, y); c.lineWidth = lw; c.strokeStyle = ss; c.fillStyle = col; c.fillText(s, x, y); }
  line(...p) { const c = this.x; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); }
  project(p, cam) { v.set(p.x, p.y, p.z).applyMatrix4(cam.matrixWorldInverse); const back = v.z > -0.1; v.applyMatrix4(cam.projectionMatrix); let x = v.x, y = v.y; if (back) { x = -x; y = -y; } const on = !back && Math.abs(x) < 1 && Math.abs(y) < 1; return { x: (x * .5 + .5) * this.w, y: (-y * .5 + .5) * this.h, on, dx: x, dy: -y, back }; }

  draw(g) { // g: Game
    this.resize(); this.clear(); const c = this.x, { w, h, u, d } = this, now = performance.now(), me = g.self; c.setTransform(d, 0, 0, d, 0, 0); c.lineWidth = 1.6 * u; c.lineCap = 'round'; c.shadowColor = 'transparent';
    const cx = w / 2, cy = h / 2;
    if (me && me.alive && g.pred) this.flight(g, me, cx, cy, now); else this.dead(g, cx, now);
    this.top(g, cx, now); this.feedDraw(g, now);
    // Ortadaki mesajlar
    this.msgs = this.msgs.filter(m => m.until > now); this.msgs.forEach((m, i) => { c.globalAlpha = Math.min(1, (m.until - now) / 350); this.text(m.text, cx, h * (g.room?.lesson ? .335 : .27) + i * 40 * u, m.size, m.col, 'center', DISP, true); c.globalAlpha = 1; });
  }
  flight(g, me, cx, cy, now) {
    const c = this.x, { w, h, u } = this, s = g.pred, P = AIRCRAFT[me.fp], V = Math.hypot(s.v.x, s.v.y, s.v.z), snap = g.latest, blink = (now / 180 | 0) & 1;
    // Burun yönü (nişan artısı)
    const f = g.nose, bs = this.project({ x: me.p.x + f.x * 1500, y: me.p.y + f.y * 1500, z: me.p.z + f.z * 1500 }, g.cam); c.strokeStyle = C.base;
    if (bs.on) { c.beginPath(); c.arc(bs.x, bs.y, 3 * u, 0, T); c.moveTo(bs.x - 20 * u, bs.y); c.lineTo(bs.x - 8 * u, bs.y); c.moveTo(bs.x + 8 * u, bs.y); c.lineTo(bs.x + 20 * u, bs.y); c.moveTo(bs.x, bs.y - 14 * u); c.lineTo(bs.x, bs.y - 7 * u); c.stroke(); }
    this.targets(g, me, bs, now);
    // Hız ve irtifa
    const L = cx - Math.min(w * .27, 380 * u), R = cx + Math.min(w * .27, 380 * u), agl = me.p.y - g.ground(me.p.x, me.p.z);
    c.strokeStyle = C.dim; this.line(L + 44 * u, cy - 62 * u, L + 52 * u, cy - 62 * u, L + 52 * u, cy + 62 * u, L + 44 * u, cy + 62 * u); this.line(R - 44 * u, cy - 62 * u, R - 52 * u, cy - 62 * u, R - 52 * u, cy + 62 * u, R - 44 * u, cy + 62 * u);
    this.text(String(Math.round(V * 3.6)), L + 38 * u, cy, 27, s.stall ? C.warn : C.base, 'right', MONO, true); this.text('km/sa', L + 38 * u, cy + 23 * u, 11, C.dim, 'right'); this.text('M ' + (V / soundSpeed(s.p.y)).toFixed(2).replace('.', ','), L + 38 * u, cy - 40 * u, 13, C.dim, 'right'); this.text(s.g.toFixed(1).replace('.', ',') + ' G', L + 38 * u, cy + 46 * u, 14, s.g > 7.5 ? C.amber : C.dim, 'right');
    this.text(String(Math.round(s.p.y)), R - 38 * u, cy, 27, C.base, 'left', MONO, true); this.text('m', R - 38 * u, cy + 23 * u, 11, C.dim); this.text('Y ' + Math.round(agl), R - 38 * u, cy + 46 * u, 14, agl < 250 ? C.amber : C.dim); const vs = Math.round(s.v.y); this.text((vs >= 0 ? '▲ ' : '▼ ') + Math.abs(vs), R - 38 * u, cy - 40 * u, 13, C.dim);
    // Gaz
    const gx = L + 62 * u, gh = 124 * u, gy = cy + 62 * u; c.fillStyle = 'rgba(201,255,224,.16)'; c.fillRect(gx, gy - gh, 5 * u, gh); c.fillStyle = s.th > .82 ? C.amber : C.base; c.fillRect(gx, gy - gh * s.th, 5 * u, gh * s.th); if (s.th > .82) this.text('AB', gx + 2.5 * u, gy + 13 * u, 11, C.amber, 'center', MONO, true);
    // Pusula
    const hd = (Math.atan2(f.x, -f.z) * 180 / Math.PI + 360) % 360, ty = 62 * u, tw = 210 * u; c.save(); c.beginPath(); c.rect(cx - tw, ty - 24 * u, tw * 2, 40 * u); c.clip(); c.strokeStyle = C.dim;
    for (let a = Math.floor((hd - 40) / 5) * 5; a <= hd + 40; a += 5) { const x = cx + (a - hd) * 5.4 * u, m = ((a % 360) + 360) % 360, big = m % 15 === 0; this.line(x, ty + 10 * u, x, ty + (big ? 3 : 6) * u); if (big) this.text({ 0: 'K', 90: 'D', 180: 'G', 270: 'B' }[m] ?? String(m).padStart(3, '0'), x, ty - 8 * u, m % 90 ? 11 : 14, m % 90 ? C.dim : C.base, 'center', MONO, !(m % 90)); }
    c.restore(); c.fillStyle = C.base; c.beginPath(); c.moveTo(cx, ty + 12 * u); c.lineTo(cx - 5 * u, ty + 19 * u); c.lineTo(cx + 5 * u, ty + 19 * u); c.fill();
    // Kokpit görünümünde ufuk çizgisi
    if (g.view === 2) { c.strokeStyle = C.dim; for (let a = -60; a <= 60; a += 10) { const r = a * Math.PI / 180, hl = Math.hypot(f.x, f.z) || 1, ux = f.x / hl, uz = f.z / hl, q = o => this.project({ x: me.p.x + (ux * Math.cos(r) - uz * o) * 1000, y: me.p.y + Math.sin(r) * 1000, z: me.p.z + (uz * Math.cos(r) + ux * o) * 1000 }, g.cam); const k = a ? .09 : .22, A = q(-k), B = q(-k * .4), D = q(k * .4), E = q(k); if (A.back || E.back) continue; this.line(A.x, A.y, B.x, B.y); this.line(D.x, D.y, E.x, E.y); if (a) this.text(String(a), E.x + 14 * u, E.y, 11, C.dim, 'center'); } }
    this.weapons(g, me, snap, P); this.radar(g, me, now);
    // Gövde durumu
    const hp = me.hp / P.hp, bw = 190 * u, bx = cx - bw / 2, by = h - 34 * u; c.fillStyle = 'rgba(0,14,12,.45)'; c.fillRect(bx - 2, by - 2, bw + 4, 9 * u + 4); c.fillStyle = hp > .5 ? C.base : hp > .25 ? C.amber : C.warn; c.fillRect(bx, by, bw * hp, 9 * u); this.text('GÖVDE %' + Math.ceil(hp * 100), cx, by - 13 * u, 12, hp > .25 ? C.dim : C.warn, 'center'); this.text(g.assist ? 'KOLAY' : 'USTA', bx - 14 * u, by + 4 * u, 11, C.dim, 'right');
    // Uyarılar
    const threat = g.threats[0], wy = h * .70;
    if (threat) { if (blink) this.text('FÜZE', cx, wy, 38, C.warn, 'center', DISP, true); this.threatBar(threat, cx, wy + 27 * u); }
    for (const t of g.threats) { const q = this.project(t.p, g.cam), a = q.on ? Math.atan2(q.y - cy, q.x - cx) : Math.atan2(q.dy * h, q.dx * w), r = 150 * u; c.strokeStyle = C.warn; c.lineWidth = 5 * u; c.beginPath(); c.arc(cx, cy, r, a - .16, a + .16); c.stroke(); c.lineWidth = 1.6 * u; if (q.on) { c.beginPath(); c.moveTo(q.x, q.y - 9 * u); c.lineTo(q.x + 9 * u, q.y); c.lineTo(q.x, q.y + 9 * u); c.lineTo(q.x - 9 * u, q.y); c.closePath(); c.stroke(); } }
    this.coachDraw(g, cx, now);
    if (s.gc > 0) this.text('OTOMATİK KURTARMA', cx, h * .62, 24, C.amber, 'center', DISP, true); else if (s.stall && blink) this.text('STALL: HIZ KAZAN', cx, h * .62, 26, C.warn, 'center', DISP, true); else if (g.pullUp && blink) this.text('YÜKSEL', cx, h * .62, 32, C.warn, 'center', DISP, true);
    const r = Math.hypot(me.p.x, me.p.z); if (r > PLAY_RADIUS && !threat) this.text('SAVAŞ ALANININ DIŞINDASIN, GERİ DÖN', cx, h * .34, 22, C.amber, 'center', DISP, true);
    if (snap.resupply > 0) { this.text('İKMAL', cx, h * .57, 20, C.base, 'center', DISP, true); c.strokeStyle = C.base; c.strokeRect(cx - 70 * u, h * .59, 140 * u, 7 * u); c.fillStyle = C.base; c.fillRect(cx - 70 * u, h * .59, 140 * u * snap.resupply, 7 * u); }
    if (now - this.hitT < 260) { c.globalAlpha = 1 - (now - this.hitT) / 260; c.strokeStyle = this.hitBig ? C.amber : '#fff'; c.lineWidth = 2.6 * u; const q = bs.on ? bs : { x: cx, y: cy }; for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) this.line(q.x + a * 10 * u, q.y + b * 10 * u, q.x + a * 20 * u, q.y + b * 20 * u); c.globalAlpha = 1; c.lineWidth = 1.6 * u; }
  }
  // Füzenin çarpmasına kalan süre. Yeşil bölge: fişeğin en etkili olduğu an.
  threatBar(t, cx, y) {
    const c = this.x, { u } = this, W = 280 * u, H = 9 * u, x = cx - W / 2, max = 9, f = v => x + W * Math.min(1, v / max); c.fillStyle = 'rgba(0,14,12,.6)'; c.fillRect(x - 2, y - 2, W + 4, H + 4); c.fillStyle = 'rgba(255,59,48,.45)'; c.fillRect(x, y, W, H); c.fillStyle = '#4fe38a'; c.fillRect(x, y, f(FLARE_WINDOW) - x, H);
    c.fillStyle = '#fff'; c.fillRect(f(t.tti) - 2.5 * u, y - 5 * u, 5 * u, H + 10 * u); this.text(km(t.d), x + W + 12 * u, y + H / 2, 13, C.warn, 'left', MONO, true); this.text('FİŞEK', x - 10 * u, y + H / 2, 12, '#4fe38a', 'right', MONO, true);
  }
  coachDraw(g, cx, now) {
    const c = this.x, { h, u } = this, L = g.room.lesson; let y = h * .815;
    if (L) { const S = LESSONS[L.s], done = S.id === 'bitti'; this.text(done ? S.title : `${L.s + 1}/${LESSONS.length - 1}  ${S.title}`, cx, h * .145, 34, C.amber, 'center', DISP, true); this.panelText(S.text, cx, h * .145 + 36 * u, 18); if (!done) { if (S.goal > 1) for (let i = 0; i < S.goal; i++) { c.fillStyle = i < L.n ? '#4fe38a' : 'rgba(255,255,255,.28)'; c.fillRect(cx + (i - S.goal / 2) * 34 * u + 3 * u, h * .145 + 62 * u, 28 * u, 5 * u); } this.text('N: bu adımı atla', cx, h * .145 + 82 * u, 12, C.dim, 'center'); } }
    if (!g.tips && !L) return; const k = coach(g); if (!k) return; const col = { warn: '#ff6a5e', go: '#4fe38a', info: C.base }[k.tone], on = !k.hot || (now / 160 | 0) % 3 > 0;
    c.font = `600 ${21 * u}px ${BODY}`; const tw = c.measureText(k.text).width, kw = k.keys.map(q => { c.font = `600 ${19 * u}px ${BODY}`; return Math.max(34 * u, c.measureText(q).width + 22 * u); }), gap = 8 * u, W = tw + kw.reduce((a, b) => a + b + gap, 0) + (k.keys.length ? 6 * u : 0), H = 34 * u; let x = cx - W / 2;
    c.fillStyle = 'rgba(8,14,18,.66)'; c.beginPath(); c.roundRect(x - 14 * u, y - H / 2 - 8 * u, W + 28 * u, H + 16 * u + (k.bar !== undefined ? 8 * u : 0), 4 * u); c.fill();
    c.textBaseline = 'middle'; k.keys.forEach((q, i) => { c.fillStyle = on ? (k.hot ? col : '#eef3f5') : 'rgba(238,243,245,.45)'; c.beginPath(); c.roundRect(x, y - H / 2, kw[i], H, 4 * u); c.fill(); c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(x + 2 * u, y + H / 2 - 4 * u, kw[i] - 4 * u, 3 * u); c.font = `600 ${19 * u}px ${BODY}`; c.fillStyle = '#10171b'; c.textAlign = 'center'; c.fillText(q, x + kw[i] / 2, y - 1 * u); x += kw[i] + gap; });
    if (k.keys.length) x += 6 * u; c.font = `600 ${21 * u}px ${BODY}`; c.textAlign = 'left'; c.fillStyle = col; c.fillText(k.text, x, y); if (k.bar !== undefined) { const X = cx - W / 2; c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(X, y + H / 2 + 2 * u, W, 5 * u); c.fillStyle = col; c.fillRect(X, y + H / 2 + 2 * u, W * k.bar, 5 * u); }
  }
  panelText(s, x, y, size) { const c = this.x, u = this.u; c.font = `400 ${size * u}px ${BODY}`; const w = c.measureText(s).width; c.fillStyle = 'rgba(8,14,18,.6)'; c.beginPath(); c.roundRect(x - w / 2 - 12 * u, y - size * .85 * u, w + 24 * u, size * 1.7 * u, 4 * u); c.fill(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#eef3f5'; c.fillText(s, x, y); }
  targets(g, me, bs, now) {
    const c = this.x, { w, h, u } = this, W = WEAPONS[g.weapon], snap = g.latest;
    for (const p of g.planes.values()) {
      if (p === me || !p.alive) continue; const foe = g.isEnemy(p), sel = p.id === g.target, q = this.project(p.p, g.cam), D = g.distTo(p); if (!q.on) { if (sel) this.edgeArrow(q, C.foe, `${g.name(p.id)} ${km(D)}`); continue; }
      const col = foe ? C.foe : C.friend, s = Math.max(11 * u, Math.min(60, 9000 / D)) * (sel ? 1.25 : 1); c.strokeStyle = col; c.globalAlpha = sel ? 1 : Math.max(.45, 1 - D / 22000);
      if (sel) c.strokeRect(q.x - s, q.y - s, s * 2, s * 2); else if (foe) { const k = s * .5; for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) this.line(q.x + a * s, q.y + b * (s - k), q.x + a * s, q.y + b * s, q.x + a * (s - k), q.y + b * s); } else { c.beginPath(); c.arc(q.x, q.y, s * .55, 0, T); c.stroke(); }
      if (sel || D < 6000 || !foe) { this.text(g.name(p.id), q.x, q.y - s - 12 * u, sel ? 13 : 11, col, 'center'); this.text(km(D), q.x, q.y + s + 12 * u, sel ? 14 : 11, col, 'center'); }
      if (sel) { // sağlık ve kilit
        const hp = p.hp / AIRCRAFT[p.fp].hp; c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(q.x - s, q.y + s + 21 * u, s * 2, 3 * u); c.fillStyle = col; c.fillRect(q.x - s, q.y + s + 21 * u, s * 2 * hp, 3 * u);
        const lk = snap.lockTarget === p.id ? snap.lock : 0;
        if (lk > 0) { const r = (s * 1.3 + 26 * u * (1 - lk)); c.strokeStyle = lk >= 1 ? C.lock : C.amber; c.lineWidth = (lk >= 1 ? 3 : 2) * u; c.beginPath(); if (lk >= 1) { c.moveTo(q.x, q.y - r); c.lineTo(q.x + r, q.y); c.lineTo(q.x, q.y + r); c.lineTo(q.x - r, q.y); c.closePath(); } else c.arc(q.x, q.y, r, -Math.PI / 2, -Math.PI / 2 + T * lk); c.stroke(); c.lineWidth = 1.6 * u; if (lk >= 1) this.text('KİLİT', q.x, q.y - s - 36 * u, 22, C.lock, 'center', DISP, true); }
        else if (W && D > g.maxRange(p)) this.text('MENZİL DIŞI', q.x, q.y - s - 30 * u, 11, C.dim, 'center');
      }
      c.globalAlpha = 1;
    }
    // Top önleme noktası
    if (g.lead) { const q = this.project(g.lead, g.cam); if (q.on) { const near = bs.on && Math.hypot(q.x - bs.x, q.y - bs.y) < 26 * u; c.strokeStyle = near ? C.lock : C.amber; c.lineWidth = 2 * u; c.beginPath(); c.arc(q.x, q.y, 13 * u, 0, T); c.stroke(); c.fillStyle = c.strokeStyle; c.beginPath(); c.arc(q.x, q.y, 2.4 * u, 0, T); c.fill(); if (bs.on) { c.globalAlpha = .5; this.line(bs.x, bs.y, q.x, q.y); c.globalAlpha = 1; } c.lineWidth = 1.6 * u; if (near) this.text('ATEŞ', q.x + 20 * u, q.y, 15, C.lock, 'left', DISP, true); } }
    // Üsler
    if (g.room.settings.mode !== 'duel' && g.needSupply) for (const b of g.room.bases) { const q = this.project({ x: b.x, y: b.y + 120, z: b.z }, g.cam); if (!q.on) continue; const D = Math.hypot(b.x - me.p.x, b.z - me.p.z); c.strokeStyle = C.base; c.strokeRect(q.x - 5 * u, q.y - 5 * u, 10 * u, 10 * u); this.text('İKMAL ' + km(D), q.x, q.y - 16 * u, 11, C.base, 'center'); }
  }
  edgeArrow(q, col, label) { const { w, h, u } = this, c = this.x, a = Math.atan2(q.dy * h, q.dx * w), rx = w / 2 - 60 * u, ry = h / 2 - 90 * u, k = Math.min(rx / Math.abs(Math.cos(a) || 1e-6), ry / Math.abs(Math.sin(a) || 1e-6)), x = w / 2 + Math.cos(a) * k, y0 = h / 2 + Math.sin(a) * k, y = x < 250 * u ? Math.min(y0, h - 270 * u) : y0; c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = col; c.beginPath(); c.moveTo(15 * u, 0); c.lineTo(-8 * u, -9 * u); c.lineTo(-3 * u, 0); c.lineTo(-8 * u, 9 * u); c.fill(); c.restore(); this.text(label, x - Math.cos(a) * 36 * u, y - Math.sin(a) * 24 * u, 12, col, 'center'); }
  weapons(g, me, snap, P) {
    const { w, h, u } = this, c = this.x, x = w - 28 * u; let y = h - 34 * u;
    this.text(`FİŞEK ${snap.flares}`, x, y, 14, snap.flares > 2 ? C.base : C.amber, 'right', MONO); y -= 22 * u; this.text(`TOP ${snap.ammo}`, x, y, 14, snap.ammo > 60 ? C.base : C.amber, 'right', MONO); y -= 12 * u; c.strokeStyle = C.dim; this.line(x - 170 * u, y, x, y); y -= 18 * u;
    [...g.wlist].reverse().forEach((id) => { const n = countWeapon(me.fl, snap.mask, id), sel = id === g.weapon, col = n ? (sel ? C.base : C.dim) : 'rgba(255,122,89,.6)'; if (sel) { c.fillStyle = 'rgba(201,255,224,.13)'; c.fillRect(x - 176 * u, y - 13 * u, 182 * u, 26 * u); c.fillStyle = C.base; c.fillRect(x - 176 * u, y - 13 * u, 3 * u, 26 * u); } this.text(WEAPONS[id].short, x - 164 * u, y, sel ? 16 : 14, col, 'left', MONO, sel); this.text(String(n), x, y, sel ? 18 : 14, col, 'right', MONO, sel); y -= 27 * u; });
    if (!g.wlist.length) this.text('FÜZE YOK', x, y, 14, C.dim, 'right');
  }
  radar(g, me, now) {
    const { h, u } = this, c = this.x, r = 88 * u, x = 28 * u + r, y = h - 28 * u - r, range = 10000, f = g.nose, a = Math.atan2(f.x, -f.z), cs = Math.cos(a), sn = Math.sin(a), to = (X, Z) => { const dx = X - me.p.x, dz = Z - me.p.z; return [(dx * cs + dz * sn) / range * r, (-dx * sn + dz * cs) / range * r]; };
    c.fillStyle = 'rgba(0,18,14,.42)'; c.beginPath(); c.arc(x, y, r, 0, T); c.fill(); c.strokeStyle = 'rgba(201,255,224,.35)'; c.lineWidth = 1 * u; c.stroke(); c.beginPath(); c.arc(x, y, r / 2, 0, T); c.stroke(); this.line(x, y, x - r * .5, y - r * .866); this.line(x, y, x + r * .5, y - r * .866); this.text('10 km', x, y + r - 11 * u, 9, C.dim, 'center');
    c.fillStyle = C.base; c.beginPath(); c.moveTo(x, y - 6 * u); c.lineTo(x - 4.5 * u, y + 5 * u); c.lineTo(x + 4.5 * u, y + 5 * u); c.fill();
    const clampP = ([px, py]) => { const l = Math.hypot(px, py), k = l > r - 5 * u ? (r - 5 * u) / l : 1; return [x + px * k, y + py * k, k < 1]; };
    if (g.room.settings.mode !== 'duel') for (const b of g.room.bases) { const [bx, by, out] = clampP(to(b.x, b.z)); c.globalAlpha = out ? .4 : 1; c.strokeStyle = C.base; c.strokeRect(bx - 3.5 * u, by - 3.5 * u, 7 * u, 7 * u); c.globalAlpha = 1; }
    for (const p of g.planes.values()) { if (p === me || !p.alive) continue; const [bx, by, out] = clampP(to(p.p.x, p.p.z)), foe = g.isEnemy(p), n = Math.atan2(p.v.x, -p.v.z) - a, dy = p.p.y - me.p.y; c.globalAlpha = out ? .55 : 1; c.fillStyle = foe ? C.foe : C.friend; c.save(); c.translate(bx, by); c.rotate(n); c.beginPath(); c.moveTo(0, -5.5 * u); c.lineTo(-4 * u, 4 * u); c.lineTo(4 * u, 4 * u); c.fill(); c.restore(); if (p.id === g.target) { c.strokeStyle = c.fillStyle; c.beginPath(); c.arc(bx, by, 9 * u, 0, T); c.stroke(); } if (!out && Math.abs(dy) > 500) this.text(dy > 0 ? '+' : '−', bx + 9 * u, by - 4 * u, 11, c.fillStyle, 'center', MONO, true); c.globalAlpha = 1; }
    for (const m of g.missiles.values()) { const [bx, by, out] = clampP(to(m.p.x, m.p.z)); if (out) continue; c.fillStyle = m.target === g.me && (now / 120 | 0) & 1 ? '#fff' : m.target === g.me ? C.warn : C.amber; c.fillRect(bx - 1.6 * u, by - 1.6 * u, 3.2 * u, 3.2 * u); } c.lineWidth = 1.6 * u;
  }
  top(g, cx, now) {
    const { u } = this, R = g.room; if (!R) return; const left = Math.max(0, (R.endTick - g.serverTick) / 60), mm = `${left / 60 | 0}:${String(left % 60 | 0).padStart(2, '0')}`, y = 22 * u, me = R.players.find(p => p.id === g.me);
    if (R.lesson) return;
    if (R.settings.mode === 'team') { this.text(String(R.teamScore[0]), cx - 58 * u, y, 28, C.friend, 'right', DISP, true); this.text(String(R.teamScore[1]), cx + 58 * u, y, 28, '#ff6b6b', 'left', DISP, true); this.text(mm, cx, y, 17, C.base, 'center'); }
    else if (R.settings.mode === 'duel') { const o = R.players.find(p => p.id !== g.me); this.text(String(me?.rounds ?? 0), cx - 58 * u, y, 28, C.friend, 'right', DISP, true); this.text(String(o?.rounds ?? 0), cx + 58 * u, y, 28, C.foe, 'left', DISP, true); this.text(mm, cx, y, 17, C.base, 'center'); }
    else { const s = [...R.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths), i = s.findIndex(p => p.id === g.me); this.text(mm, cx, y, 17, C.base, 'center'); this.text(`${i + 1}. SIRA`, cx - 52 * u, y, 15, C.dim, 'right', DISP, true); this.text(`${me?.kills ?? 0} / ${R.settings.score}`, cx + 52 * u, y, 15, C.base, 'left', MONO, true); }
    if (R.state === 'countdown') { const n = Math.ceil((R.until - g.serverTick) / 60); if (n > 0) { this.text(String(n), cx, this.h * .40, 96, C.base, 'center', DISP, true); if (R.settings.mode === 'duel') this.text(`RAUND ${R.round}`, cx, this.h * .31, 26, C.amber, 'center', DISP, true); } }
  }
  feedDraw(g, now) { const { w, u } = this, c = this.x; let y = 26 * u; for (const f of this.feed) { const age = now - f.t; if (age > 7000) continue; c.globalAlpha = Math.min(1, (7000 - age) / 700); let x = w - 26 * u; c.font = `400 ${13 * u}px ${MONO}`; for (const [s, col] of [...f.parts].reverse()) { this.text(s, x, y, 13, col, 'right'); x -= c.measureText(s).width; } y += 21 * u; } c.globalAlpha = 1; }
  dead(g, cx, now) {
    const { h, u } = this, s = g.latest; if (!g.room || g.room.state !== 'playing' || !s) return;
    if (g.killedBy) this.text(g.killedBy, cx, h * .2, 26, C.foe, 'center', DISP, true);
    if (g.room.settings.mode === 'duel') this.text('Raund bitiyor', cx, h * .82, 16, C.dim, 'center'); else if (s.respawnAt > 0) { const t = Math.max(0, (s.respawnAt - g.serverTick) / 60); this.text(`Yeniden kalkış: ${Math.ceil(t)}`, cx, h * .8, 20, C.base, 'center', MONO, true); this.text('L: uçak ve mühimmat değiştir', cx, h * .8 + 28 * u, 13, C.dim, 'center'); }
  }
}
export { C as HUD_COLORS };
