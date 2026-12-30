// Gerçek sunucuyu başlatıp HTTP ve WebSocket üzerinden uçtan uca dener.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { WebSocket } from 'ws';
import { decodeSnapshot } from '../shared/protocol.js';

const PORT = 20000 + Math.floor(Math.random() * 20000), URL_ = `http://127.0.0.1:${PORT}`;
let proc;
before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let k = 0; k < 100; k++) { try { await fetch(URL_); return; } catch { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('Sunucu açılmadı');
});
after(() => proc.kill());

async function client() {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`), msgs = [], wait = []; ws.binaryType = 'arraybuffer';
  const c = { ws, room: null, snaps: 0, last: null, send: m => ws.send(JSON.stringify(m)), until: (f, ms = 8000) => new Promise((ok, no) => { if (f(c)) return ok(c); const t = setTimeout(() => no(new Error('Zaman aşımı: ' + f)), ms); wait.push(() => { if (f(c)) { clearTimeout(t); ok(c); return true; } }); }) };
  ws.on('message', (d, bin) => { if (bin) { c.snaps++; c.last = decodeSnapshot(d); } else { const m = JSON.parse(d.toString()); msgs.push(m); if (m.t === 'room') c.room = m; if (m.t === 'err') c.err = m; if (m.t === 'left') c.left = true; } for (let i = wait.length; i--;) if (wait[i]()) wait.splice(i, 1); });
  await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); }); return c;
}
// fetch yolu kendisi sadeleştirdiği için ham istek gönderiyoruz
const raw = path => new Promise((ok, no) => http.get({ host: '127.0.0.1', port: PORT, path }, r => { r.resume(); ok(r.statusCode); }).on('error', no));

test('sayfa, davet bağlantısı ve dosyalar sunulur; proje dışına çıkılamaz', async () => {
  for (const p of ['/', '/oda/ABCDE', '/js/main.js', '/shared/flight.js', '/data/maps/ege.json', '/vendor/three/build/three.module.js']) assert.equal(await raw(p), 200, p);
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/shared/..%2fpackage.json', '/shared/..%5cpackage.json', '/server/index.js', '/yok.js']) assert.notEqual(await raw(p), 200, p);
});
test('iki oyuncu kodla aynı odada buluşur, maç başlar ve ikisine de görüntü akar', async () => {
  const a = await client(), b = await client();
  a.send({ t: 'create', name: 'Ali', settings: { mode: 'team', fill: 4 }, plane: 'kaan' }); await a.until(c => c.room);
  b.send({ t: 'join', code: a.room.code.toLowerCase(), name: '  Ayşe\u0000 ', plane: 'f22' }); await a.until(c => c.room.players[1]?.plane === 'f22'); await b.until(c => c.room);
  assert.deepEqual(a.room.players.map(p => [p.name, p.plane]), [['Ali', 'kaan'], ['Ayşe', 'f22']]);
  b.send({ t: 'start' }); b.send({ t: 'settings', settings: { map: 'kackar' } }); await new Promise(r => setTimeout(r, 200));
  assert.equal(a.room.state, 'lobby', 'yalnız ev sahibi başlatır'); assert.equal(a.room.settings.map, 'ege');
  a.send({ t: 'start' }); await Promise.all([a, b].map(c => c.until(x => x.snaps > 10)));
  assert.equal(a.room.players.length, 4); assert.ok(b.last.tick > 0);
  b.ws.close(); await a.until(c => !c.room.players.some(p => p.name === 'Ayşe'));
  a.send({ t: 'leave' }); await a.until(c => c.left); a.ws.close();
});
test('hatalı girdiler sunucuyu düşürmez', async () => {
  const a = await client(); a.send({ t: 'join', code: 'YOKKI' }); await a.until(c => c.err); assert.equal(a.err.code, 'noroom');
  for (const m of ['{', 'null', '[]', '{"t":"create","settings":5,"plane":"__proto__","loadout":{"length":9}}', '{"t":"loadout","plane":"constructor"}', '{"t":"team","team":"x"}', '{"t":"settings","settings":{"map":"toString"}}']) a.ws.send(m);
  a.ws.send(Buffer.from([1, 2, 3])); a.ws.send(Buffer.alloc(900, 255)); await a.until(c => c.room); a.send({ t: 'start' }); await a.until(c => c.snaps > 5); a.ws.send(Buffer.alloc(300, 255));
  await a.until(c => c.snaps > 20); assert.equal(await raw('/'), 200); a.ws.close();
});
