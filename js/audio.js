// =====================================================================
//  audio.js — procedural lab sounds with the Web Audio API (no files)
// =====================================================================
const PREF = 'fawaran-sound';
class LabAudio {
  constructor() {
    this.enabled = localStorage.getItem(PREF) !== 'off';
    this.ctx = null; this.boilLevel = 0; this.alarmOn = false;
  }
  _init() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = this.ctx = new C();
    this.master = ctx.createGain(); this.master.gain.value = this.enabled ? 0.5 : 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    // white noise shared by rumble, pour and sizzle
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    this.rumbleF = ctx.createBiquadFilter(); this.rumbleF.type = 'lowpass'; this.rumbleF.frequency.value = 400;
    this.rumbleG = ctx.createGain(); this.rumbleG.gain.value = 0;
    src.connect(this.rumbleF).connect(this.rumbleG).connect(this.master); src.start();
    // mains hum of the control unit
    this.hum = ctx.createOscillator(); this.hum.frequency.value = 100; this.humG = ctx.createGain(); this.humG.gain.value = 0;
    this.hum.connect(this.humG).connect(this.master); this.hum.start();
    this._bubbleLoop();
  }
  unlock() { this._init(); if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  toggle() {
    this.enabled = !this.enabled; localStorage.setItem(PREF, this.enabled ? 'on' : 'off');
    if (this.master) this.master.gain.setTargetAtTime(this.enabled ? 0.5 : 0, this.ctx.currentTime, 0.05);
    return this.enabled;
  }
  setBoil(level) {
    this.boilLevel = level; if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.rumbleG.gain.setTargetAtTime(0.07 * level, t, 0.35);
    this.rumbleF.frequency.setTargetAtTime(260 + 900 * level, t, 0.35);
  }
  setHum(on) { if (this.ctx) this.humG.gain.setTargetAtTime(on ? 0.01 : 0, this.ctx.currentTime, 0.2); }
  _bubbleLoop() {
    const tick = () => {
      if (this.ctx && this.enabled && this.boilLevel > 0.02 && this.ctx.state === 'running') {
        const n = Math.random() < this.boilLevel ? 1 + Math.floor(this.boilLevel * 3) : 0;
        for (let i = 0; i < n; i++) this._blip(Math.random() * 0.08);
      }
      setTimeout(tick, 60 + Math.random() * 90);
    };
    tick();
  }
  _blip(delay = 0, big = false) {
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    const f0 = big ? 160 + Math.random() * 160 : 380 + Math.random() * 900;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * (big ? 1.8 : 2.2), t + (big ? 0.09 : 0.05));
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime((big ? 0.06 : 0.04) * Math.max(this.boilLevel, 0.4) + 0.008, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 0.14 : 0.07));
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.16);
  }
  /** a big vapour slug bursting at the surface */
  plop() { if (this.ctx && this.enabled) this._blip(0, true); }
  click() { this._tone(1500, 0.025, 'square', 0.05); }
  tick() { this._tone(2300, 0.012, 'square', 0.025); }
  ok() { this._tone(660, 0.09, 'sine', 0.11); setTimeout(() => this._tone(990, 0.15, 'sine', 0.11), 85); }
  bad() { this._tone(196, 0.2, 'triangle', 0.12); setTimeout(() => this._tone(165, 0.22, 'triangle', 0.1), 110); }
  beep() { this._tone(1250, 0.1, 'sine', 0.09); }
  chime() { [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => this._tone(f, 0.35, 'sine', 0.07), i * 90)); }
  whoosh() {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(1800, t + 0.35);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + 0.55);
  }
  sizzle() {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; s.loop = true; f.type = 'highpass'; f.frequency.value = 2600;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + 3.3);
  }
  pour(on) {
    if (!this.ctx) return;
    if (on && !this.pourSrc) {
      const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 820; f.Q.value = 0.7;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, this.ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.11, this.ctx.currentTime + 0.15);
      s.connect(f).connect(g).connect(this.master); s.start(); this.pourSrc = s; this.pourG = g;
    } else if (!on && this.pourSrc) {
      const s = this.pourSrc; this.pourG.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05); setTimeout(() => s.stop(), 250); this.pourSrc = null;
    }
  }
  /** alarm siren: only reacts to a change of state */
  alarm(on) {
    if (on === this.alarmOn) return;
    this.alarmOn = on; clearInterval(this.alarmT);
    if (!this.ctx || !on) return;
    const beep = () => { this._tone(880, 0.17, 'square', 0.06); setTimeout(() => this._tone(660, 0.17, 'square', 0.06), 210); };
    beep(); this.alarmT = setInterval(beep, 440);
  }
  ignite() {
    if (!this.ctx) return;
    for (let i = 0; i < 3; i++) setTimeout(() => this._tone(2400 + Math.random() * 800, 0.02, 'square', 0.07), i * 90);
    setTimeout(() => this._tone(120, 0.5, 'sine', 0.05), 260);
  }
  _tone(f, dur, type = 'sine', vol = 0.1) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
}
export const audio = new LabAudio();
