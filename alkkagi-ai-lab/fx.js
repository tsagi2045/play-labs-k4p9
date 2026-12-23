/**
 * fx.js — look-only effects: sparks, chips, dust, shock rings, motion ribbons, ambient drift.
 *
 * Nothing here feeds back into the match. Randomness comes from its own stream so visuals can never shift the
 * `stage` or `ai` streams.
 */
import { TAU, clamp, hash, lerp, smooth } from './gl.js';
import { MAX_RINGS, SPRITE } from './shaders.js';

const MAX_PARTICLES = 900;
const TRAIL_LIFE = 0.34;

export function createFx(random) {
  const parts = [];
  const rings = [];
  const trails = new Map();
  const r = (a, b) => lerp(a, b, random());
  const add = (p) => {
    if (parts.length >= MAX_PARTICLES) parts.shift();
    parts.push({ age: 0, vx: 0, vy: 0, vz: 0, drag: 1.5, g: 0, size: 0.01, grow: 0, spin: 0, ang: 0, stretch: 1, c2: null, floor: false, ...p });
  };
  const ring = (o) => {
    if (rings.length >= MAX_RINGS - 5) rings.shift();
    rings.push({ age: 0, life: 0.45, r0: 0.05, r1: 0.2, w: 0.008, dash: 0, spin: 0, fill: 0, glow: 0.3, alpha: 1, delay: 0, ...o });
  };

  return {
    ring,
    clear() {
      parts.length = rings.length = 0;
      trails.clear();
    },

    /** Stone on stone: a fan of sparks along the contact plane, chips and a tight shock ring. `power` 0..1. */
    hit(x, z, nx, nz, power, color, y = 0.045) {
      const n = Math.round(6 + power * 22);
      for (let i = 0; i < n; i++) {
        const a = Math.atan2(nz, nx) + r(-1.25, 1.25) + (random() < 0.35 ? Math.PI : 0);
        const v = r(0.5, 1) * (0.7 + power * 2.6);
        add({ kind: SPRITE.spark, x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: r(0.2, 1.5) * (0.4 + power), g: 5.5, drag: 2.6, life: r(0.16, 0.42), size: r(0.0035, 0.0075), c: [1.6, 1.15, 0.6, 1], c2: [...color, 1] });
      }
      for (let i = 0; i < power * 9; i++) {
        const a = r(0, TAU);
        const v = r(0.3, 1.2) * (0.5 + power);
        add({ kind: SPRITE.shard, x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: r(0.8, 2.2), g: 7, drag: 0.6, life: r(0.35, 0.7), size: r(0.007, 0.014), ang: r(0, TAU), spin: r(-14, 14), floor: true, c: [0.55, 0.5, 0.52, 1] });
      }
      add({ kind: SPRITE.glow, x, y: y + 0.01, z, life: 0.12 + power * 0.1, size: 0.05 + power * 0.13, grow: 0.5, c: [1.4, 1.05, 0.7, 0.5 + power * 0.5] });
      if (power > 0.25) add({ kind: SPRITE.star, x, y: y + 0.02, z, life: 0.13, size: 0.07 + power * 0.11, ang: r(0, 1), c: [1.6, 1.4, 1.1, 0.9] });
      ring({ x, z, r0: 0.03, r1: 0.09 + power * 0.17, life: 0.22 + power * 0.16, w: 0.004 + power * 0.007, c: color, glow: 0.35 });
    },

    /** Flame's first-touch heat burst. */
    heat(x, z, nx, nz) {
      ring({ x: x + nx * 0.03, z: z + nz * 0.03, r0: 0.04, r1: 0.19, life: 0.4, w: 0.012, c: [1.3, 0.45, 0.06], glow: 0.7, fill: 0.35 });
      for (let i = 0; i < 16; i++) {
        const a = Math.atan2(nz, nx) + r(-0.8, 0.8);
        const v = r(0.25, 1.1);
        add({ kind: SPRITE.glow, x, y: 0.04, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: r(0.15, 0.8), g: -0.6, drag: 2.6, life: r(0.3, 0.7), size: r(0.01, 0.028), grow: -0.7, c: [1.4, 0.55, 0.08, 0.85], c2: [0.9, 0.08, 0.01, 0] });
      }
    },

    /** Pulse strike or Sovereign quake: ring reaches exactly the physical reach. */
    wave(x, z, reach, color, big) {
      ring({ x, z, r0: 0.04, r1: reach, life: big ? 0.62 : 0.4, w: big ? 0.022 : 0.014, c: color, glow: 0.8, fill: 0.22, ease: 2 });
      ring({ x, z, r0: 0.02, r1: reach * 0.8, life: big ? 0.72 : 0.46, w: 0.006, c: color, glow: 0.3, delay: 0.07, ease: 2 });
      const n = big ? 44 : 20;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + r(-0.06, 0.06);
        const v = reach * r(2.4, 3.4);
        add({ kind: SPRITE.spark, x: x + Math.cos(a) * 0.05, y: 0.03, z: z + Math.sin(a) * 0.05, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: r(0, 0.4), g: 1, drag: 3.2, life: r(0.24, 0.42), size: big ? 0.009 : 0.006, c: [...color, 1], c2: [...color, 0] });
      }
    },

    /** A center crossed the edge: rim flash plus a wisp that follows it down. */
    drop(x, z, color, big) {
      ring({ x, z, r0: 0.03, r1: big ? 0.42 : 0.24, life: 0.5, w: 0.01, c: color, glow: 0.7 });
      for (let i = 0; i < (big ? 40 : 18); i++) {
        const a = r(0, TAU);
        const v = r(0.1, 0.9);
        add({ kind: i % 3 ? SPRITE.glow : SPRITE.shard, x, y: 0.02, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: r(0.3, 1.7), g: 3.2, drag: 1.2, life: r(0.4, 0.95), size: r(0.008, big ? 0.03 : 0.02), grow: -0.5, ang: r(0, TAU), spin: r(-9, 9), c: [...color, 0.9], c2: [...color, 0] });
      }
    },

    bumper(x, z, nx, nz, power) {
      ring({ x, z, r0: 0.06, r1: 0.12 + power * 0.1, life: 0.3, w: 0.009, c: [1.2, 1.0, 0.6], glow: 0.5 });
      for (let i = 0; i < 5 + power * 10; i++) {
        const a = Math.atan2(-nz, -nx) + r(-0.9, 0.9);
        const v = r(0.4, 1.6);
        add({ kind: SPRITE.spark, x, y: 0.06, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: r(0.1, 0.9), g: 4, drag: 2.5, life: r(0.15, 0.35), size: 0.005, c: [1.5, 1.2, 0.7, 1], c2: [1.2, 0.5, 0.1, 0] });
      }
    },

    /** Ironclad claws scraping against the rim. */
    grip(x, z, nx, nz) {
      for (let i = 0; i < 2; i++) {
        const s = r(-0.11, 0.11);
        add({ kind: SPRITE.spark, x: x + nx * 0.1 - nz * s, y: 0.012, z: z + nz * 0.1 + nx * s, vx: nx * r(0.3, 1.5) - nz * s * 5, vz: nz * r(0.3, 1.5) + nx * s * 5, vy: r(0.2, 1), g: 5, drag: 2, life: r(0.15, 0.4), size: 0.0055, c: [1.7, 0.95, 0.3, 1], c2: [1.2, 0.25, 0.03, 0] });
      }
    },

    skid(x, z, tint) {
      add({ kind: SPRITE.smoke, x: x + r(-0.02, 0.02), y: 0.012, z: z + r(-0.02, 0.02), vy: r(0.02, 0.09), drag: 2, life: r(0.25, 0.5), size: r(0.012, 0.026), grow: 1.4, c: [...tint, 0.13], c2: [...tint, 0] });
    },

    /** Dust and rubble along a falling ring. */
    rubble(points, tint) {
      for (const [x, z] of points) {
        const o = 1 + r(-0.02, 0.05);
        add({ kind: SPRITE.smoke, x: x * o, y: r(-0.06, 0.02), z: z * o, vx: x * r(0, 0.3), vz: z * r(0, 0.3), vy: r(-0.1, 0.35), g: 0.4, drag: 1.6, life: r(0.5, 1.2), size: r(0.03, 0.07), grow: 1.2, c: [...tint, 0.3], c2: [...tint, 0] });
        if (random() < 0.5) add({ kind: SPRITE.shard, x: x * o, y: 0, z: z * o, vx: x * r(0.1, 0.6), vz: z * r(0.1, 0.6), vy: r(0.2, 1.2), g: 5, drag: 0.4, life: r(0.7, 1.3), size: r(0.008, 0.02), ang: r(0, TAU), spin: r(-9, 9), c: [...tint.map((k) => k * 1.4), 1] });
      }
    },

    /** Victory or badge shimmer. */
    burst(x, y, z, n, color) {
      for (let i = 0; i < n; i++) {
        const a = r(0, TAU);
        const v = r(0.4, 1.9);
        add({ kind: random() < 0.5 ? SPRITE.star : SPRITE.glow, x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: r(0.6, 2.6), g: 2.4, drag: 1.4, life: r(0.6, 1.4), size: r(0.012, 0.034), grow: -0.6, ang: r(0, TAU), spin: r(-3, 3), c: [...color, 1], c2: [...color.map((k) => k * 0.6), 0] });
      }
    },

    /** Feed a disc's position each frame while it moves. */
    trail(id, x, z, radius, color, now) {
      let t = trails.get(id);
      if (!t) trails.set(id, (t = []));
      const last = t[t.length - 1];
      if (last && Math.hypot(last.x - x, last.z - z) < 0.006) return;
      if (last && Math.hypot(last.x - x, last.z - z) > 0.6) t.length = 0;
      t.push({ x, z, radius, color, t: now });
      if (t.length > 40) t.shift();
    },

    update(dt, now) {
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.age += dt;
        if (p.age >= p.life) {
          parts.splice(i, 1);
          continue;
        }
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k;
        p.vz *= k;
        p.vy = p.vy * k - p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.ang += p.spin * dt;
        if (p.floor && p.y < 0.006 && Math.abs(p.x) < 1 && Math.abs(p.z) < 1) {
          p.y = 0.006;
          p.vy = Math.abs(p.vy) * 0.35;
        }
      }
      for (let i = rings.length - 1; i >= 0; i--) if ((rings[i].age += dt) >= rings[i].life + rings[i].delay) rings.splice(i, 1);
      for (const [id, t] of trails) {
        while (t.length && now - t[0].t > TRAIL_LIFE) t.shift();
        if (!t.length) trails.delete(id);
      }
    },

    /** Animated rings as uniform rows, after the caller's own steady rings. */
    ringRows(out) {
      for (const o of rings) {
        if (o.age < o.delay || out.length >= MAX_RINGS) continue;
        const k = clamp((o.age - o.delay) / o.life);
        const e = 1 - (1 - k) ** (o.ease ? 2.6 : 3);
        const f = (1 - k) ** 1.4 * o.alpha;
        out.push({ x: o.x, z: o.z, r: lerp(o.r0, o.r1, e), w: o.w * (1 - k * 0.6), c: o.c, a: f, dash: o.dash, spin: o.spin, fill: o.fill * (1 - k), glow: o.glow });
      }
      return out;
    },

    draw(batch, cam, now) {
      const view = cam.dir;
      for (const t of trails.values()) {
        for (let i = 1; i < t.length; i++) {
          const a = t[i];
          const b = t[i - 1];
          const ka = 1 - (now - a.t) / TRAIL_LIFE;
          const kb = 1 - (now - b.t) / TRAIL_LIFE;
          batch.streak([a.x, 0.014, a.z], [b.x, 0.014, b.z], a.radius * 0.86 * ka, b.radius * 0.86 * kb, [...a.color, 0.34 * ka * ka], [...b.color, 0.34 * kb * kb], [0, 1, 0], SPRITE.ribbon);
        }
      }
      for (const p of parts) {
        const k = p.age / p.life;
        const c = p.c2 ? p.c.map((v, i) => lerp(v, p.c2[i], k)) : [p.c[0], p.c[1], p.c[2], p.c[3] * (1 - k * k)];
        const size = p.size * Math.max(0.05, 1 + p.grow * k);
        if (p.kind === SPRITE.spark) {
          const v = 0.028;
          batch.streak([p.x, p.y, p.z], [p.x - p.vx * v, p.y - p.vy * v, p.z - p.vz * v], size, size * 0.3, c, [c[0], c[1], c[2], 0], view, SPRITE.spark);
        } else batch.billboard([p.x, p.y, p.z], size, c, cam.right, cam.up, p.kind, p.ang, p.stretch);
      }
    },

    /** Slow drift around the board; recomputed from time, so it costs no state. */
    ambient(batch, cam, now, spec) {
      for (let i = 0; i < spec.count; i++) {
        const h = (s) => hash(i, s);
        const speed = lerp(0.03, 0.09, h(1));
        const k = (now * speed + h(2)) % 1;
        const fade = smooth(0, 0.15, k) * smooth(1, 0.8, k);
        const a = h(3) * TAU;
        const R = lerp(1.05, 2.5, h(4));
        if (spec.kind === 'ember') {
          const x = Math.cos(a) * R + 0.06 * Math.sin(now * 0.8 + i);
          batch.billboard([x, -1.5 + 2.1 * k, Math.sin(a) * R * 0.9], 0.006 + 0.008 * h(5), h(6) > 0.45 ? [1.1, 0.34, 0.06, fade * 0.8] : [0.2, 0.42, 1.0, fade * 0.5], cam.right, cam.up, SPRITE.glow);
        } else if (spec.kind === 'petal') {
          const x = lerp(-2.2, 2.2, h(7)) + 0.5 * k + 0.12 * Math.sin(now * 0.9 + i * 2.1);
          const z = lerp(-1.6, 1.5, h(8)) + 0.25 * k;
          const over = Math.abs(x) < 1.05 && Math.abs(z) < 1.05 ? 0 : 1; // never litters the play surface
          batch.billboard([x, 0.7 - 1.7 * k, z], 0.02 + 0.014 * h(5), [0.95, 0.36 + 0.2 * h(6), 0.36, fade * 0.8 * over], cam.right, cam.up, SPRITE.petal, now * lerp(-1.4, 1.4, h(9)) + i, 0.55 + 0.45 * Math.sin(now * 1.6 + i * 1.7));
        } else {
          const x = lerp(-2.4, 2.4, h(7)) + 0.16 * Math.sin(now * 0.7 + i * 1.9);
          const z = lerp(-1.8, 1.7, h(8));
          const over = Math.abs(x) < 1.03 && Math.abs(z) < 1.03 ? 0.25 : 1;
          batch.billboard([x, 0.8 - 1.9 * k, z], 0.005 + 0.011 * h(5) * h(5), [0.95, 1.05, 1.15, fade * 0.75 * over], cam.right, cam.up, SPRITE.snow);
        }
      }
    },
  };
}
