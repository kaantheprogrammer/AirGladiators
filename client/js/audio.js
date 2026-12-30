// Bütün sesler WebAudio ile gerçek zamanlı üretilir; ses dosyası yoktur.
export class Audio {
  constructor() { this.vol = 0.7; }
  start() {
    if (this.c) { if (this.c.state === 'suspended') this.c.resume(); return; }
    const c = this.c = new (window.AudioContext || window.webkitAudioContext)(), n = c.sampleRate * 2, b = this.noise = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.out = c.createGain(); this.out.gain.value = this.vol; const lim = c.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 8; this.out.connect(lim); lim.connect(c.destination);
    const loop = (type, f, q) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; s.loopStart = Math.random(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.out); s.start(); return { s, fl, g }; };
    this.eng = loop('bandpass', 420, 0.8); this.rumble = loop('lowpass', 95, 0.7); this.wind = loop('highpass', 2600, 0.4); this.gun = loop('bandpass', 760, 0.9); this.near = loop('bandpass', 600, 0.7);
    this.gunLfo = c.createOscillator(); const lg = this.gunLg = c.createGain(); this.gunLfo.type = 'square'; this.gunLfo.frequency.value = 62; lg.gain.value = 0; this.gunLfo.connect(lg); lg.connect(this.gun.g.gain); this.gunLfo.start();
    this.whine = c.createOscillator(); this.whine.type = 'sawtooth'; this.whineG = c.createGain(); this.whineG.gain.value = 0; const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 2400; wf.Q.value = 3; this.whine.connect(wf); wf.connect(this.whineG); this.whineG.connect(this.out); this.whine.start();
    this.tone = c.createOscillator(); this.tone.type = 'square'; this.toneG = c.createGain(); this.toneG.gain.value = 0; const tf = c.createBiquadFilter(); tf.type = 'lowpass'; tf.frequency.value = 2400; this.tone.connect(tf); tf.connect(this.toneG); this.toneG.connect(this.out); this.tone.start();
    this.beep = 0;
  }
  setVolume(v) { this.vol = v; if (this.c) this.out.gain.setTargetAtTime(v, this.c.currentTime, 0.05); }
  set(p, v, t = 0.08) { p.setTargetAtTime(v, this.c.currentTime, t); }
  // Her karede: gaz, hız (m/s), top ateşi, kilit durumu, tehdit mesafesi, en yakın uçak
  frame({ on, th = 0, speed = 0, gun = false, lock = 0, ir = false, threat = 0, hot = false, warn = false, near = 1e9, stall = false }) {
    if (!this.c) return; const ab = Math.max(0, (th - 0.8) / 0.2), k = on ? 1 : 0;
    this.set(this.eng.g.gain, k * (0.10 + th * 0.17)); this.set(this.eng.fl.frequency, 260 + th * 520); this.set(this.rumble.g.gain, k * (0.18 + th * 0.35 + ab * 0.75)); this.set(this.rumble.fl.frequency, 80 + ab * 90);
    this.set(this.wind.g.gain, k * Math.min(0.10, speed * speed * 0.0000007)); this.set(this.whineG.gain, k * 0.012 * (0.4 + th)); this.set(this.whine.frequency, 700 + th * 900);
    this.set(this.gun.g.gain, k && gun ? 0.5 : 0, 0.012); this.set(this.gunLg.gain, k && gun ? 0.45 : 0, 0.01);
    this.set(this.near.g.gain, k * Math.min(0.5, Math.max(0, 1 - near / 320)) * 0.8);
    // Uyarı tonu: tehdit > kilit > stall
    const t = this.c.currentTime; if (t < this.beep) return; let f = 0, len = 0, gap = 0.05, v = 0.05;
    if (!on) { this.beep = t + 0.1; return; }
    if (threat) { f = hot ? 1980 : 1320; len = 0.05; gap = hot ? 0.035 : 0.12 + Math.min(0.3, threat / 9000); v = 0.085; } else if (lock >= 1) { f = ir ? 1050 : 880; len = 0.2; gap = 0; v = 0.035; } else if (lock > 0.02) { f = ir ? 620 : 700; len = 0.05; gap = 0.13; v = 0.03; } else if (warn) { f = 440; len = 0.09; gap = 0.42; v = 0.05; } else if (stall) { f = 320; len = 0.12; gap = 0.12; v = 0.06; }
    if (f) { this.tone.frequency.setValueAtTime(f, t); this.toneG.gain.setValueAtTime(v, t); if (gap) this.toneG.gain.setValueAtTime(0, t + len); this.beep = t + len + gap - (gap ? 0 : 0.03); } else { this.toneG.gain.setValueAtTime(0, t); this.beep = t + 0.05; }
  }
  burst({ type = 'lowpass', f0 = 800, f1 = 60, dur = 1, gain = 0.6, q = 0.7, delay = 0, pan = 0 }) {
    if (!this.c) return; const c = this.c, t = c.currentTime + delay, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = this.noise; fl.type = type; fl.Q.value = q; p.pan.value = pan;
    fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(fl); fl.connect(g); g.connect(p); p.connect(this.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  explosion(d, s = 1, pan = 0) { const a = s / (1 + d / 260); if (a > 0.012) { const delay = Math.min(3.5, d / 340); this.burst({ f0: 1400 / (1 + d / 900), f1: 38, dur: 1.6 + s, gain: Math.min(1, a * 1.3), delay, pan }); } }
  launch(d = 0) { const a = 1 / (1 + d / 120); if (a > 0.03) this.burst({ type: 'bandpass', f0: 2600, f1: 260, dur: 1.5, gain: 0.7 * a, delay: d / 340 }); }
  hit() { this.burst({ type: 'bandpass', f0: 1900, f1: 500, dur: 0.12, gain: 0.5, q: 2 }); }
  flare() { for (let i = 0; i < 3; i++) this.burst({ type: 'bandpass', f0: 900, f1: 300, dur: 0.14, gain: 0.35, delay: i * 0.09 }); }
  note(f, dur = 0.12, v = 0.08, delay = 0) { if (!this.c) return; const c = this.c, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur); o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur); }
  kill() { this.note(660, 0.14, 0.14); this.note(990, 0.26, 0.14, 0.1); }
  deny() { this.note(190, 0.13, 0.12); }
  click() { this.note(520, 0.05, 0.05); }
  supply() { this.note(440, 0.1, 0.1); this.note(554, 0.1, 0.1, 0.09); this.note(660, 0.2, 0.1, 0.18); }
}
