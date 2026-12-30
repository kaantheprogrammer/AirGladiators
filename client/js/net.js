// WebSocket bağlantısı ve sunucu saati kestirimi.
import { decodeSnapshot } from '/shared/protocol.js';
export class Net {
  constructor(h) { this.h = h; this.rtt = 0; this.ready = null; }
  connect() {
    if (this.ws && this.ws.readyState <= 1) return this.ready;
    this.ready = new Promise((ok, no) => {
      const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`); ws.binaryType = 'arraybuffer'; let open = false;
      ws.onopen = () => { open = true; this.timer = setInterval(() => this.send({ t: 'ping', c: performance.now() }), 1500); this.send({ t: 'ping', c: performance.now() }); ok(); };
      ws.onmessage = e => { if (e.data instanceof ArrayBuffer) return this.h.snap(decodeSnapshot(e.data)); const m = JSON.parse(e.data); if (m.t === 'pong') { const r = performance.now() - m.c; this.rtt = this.rtt ? this.rtt + (r - this.rtt) * 0.3 : r; } else this.h.msg(m); };
      ws.onclose = () => { clearInterval(this.timer); if (this.ws === ws) this.ws = null; if (open) this.h.lost(); else no(new Error('Sunucuya bağlanılamadı.')); }; ws.onerror = () => {};
    });
    return this.ready;
  }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(m instanceof ArrayBuffer ? m : JSON.stringify(m)); }
}
