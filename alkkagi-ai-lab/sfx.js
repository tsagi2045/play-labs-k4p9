/**
 * sfx.js — every sound is synthesised here with Web Audio; no audio files.
 *
 * Browsers only allow sound after a click or key press, so unlock() is called from input handlers. Until then (or while
 * muted) every call is a no-op.
 */
import { clamp } from './gl.js';

export function createSfx() {
  let ctx = null;
  let out = null;
  let noise = null;
  let muted = false;
  let quietUntil = 0;

  const ready = () => ctx && ctx.state === 'running' && !muted;

  /** Gain + pan at the end of every voice. `x` is the board position -1..1. */
  function strip(x, gain) {
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(x * 0.55, -0.8, 0.8);
    g.connect(p).connect(out);
    return g;
  }

  function tone(dest, { f, to = f, t = 0.12, at = 0, gain = 0.2, type = 'sine', attack = 0.002 }) {
    const now = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, now);
    if (to !== f) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), now + t);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + t);
    o.connect(g).connect(dest);
    o.start(now);
    o.stop(now + t + 0.02);
  }

  function hiss(dest, { f, to = f, q = 1, t = 0.1, at = 0, gain = 0.2, type = 'bandpass', attack = 0.002 }) {
    const now = ctx.currentTime + at;
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.Q.value = q;
    b.frequency.setValueAtTime(f, now);
    if (to !== f) b.frequency.exponentialRampToValueAtTime(Math.max(30, to), now + t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + t);
    s.connect(b).connect(g).connect(dest);
    s.start(now, Math.random() * 1.2);
    s.stop(now + t + 0.02);
  }

  const play = (x, gain, voice) => {
    if (ready()) voice(strip(x, gain));
  };

  return {
    get muted() {
      return muted;
    },
    /** Call from a user gesture. */
    unlock() {
      if (!ctx) {
        ctx = new AudioContext();
        const squash = ctx.createDynamicsCompressor();
        squash.threshold.value = -16;
        squash.ratio.value = 5;
        out = ctx.createGain();
        out.gain.value = 0.62;
        out.connect(squash).connect(ctx.destination);
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === 'suspended' && !muted) ctx.resume();
    },
    mute(on) {
      muted = on;
      if (ctx) on ? ctx.suspend() : ctx.resume();
    },

    /** Stone on stone. Heavier pair = lower and longer; power 0..1. */
    clack(x, power, mass) {
      if (!ready() || ctx.currentTime < quietUntil) return;
      quietUntil = ctx.currentTime + 0.012;
      const k = 1 / Math.sqrt(clamp(mass, 0.5, 4));
      play(x, 0.16 + power * 0.7, (d) => {
        tone(d, { f: 2350 * k, to: 2150 * k, t: 0.05 + 0.05 * power, gain: 0.32 });
        tone(d, { f: 3870 * k, t: 0.035, gain: 0.2 });
        tone(d, { f: 920 * k, to: 640 * k, t: 0.07, gain: 0.3, type: 'triangle' });
        hiss(d, { f: 5200 * k, q: 0.8, t: 0.022, gain: 0.4 });
        if (mass > 1.8 || power > 0.7) tone(d, { f: 150, to: 52, t: 0.2 + 0.1 * power, gain: 0.55 * clamp(mass / 2.4, 0.4, 1) });
      });
    },
    flick: (x, power, mass) => play(x, 0.25 + power * 0.4, (d) => {
      hiss(d, { f: 700, to: 2600 + 1800 * power, q: 1.4, t: 0.16, gain: 0.35, attack: 0.02 });
      tone(d, { f: 340 / Math.sqrt(mass), to: 150, t: 0.09, gain: 0.4, type: 'triangle' });
    }),
    ratchet: (x, k) => play(x, 0.1 + 0.12 * k, (d) => {
      tone(d, { f: 480 + 900 * k, t: 0.028, gain: 0.35, type: 'square' });
      hiss(d, { f: 3400, q: 3, t: 0.014, gain: 0.3 });
    }),
    bumper: (x, power) => play(x, 0.2 + power * 0.5, (d) => {
      tone(d, { f: 820, to: 760, t: 0.28, gain: 0.3 });
      tone(d, { f: 1730, t: 0.2, gain: 0.16 });
      tone(d, { f: 2890, t: 0.12, gain: 0.1 });
    }),
    heat: (x) => play(x, 0.4, (d) => hiss(d, { f: 900, to: 260, q: 0.6, t: 0.32, gain: 0.55, attack: 0.012 })),
    wave: (x, big) => play(x, big ? 0.95 : 0.55, (d) => {
      tone(d, { f: big ? 118 : 210, to: big ? 34 : 70, t: big ? 0.7 : 0.4, gain: 0.8 });
      hiss(d, { f: 1500, to: 180, q: 0.7, t: big ? 0.6 : 0.34, gain: 0.32, attack: 0.02 });
    }),
    charge: (x) => play(x, 0.4, (d) => tone(d, { f: 62, to: 240, t: 0.36, gain: 0.5, type: 'sawtooth', attack: 0.2 })),
    grip: (x) => play(x, 0.14, (d) => hiss(d, { f: 2300, to: 1500, q: 5, t: 0.07, gain: 0.7 })),
    drop: (x, foe, boss) => play(x, boss ? 0.9 : 0.55, (d) => {
      tone(d, { f: foe ? 900 : 520, to: foe ? 160 : 90, t: 0.42, gain: 0.26 });
      if (foe) [0, 0.05].forEach((at, i) => tone(d, { f: [1318, 1976][i], t: 0.34, at, gain: 0.24 }));
      tone(d, { f: boss ? 74 : 110, to: 38, t: boss ? 0.9 : 0.35, at: 0.24, gain: boss ? 0.9 : 0.45 });
    }),
    crack: (k) => play(0, 0.75, (d) => {
      for (let i = 0; i < 9; i++) hiss(d, { f: 1800 + Math.random() * 4200, q: 2.2, t: 0.03 + Math.random() * 0.05, at: Math.random() * 0.34, gain: 0.55 });
      tone(d, { f: 74, to: 44, t: 0.6, gain: 0.5 + 0.3 * k });
    }),
    collapse: () => play(0, 1, (d) => {
      hiss(d, { f: 420, to: 70, q: 0.5, t: 1.5, gain: 0.95, type: 'lowpass', attack: 0.03 });
      for (let i = 0; i < 12; i++) tone(d, { f: 90 + Math.random() * 120, to: 40, t: 0.16, at: Math.random() * 0.75, gain: 0.3 });
    }),
    badge: (n) => play(0, 0.42, (d) => {
      for (let i = 0; i < Math.min(6, n); i++) tone(d, { f: 523.25 * 2 ** ([0, 4, 7, 12, 16, 19][i] / 12), t: 0.34, at: i * 0.075, gain: 0.3, type: 'triangle' });
    }),
    win: () => play(0, 0.6, (d) => [0, 4, 7, 12, 16].forEach((n, i) => {
      tone(d, { f: 523.25 * 2 ** (n / 12), t: 0.6, at: i * 0.085, gain: 0.3, type: 'triangle' });
      tone(d, { f: 1046.5 * 2 ** (n / 12), t: 0.3, at: i * 0.085, gain: 0.1 });
    })),
    lose: () => play(0, 0.6, (d) => [0, -3, -7].forEach((n, i) => tone(d, { f: 311 * 2 ** (n / 12), to: 300 * 2 ** (n / 12), t: 0.55, at: i * 0.17, gain: 0.34, type: 'triangle' }))),
    turn: (foe) => play(0, 0.16, (d) => tone(d, { f: foe ? 196 : 587, t: 0.14, gain: 0.4, type: 'triangle' })),
    ui: () => play(0, 0.14, (d) => tone(d, { f: 1180, to: 1420, t: 0.045, gain: 0.5 })),
    deny: () => play(0, 0.2, (d) => tone(d, { f: 190, to: 140, t: 0.11, gain: 0.5, type: 'square' })),
  };
}
