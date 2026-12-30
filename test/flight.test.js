import test from 'node:test';
import assert from 'node:assert/strict';
import { newFlight, stepFlight, copyFlight, DT } from '../shared/flight.js';
import { AIRCRAFT, AIRCRAFT_IDS, flightSpec, fullMask } from '../shared/aircraft.js';
import { qLook, qFwd, qUp, qRight, DEG } from '../shared/math.js';

const flat = () => 0;
const idle = { pitch: 0, roll: 0, yaw: 0, thr: 0, assist: true, gcas: false };
const spec = id => flightSpec(id, AIRCRAFT[id].default, fullMask(AIRCRAFT[id].default));
const start = (y = 2500, v = 250) => newFlight({ x: 0, y, z: 0 }, qLook(0, -1), v);
const run = (s, inp, sp, sec, g = flat) => { for (let i = 0; i < sec * 60; i++) stepFlight(s, inp, sp, DT, g); return s; };
const speed = s => Math.hypot(s.v.x, s.v.y, s.v.z);
const hdg = s => Math.atan2(qFwd(s.q).x, -qFwd(s.q).z) / DEG;

test('girdi yokken düz uçar ve seyir hızında dengelenir', () => {
  for (const id of AIRCRAFT_IDS) {
    const s = run(start(), idle, spec(id), 40);
    assert.ok(Math.abs(s.p.y - 2500) < 150, `${id} irtifa ${s.p.y}`);
    assert.ok(speed(s) > 200 && speed(s) < 330, `${id} hız ${speed(s)}`);
  }
});
test('art yakıcı hızlandırır, hava freni yavaşlatır', () => {
  const sp = spec('f16'), a = run(start(), { ...idle, thr: 1 }, sp, 40), b = run(start(), { ...idle, thr: -1 }, sp, 10);
  assert.ok(speed(a) > 360, 'AB ' + speed(a)); assert.ok(speed(b) < 170, 'fren ' + speed(b));
});
test('yardımlı modda D sağa, A sola döner ve irtifa korunur', () => {
  for (const id of AIRCRAFT_IDS) for (const roll of [1, -1]) {
    const s = run(start(), { ...idle, roll, thr: 1 }, spec(id), 4);
    assert.ok(hdg(s) * roll > 50, `${id} yön ${hdg(s)}`);
    assert.ok(Math.abs(s.p.y - 2500) < 130, `${id} irtifa ${s.p.y}`);
  }
});
test('yardımlı modda bırakınca kanatlar düzelir', () => {
  const s = run(start(), { ...idle, roll: 1 }, spec('f15'), 3); run(s, idle, spec('f15'), 2.5);
  assert.ok(qUp(s.q).y > 0.97, 'yatış ' + qUp(s.q).y);
});
test('S basılı tutulunca tam takla atar', () => {
  const s = start(4000, 300), sp = spec('f16'); let inv = false, back = false;
  for (let i = 0; i < 60 * 20 && !back; i++) { stepFlight(s, { ...idle, pitch: 1, thr: 1 }, sp, DT, flat); if (qUp(s.q).y < -0.9) inv = true; if (inv && qUp(s.q).y > 0.9) back = true; }
  assert.ok(inv && back); assert.ok(Math.abs(qRight(s.q).y) < 0.3);
});
test('Auto-GCAS yere dalan uçağı kurtarır', () => {
  for (const id of AIRCRAFT_IDS) for (const thr of [0, 1]) {
    const s = start(3000, 280), sp = spec(id); let low = 1e9;
    for (let i = 0; i < 60 * 40; i++) { stepFlight(s, { ...idle, pitch: -1, roll: i % 300 < 60 ? 1 : 0, thr }, sp, DT, flat); low = Math.min(low, s.p.y); }
    assert.ok(low > 3, `${id} en alçak ${low}`);
  }
});
test('sert dönüş enerji harcar; hız düşünce stall olur ama toparlanır', () => {
  const sp = spec('f16'), s = run(start(3000, 260), { ...idle, assist: false, pitch: 1, roll: 0 }, sp, 1.5);
  assert.ok(speed(s) < 250); assert.ok(s.g > 5, 'g ' + s.g);
  const t = start(6000, 50); stepFlight(t, idle, sp, DT, flat); assert.ok(t.stall);
  run(t, idle, sp, 14); assert.ok(speed(t) > 130, 'toparlanma ' + speed(t));
});
test('harita dışına çıkan uçak geri döner', () => {
  const s = newFlight({ x: 25800, y: 3000, z: 0 }, qLook(1, 0), 300); run(s, idle, spec('f22'), 40);
  assert.ok(Math.hypot(s.p.x, s.p.z) < 25500);
});
test('model belirlenimci: aynı girdiler aynı sonucu verir', () => {
  const a = start(), b = copyFlight(a), sp = spec('kaan');
  for (let i = 0; i < 600; i++) { const inp = { pitch: Math.sin(i / 20), roll: Math.cos(i / 33), yaw: 0, thr: 1, assist: i > 300, gcas: false }; stepFlight(a, inp, sp, DT, flat); stepFlight(b, inp, sp, DT, flat); }
  assert.deepEqual(a, b);
});
