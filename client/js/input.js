// Klavye, fare ve oyun kolu. Tuşlar fiziksel konuma göredir; Q/F Türkçe klavyede de aynı yerdedir.
export const KEYS = [
  ['W / S', 'Burun aşağı / yukarı'], ['A / D', 'Sola / sağa dön'], ['Q / E', 'İstikamet dümeni'], ['Shift', 'Art yakıcı'], ['C', 'Hava freni'],
  ['Boşluk, sol tık', 'Top'], ['F, sağ tık', 'Füze at (erken basarsan kilitlenince atılır)'], ['X', 'Fişek at (erken basarsan doğru anda atılır)'], ['T, orta tık', 'Başka hedef seç (normalde baktığın uçak seçilir)'], ['R, tekerlek', 'Başka füze seç (normalde mesafeye göre seçilir)'],
  ['V', 'Hedefe bak (basılı tut)'], ['B', 'Kamera değiştir'], ['H', 'Kolay / Usta uçuş'], ['Tab', 'Skor tablosu'], ['Esc', 'Menü'],
];
export class Input {
  constructor(el) {
    this.k = new Set(); this.on = false; this.q = []; this.mouse = 0; this.invert = false; this.pad = null; this.padPrev = [];
    const act = { KeyF: 'missile', Enter: 'missile', KeyR: 'weapon', KeyT: 'target', KeyX: 'flare', KeyG: 'flare', KeyB: 'camera', KeyH: 'assist', KeyN: 'skip' };
    addEventListener('keydown', e => { if (!this.on || e.target.closest?.('input,select')) return; if (e.code === 'Escape') return; if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Quote'].includes(e.code) || (e.altKey && e.code !== 'F4')) e.preventDefault(); if (!e.repeat && act[e.code]) this.q.push(act[e.code]); this.k.add(e.code); });
    addEventListener('keyup', e => this.k.delete(e.code)); addEventListener('blur', () => { this.k.clear(); this.mouse = 0; });
    el.addEventListener('mousedown', e => { if (!this.on) return; e.preventDefault(); if (e.button === 0) this.mouse |= 1; if (e.button === 2) this.q.push('missile'); if (e.button === 1) this.q.push('target'); });
    addEventListener('mouseup', e => { if (e.button === 0) this.mouse &= ~1; }); el.addEventListener('contextmenu', e => e.preventDefault());
    let wheel = 0; el.addEventListener('wheel', e => { if (this.on && performance.now() - wheel > 140) { wheel = performance.now(); this.q.push('weapon'); } }, { passive: true });
  }
  enable(v) { this.on = v; if (!v) { this.k.clear(); this.mouse = 0; this.q = []; } }
  down(...c) { return c.some(x => this.k.has(x)); }
  actions() { const q = this.q; this.q = []; return q; }
  read() {
    const d = (...c) => this.down(...c) ? 1 : 0, o = { pitch: d('KeyS', 'ArrowDown') - d('KeyW', 'ArrowUp'), roll: d('KeyD', 'ArrowRight') - d('KeyA', 'ArrowLeft'), yaw: d('KeyE') - d('KeyQ'), thr: d('ShiftLeft', 'ShiftRight') - d('KeyC'), gun: !!(d('Space') || this.mouse & 1), look: !!d('KeyV'), score: !!d('Tab') };
    const p = [...(navigator.getGamepads?.() || [])].find(g => g && g.connected && g.mapping === 'standard');
    if (p && this.on) {
      const dz = v => Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86, b = i => p.buttons[i]?.pressed, edge = (i, a) => { if (b(i) && !this.padPrev[i]) this.q.push(a); };
      const x = dz(p.axes[0]), y = dz(p.axes[1]); if (x) o.roll = x; if (y) o.pitch = y; const t = (p.buttons[7]?.value || 0) - (p.buttons[6]?.value || 0); if (Math.abs(t) > 0.05) o.thr = t; o.yaw ||= (b(5) ? 1 : 0) - (b(4) ? 1 : 0); o.gun ||= b(0); o.look ||= b(3) && this.padHold > 14; o.score ||= b(8);
      edge(1, 'missile'); edge(2, 'weapon'); edge(11, 'flare'); edge(13, 'flare'); edge(12, 'camera'); edge(9, 'menu');
      if (b(3)) this.padHold = (this.padHold || 0) + 1; else { if (this.padHold && this.padHold <= 14) this.q.push('target'); this.padHold = 0; } this.padPrev = p.buttons.map(q => q.pressed);
    }
    if (this.invert) o.pitch = -o.pitch;
    return o;
  }
}
