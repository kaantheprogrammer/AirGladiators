// HTTP statik sunucu + WebSocket oyun sunucusu.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room } from './room.js';
import { decodeInputs } from '../shared/protocol.js';
import { TICK } from '../shared/flight.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +process.env.PORT || 3000, MAX_ROOMS = +process.env.MAX_ROOMS || 40;
const MOUNTS = [['/shared/', path.join(ROOT, 'shared')], ['/data/', path.join(ROOT, 'data')], ['/vendor/three/', path.join(ROOT, 'node_modules', 'three')], ['/', path.join(ROOT, 'client')]];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.gz': 'application/octet-stream' };
const fileCache = new Map();

const server = http.createServer(async (req, res) => {
  const fail = c => { res.writeHead(c, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(c === 404 ? 'Bulunamadı' : 'Geçersiz istek'); };
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405);
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return fail(400); }
  if (url === '/' || /^\/oda\/[A-Za-z0-9]{1,8}$/.test(url)) url = '/index.html';
  const [prefix, dir] = MOUNTS.find(([p]) => url.startsWith(p));
  const file = path.resolve(dir, url.slice(prefix.length)), ext = path.extname(file);
  if (!file.startsWith(dir + path.sep) || !MIME[ext]) return fail(404);
  try {
    const st = await fs.promises.stat(file), etag = `"${st.size.toString(36)}-${st.mtimeMs.toString(36)}"`;
    if (!st.isFile()) return fail(404);
    const h = { 'Content-Type': MIME[ext], ETag: etag, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
    let c = fileCache.get(file);
    if (!c || c.etag !== etag) {
      let body = await fs.promises.readFile(file);
      const text = /javascript|css|html|json|svg/.test(MIME[ext]);
      if (text) body = await new Promise((ok, no) => zlib.gzip(body, (e, b) => e ? no(e) : ok(b)));
      c = { etag, body, gz: text || ext === '.gz' }; fileCache.set(file, c);
    }
    if (c.gz) h['Content-Encoding'] = 'gzip';
    h['Content-Length'] = c.body.length;
    res.writeHead(200, h); res.end(req.method === 'HEAD' ? undefined : c.body);
  } catch { fail(404); }
});

// --- Odalar -------------------------------------------------------------------
const rooms = new Map();
const ALPHA = 'ABCDEFGHJKLMNPRSTUVYZ23456789';
function newRoom(settings) {
  if (rooms.size >= MAX_ROOMS) return null;
  let code; do { code = Array.from(crypto.randomBytes(5), b => ALPHA[b % ALPHA.length]).join(''); } while (rooms.has(code));
  const r = new Room(code, settings, () => rooms.delete(code)); rooms.set(code, r);
  return r;
}
const cleanName = n => (typeof n === 'string' ? n : '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 16) || 'Pilot';

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', ws => {
  let room = null, me = null, budget = 200;
  ws.isAlive = true;
  const refill = setInterval(() => { budget = Math.min(300, budget + 100); }, 1000);
  const send = m => {
    if (ws.readyState !== 1) return;
    if (m instanceof ArrayBuffer) { if (ws.bufferedAmount < 120000) ws.send(m); } // tıkanan bağlantıda eski anlık görüntüleri biriktirme
    else ws.send(JSON.stringify(m));
  };
  const leave = () => { if (room) { room.removeHuman(me); room = me = null; } };
  const enter = (r, name) => { leave(); room = r; me = r.addHuman(cleanName(name), send); me.ws = ws; };
  ws.on('pong', () => { ws.isAlive = true; if (me && ws.pingAt) me.ping = Math.round(performance.now() - ws.pingAt); });
  ws.on('message', (data, bin) => {
    if (--budget < 0) return ws.close(1008, 'Çok fazla mesaj');
    if (bin) { const l = room && decodeInputs(data); if (l) room.onInputs(me, l); return; }
    let m; try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ping') return send({ t: 'pong', c: m.c });
    if (m.t === 'create' || m.t === 'quick') {
      const r = newRoom(m.settings); if (!r) return send({ t: 'err', msg: 'Sunucu dolu, biraz sonra tekrar dene.' });
      enter(r, m.name);
      if (m.plane) room.onMessage(me, { t: 'loadout', plane: m.plane, loadout: m.loadout });
      if (m.t === 'quick') room.start();
    } else if (m.t === 'join') {
      const r = rooms.get(String(m.code || '').toUpperCase().slice(0, 8)); if (!r) return send({ t: 'err', msg: 'Bu kodla açık bir oda yok.', code: 'noroom' });
      if (r === room) return;
      const no = r.canJoin(); if (no) return send({ t: 'err', msg: no });
      enter(r, m.name);
      if (m.plane) room.onMessage(me, { t: 'loadout', plane: m.plane, loadout: m.loadout });
    } else if (m.t === 'leave') { leave(); send({ t: 'left' }); }
    else if (room) room.onMessage(me, m);
  });
  ws.on('close', () => { clearInterval(refill); leave(); });
  ws.on('error', () => {});
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.pingAt = performance.now(); ws.ping(); } }, 4000).unref();

let last = performance.now(), acc = 0;
setInterval(() => {
  const now = performance.now(); acc = Math.min(acc + (now - last), 250); last = now;
  while (acc >= 1000 / TICK) {
    acc -= 1000 / TICK;
    for (const r of rooms.values()) { try { r.step(); } catch (e) { console.error('Oda hatası', r.code, e); for (const p of r.humans) p.send({ t: 'err', msg: 'Odada beklenmeyen bir hata oluştu.' }); rooms.delete(r.code); } }
  }
}, 5);

server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `${PORT} portu dolu. Başka port için: PORT=3001 npm start` : e); process.exit(1); });
server.listen(PORT, () => {
  console.log(`\n  AIR GLADIATORS çalışıyor\n\n  Bu bilgisayar : http://localhost:${PORT}`);
  for (const l of Object.values(os.networkInterfaces()).flat()) if (l.family === 'IPv4' && !l.internal) console.log(`  Yerel ağ      : http://${l.address}:${PORT}`);
  console.log('');
});
