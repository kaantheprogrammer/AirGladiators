import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseTarget, chooseWeapon, lockProblem, shotAdvice } from '../shared/targeting.js';
import { newMissile, stepMissile, decoyChance, seekerSees, timeToImpact, FLARE_WINDOW } from '../shared/missile.js';
import { newFlight, stepFlight, DT } from '../shared/flight.js';
import { AIRCRAFT, flightSpec, fullMask } from '../shared/aircraft.js';
import { WEAPONS } from '../shared/weapons.js';

const O = { x: 0, y: 3000, z: 0 }, N = { x: 0, y: 0, z: -1 }, at = (x, z, y = 3000) => ({ x, y, z });
test('bakılan düşman hedef olur, benzer iki hedef arasında gidip gelmez', () => {
  const near = { id: 1, p: at(3000, 0) }, ahead = { id: 2, p: at(100, -4000) };
  assert.equal(chooseTarget(O, N, [near, ahead], 255), 2);
  assert.equal(chooseTarget(O, N, [near, ahead], 1), 2);
  const a = { id: 3, p: at(200, -4000) }, b = { id: 4, p: at(-150, -4000) };
  assert.equal(chooseTarget(O, N, [a, b], 3), 3); assert.equal(chooseTarget(O, N, [a, b], 4), 4); assert.equal(chooseTarget(O, N, [], 4), 255);
});
test('mesafeye uygun füze seçilir', () => {
  const l = AIRCRAFT.f16.default, m = fullMask(l), list = [...new Set(l)], T = R => ({ p: at(0, -R), v: at(0, -250, 0), fp: 'f15' });
  const w = (R, cur, mask = m) => chooseWeapon(list.slice().sort((a, b) => WEAPONS[a].range - WEAPONS[b].range), l, mask, O, T(R), cur);
  assert.equal(WEAPONS[w(2000, 'gokdogan')].type, 'IR'); assert.equal(w(9000, 'bozdogan'), 'gokdogan'); assert.equal(w(9000, 'bozdogan', 0), 'bozdogan');
});
test('kilit neden olmuyor sorusunun yanıtı', () => {
  const T = p => ({ p, v: at(0, -250, 0), fp: 'f15' });
  assert.equal(lockProblem(null, O, N, T(at(0, -2000)), true), 'silah'); assert.equal(lockProblem('aim9x', O, N, null, true), 'hedef'); assert.equal(lockProblem('aim9x', O, N, T(at(3000, 0)), true), 'aci');
  assert.equal(lockProblem('aim9x', O, N, T(at(0, -30000)), true), 'uzak'); assert.equal(lockProblem('aim9x', O, N, T(at(0, -2000)), false), 'arazi'); assert.equal(lockProblem('aim9x', O, N, T(at(0, -2000)), true), '');
});
// Tek füzeye karşı uçuş: dönüş ve doğru anda fişek
function escape(w, d, aspect, turn, flares, n = 160) {
  let hit = 0; for (let k = 0; k < n; k++) {
    const T = newFlight(at(0, 0), { x: 0, y: 0, z: 0, w: 1 }, 250), l = AIRCRAFT.f16.default, sp = flightSpec('f16', l, fullMask(l)), a = aspect * Math.PI / 180, D = { x: -Math.sin(a), y: 0, z: -Math.cos(a) };
    const m = newMissile(1, w, 0, 1, at(-D.x * d, -D.z * d), { x: D.x * 250, y: 0, z: D.z * 250 }, D); let left = flares, next = 0, lost = 0, fooled = false;
    for (let i = 0; i < 1500; i++) { const t = i * DT, on = t > 1.2; stepFlight(T, { pitch: 0, roll: on && turn ? 1 : 0, yaw: 0, thr: 1, assist: true, gcas: false }, sp, DT, () => 0);
      if (on && left && t >= next && timeToImpact(m.p, m.v, T.p, T.v) < FLARE_WINDOW * 0.8) { left--; next = t + 0.7; if (Math.random() < decoyChance(m, T)) { fooled = true; break; } }
      lost = seekerSees(m, T.p) || m.t < 0.6 ? 0 : lost + DT; const s = stepMissile(m, lost > 0.9 ? null : T, DT, () => 0); if (s === 'hit') hit++; if (s !== 'fly') break; }
  } return hit / n;
}
test('füzeden kaçılabilir: dönüş + zamanında fişek çoğu zaman kurtarır, hiçbir şey yapmamak kurtarmaz', () => {
  for (const [w, d] of [['bozdogan', 2500], ['gokdogan', 6000]]) for (const as of [0, 90, 180]) {
    assert.equal(escape(w, d, as, false, 0, 1), 1, w + as); const two = escape(w, d, as, true, 2); assert.ok(two < 0.25, `${w} ${as}° dönüş+2 fişek isabet ${two}`);
  }
});
test('erken atılan fişek zamanında atılandan zayıftır', () => {
  const T = { p: at(0, 0), v: at(0, -250, 0), g: 6 }, far = newMissile(1, 'aim9x', 0, 1, at(0, 4500), at(0, -700, 0), N), near = newMissile(2, 'aim9x', 0, 1, at(0, 1000), at(0, -700, 0), N);
  assert.ok(decoyChance(near, T) > decoyChance(far, T) + 0.3);
});

test('atış tavsiyesi: çok yakında ve koninin kenarında ateş önerilmez', () => {
  const T = p => ({ p });
  assert.equal(shotAdvice('aim9x', O, N, T(at(0, -2500))), ''); assert.equal(shotAdvice('aim9x', O, N, T(at(0, -700))), 'yakin');
  assert.equal(shotAdvice('aim9x', O, N, T(at(1500, -2600))), 'ortala'); assert.equal(shotAdvice('aim120c', O, N, T(at(0, -6000))), '');
});
