// Uçuş koçu: o anda yapılacak tek şeyi seçer. HUD bunu tuş resmiyle birlikte gösterir.
import { WEAPONS } from '/shared/weapons.js';
import { FLARE_WINDOW } from '/shared/missile.js';
import { LESSONS } from '/shared/rules.js';
import { DEG } from '/shared/math.js';

// Dönüş: { keys, text, tone: 'warn'|'go'|'info', hot, bar } ya da null
export function coach(g) {
  const s = g.latest; if (!g.self?.alive || !g.pred || !s || g.room.state !== 'playing') return null;
  const id = g.room.lesson ? LESSONS[g.room.lesson.s].id : '', th = g.threats[0], up = g.input.invert ? 'W' : 'S', down = g.input.invert ? 'S' : 'W';
  if (th) {
    const turning = Math.abs(g.pred.g) > 4;
    if (s.flares < 1) return { keys: ['A', 'D'], text: 'Fişek bitti. Sert dön ve alçal', tone: 'warn' };
    if (g.wantFlare) return { keys: turning ? [] : ['A', 'D'], text: turning ? 'Fişek hazır, doğru anda atılacak' : 'Fişek hazır. Sert dön', tone: 'warn' };
    if (th.tti <= FLARE_WINDOW) return { keys: ['X'], text: 'Şimdi fişek at', tone: 'warn', hot: true };
    return { keys: ['A', 'D'], text: turning ? 'Dönmeye devam et, birazdan X' : 'Füze geliyor. Birini basılı tut, sert dön', tone: 'warn' };
  }
  if (id === 'don') return { keys: ['A', 'D'], text: 'Basılı tut', tone: 'info' };
  if (id === 'gaz') return { keys: ['Shift'], text: 'Basılı tut', tone: 'info' };
  if (id === 'kacis') return { keys: [], text: 'Hazır ol, arkandan füze gelecek', tone: 'info' };
  if (id === 'bitti') return null;
  const T = g.planes.get(g.target), W = WEAPONS[g.weapon], lock = s.lockTarget === g.target ? s.lock : 0;
  if (g.guiding) return { keys: [], text: 'Hedefi önünde tut, füzen onu takip ediyor', tone: 'info' };
  if (g.inbound && !g.wantFire && !g.gunReady) return { keys: [], text: 'Füzen yolda', tone: 'go' };
  if (g.lockedBy && !(lock >= 1)) return { keys: ['A', 'D'], text: `${g.name(g.lockedBy)} sana kilitleniyor. Yön değiştir`, tone: 'warn' };
  if (!T?.alive) return null;
  if (id !== 'top') {
    if (g.wantFire) return { keys: [], text: 'Kilit tamamlanınca füze atılacak', tone: 'go', bar: lock };
    if (lock >= 0.97) {
      if (g.advice === 'yakin' && s.ammo > 0) return g.gunReady ? { keys: ['Boşluk'], text: 'Ateş et', tone: 'go', hot: true } : { keys: ['Boşluk'], text: 'Füze için çok yakın. Turuncu halkaya nişan al', tone: 'info' };
      const a = g.aimAngles; if (g.advice === 'ortala' && a) return { keys: [Math.abs(a.h) > Math.abs(a.v) ? (a.h > 0 ? 'D' : 'A') : a.v > 0 ? up : down], text: 'Kilitlendi. Ortala, sonra F', tone: 'go', bar: 1 };
      return { keys: ['F'], text: 'Füze at', tone: 'go', hot: true };
    }
  }
  if (g.gunReady && s.ammo > 0) return { keys: ['Boşluk'], text: 'Ateş et', tone: 'go', hot: true };
  if (!W && !s.ammo) return { keys: [], text: 'Mühimmat bitti. İKMAL karesine uç, üstünden alçak geç', tone: 'info' };
  if (Math.hypot(g.pred.v.x, g.pred.v.y, g.pred.v.z) < 145 && g.pred.th < 0.85) return { keys: ['Shift'], text: 'Yavaşladın, hızlan', tone: 'info' };
  // Hedefe yönlendir
  const a = g.aimAngles; if (a) {
    if (Math.abs(a.h) > 22 * DEG) return { keys: [a.h > 0 ? 'D' : 'A'], text: a.h > 0 ? 'Hedef sağında' : 'Hedef solunda', tone: 'info' };
    if (Math.abs(a.v) > 12 * DEG) return { keys: [a.v > 0 ? up : down], text: a.v > 0 ? 'Hedef yukarıda' : 'Hedef aşağıda', tone: 'info' };
  }
  if (id === 'top' || (!g.hasMissile && s.ammo > 0)) return g.lead ? { keys: ['Boşluk'], text: 'Nişanı turuncu halkaya getir', tone: 'info' } : { keys: ['Shift'], text: 'Top için yaklaş', tone: 'info' };
  if (!g.hasMissile) return { keys: [], text: 'Mühimmat bitti. İKMAL karesine uç, üstünden alçak geç', tone: 'info' };
  if (lock > 0.02) return { keys: [], text: 'Hedefi önünde tut, kilitleniyor', tone: 'go', bar: lock };
  if (g.problem === 'uzak') return { keys: ['Shift'], text: 'Hedef uzak, yaklaş', tone: 'info' };
  if (g.problem === 'arazi') return { keys: [up], text: 'Araya dağ giriyor, yüksel', tone: 'info' };
  return null;
}
