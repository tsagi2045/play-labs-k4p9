/**
 * physics-13to1.js — deterministic 120 Hz circle physics for the 13:1 board.
 *
 * Laws this file owns
 *  1. One shared impulse: v0 = J / mass, J <= J_MAX for every disc on both sides. Reach is friction alone:
 *     there is no travel wall, no per-disc speed cap and no side check anywhere in this file.
 *  2. Drop-off is a photo-finish: a disc is gone at the exact sub-tick its CENTER crosses the edge.
 *  3. Follow-through: a straight hit always carries the flicked disc forward (never a safe dead stop). Heavy ploughs on.
 *  4. `impact` scales only what a flicked disc's DIRECT hit gives the target. It exists because pure Newton with
 *     equal impulse caps a target at (1+e)*J/m_shooter, so a heavier striker could never hit harder than a lighter one.
 *     It fades with the speed that is left, so a stone about to stop only nudges.
 *
 * Determinism: + - * / and Math.sqrt only (IEEE-exact on every engine). No sin/cos/pow/hypot/random/Date in the core.
 * Coordinates: board centre = origin, +y points at the player (screen-down), units = board half extents.
 */

export const BOARD_EXTENT = 1.0;
export const R_STD = 0.072;
export const HZ = 120;
export const DT = 1 / HZ;
export const J_MAX = 4.4;
export const J_MIN = J_MAX * 0.22;
export const V_SLEEP = 0.035;
export const SETTLE_TICKS = 5 * HZ;
/** One Go-board tile = one collapse ring = the rim danger band. */
export const TILE = 0.125;
export const RIM_BAND = TILE;
export const MAX_DISCS = 16;

/** Speed loss per second = (A + B * speed) * disc.fr * surface. */
export const FRICTION_A = 1.2;
export const FRICTION_B = 1.8;
const ICE_FRICTION = 0.3;

const BUMPER_E = 0.92;
const SOFT_CONTACT = 0.12; // closing speeds below this do not bounce
const RESTING = 1e-3; // squeezed contacts closing slower than this are left alone (< 1e-5 units of overlap per tick)
const SLAM = 0.6; // closing speed from which a strike carries its whole `impact`
const MAX_EVENTS = 48; // contacts resolved inside one tick before the rest of the tick is held still

/* Ironclad: claws brace it against the nearest edge. A heavy strike shakes them loose. A lighter disc has to be clever:
   from the side, through another disc, or with a shock wave the claws find no hold at all and the whole thing skids. */
const GRIP_BAND = 0.3;
const GRIP_A = 4.2;
const GRIP_B = 4.6;
const [BRACED, LOOSE, SLIPPING] = [0, 1, 2];
const GRIP_HOLD = [1, 0.12, 0];
const SKID = 0.45; // friction left while slipping
const SIDE_ON = 0.77; // a push more than ~40 degrees off "straight at the nearest edge" comes from the side

/**
 * impact   : impulse multiplier on the target of a direct hit by the flicked disc. Any surplus over 1 shrinks against a
 *            target heavier than the striker (* m_striker / m_target) and below closing speed SLAM.
 * carry    : minimum forward speed kept after a straight hit (fraction of closing speed)
 * focus    : how quickly that minimum fades on angled hits (cos^focus) — high focus keeps ricochets alive
 * heat     : extra shove on the first disc struck            (Flame)
 * wave     : 360 degree shove of every bystander NEAR the first strike (Pulse) — both sides alike
 * energy   : squad price. A Heavy is dear on purpose: at 3 a row of them beat every mixed squad on Stages 6-9.
 */
export const KINDS = [
  { id: 'flame', name: 'Flame Striker', r: R_STD, m: 1.0, fr: 1.0, e: 0.86, impact: 1.0, carry: 0.45, focus: 3, heat: 0.42, energy: 2, base: 10 },
  { id: 'hydro', name: 'Hydro Glide', r: 0.068, m: 0.85, fr: 0.7, e: 0.86, impact: 0.82, carry: 0.42, focus: 3, energy: 2, base: 10 },
  { id: 'heavy', name: 'Heavy Anchor', r: 0.094, m: 2.3, fr: 1.0, e: 0.86, impact: 3.2, carry: 1, focus: 3, energy: 8, base: 15 },
  { id: 'volt', name: 'Volt Light', r: 0.058, m: 0.58, fr: 1.0, e: 0.95, impact: 0.38, carry: 0.45, focus: 12, energy: 1, base: 10 },
  { id: 'pulse', name: 'Pulse Support', r: 0.074, m: 1.1, fr: 1.0, e: 0.86, impact: 0.95, carry: 0.45, focus: 3, wave: { r: 0.34, power: 1.35 }, energy: 3, base: 10 },
  { id: 'ironclad', name: 'Heavy Ironclad', r: 0.125, m: 4.5, fr: 1.0, e: 0.8, impact: 3.0, carry: 0.45, focus: 3, grip: true, boss: true, energy: 0, base: 50 },
  { id: 'sovereign', name: 'Arena Sovereign', r: 0.12, m: 3.3, fr: 0.7, e: 0.84, impact: 2.6, carry: 0.45, focus: 3, quake: { r: 0.5, power: 2.2 }, boss: true, energy: 0, base: 60 },
];
export const KIND = Object.fromEntries(KINDS.map((k, i) => [k.id, i]));

/* ---------------------------------------------------------------- seeded rng -- */

const hash32 = (text) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return h >>> 0;
};

/** Isolated stream: rng(seed, 'ai') never shares state with rng(seed, 'stage') or rng(seed, 'fx'). */
export function rng(seed, stream) {
  let a = hash32(`${stream}:${seed}`);
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    /** Bell curve (mean 0, sd 1, hard limit ±3.46): 12-draw Irwin–Hall, no transcendental functions. */
    bell() {
      let s = -6;
      for (let i = 0; i < 12; i++) s += next();
      return s > 3.46 ? 3.46 : s < -3.46 ? -3.46 : s;
    },
  };
}

/** Rotate (x, y) by a small angle in radians with the exact rational parametrisation (length-preserving). */
export function turnBy(x, y, angle) {
  const t = angle * 0.5;
  const d = 1 / (1 + t * t);
  const c = (1 - t * t) * d;
  const s = 2 * t * d;
  return [x * c - y * s, x * s + y * c];
}

/* --------------------------------------------------------------------- world -- */

const FLOATS = 8;
const INTS = 7;

export class World {
  /** `arena` = { shape: 'square' | 'round', pit: number | 0, bumpers: [{x,y,r}], ice: [{x,y,r}] } */
  constructor(arena = {}) {
    const f = (this.f = new Float64Array(MAX_DISCS * FLOATS));
    const i32 = (this.i = new Int32Array(MAX_DISCS * INTS));
    const lane = (k) => f.subarray(k * MAX_DISCS, (k + 1) * MAX_DISCS);
    const ints = (k) => i32.subarray(k * MAX_DISCS, (k + 1) * MAX_DISCS);
    [this.x, this.y, this.vx, this.vy, this.r, this.m, this.fr, this.e] = [0, 1, 2, 3, 4, 5, 6, 7].map(lane);
    /** depth: 0 untouched, 1 struck by the flicked disc, 2+ struck through another disc (chain). hold: BRACED, LOOSE, SLIPPING. */
    [this.kind, this.side, this.alive, this.depth, this.hold, this.lostAt, this.lostBy] = [0, 1, 2, 3, 4, 5, 6].map(ints);
    this.n = 0;
    this.round = arena.shape === 'round';
    this.pit = arena.pit || 0; // corner notch: |x| > pit && |y| > pit is open air (0 = none)
    this.bumpers = arena.bumpers || [];
    this.ice = arena.ice || [];
    this.half = BOARD_EXTENT;
    this.rings = 0;
    this.shooter = -1;
    this.struck = 0;
    this.contacts = 0;
    this.fired = 0;
    this.tick = 0;
    this.moving = false;
    this.timedOut = false;
    this.capHits = 0;
    /** Set to an array to receive { type, ... } events; null (rollouts) costs nothing. */
    this.log = null;
    /** Test hook: called after every exact linear sub-advance with its duration. */
    this.onAdvance = null;
    this.nx = 0;
    this.ny = 0;
  }

  add(kind, side, x, y) {
    if (this.n >= MAX_DISCS) throw new Error(`World is full (${MAX_DISCS} discs)`);
    const k = KINDS[kind];
    if (!k) throw new Error(`Unknown disc kind ${kind}`);
    const i = this.n++;
    this.x[i] = x;
    this.y[i] = y;
    this.r[i] = k.r;
    this.m[i] = k.m;
    this.fr[i] = k.fr;
    this.e[i] = k.e;
    this.kind[i] = kind;
    this.side[i] = side;
    this.alive[i] = 1;
    this.lostAt[i] = -1;
    return i;
  }

  /** Fast clone for rollouts (static arena data is shared, never mutated by a rollout). */
  copyFrom(o) {
    this.f.set(o.f);
    this.i.set(o.i);
    this.n = o.n;
    this.round = o.round;
    this.pit = o.pit;
    this.bumpers = o.bumpers;
    this.ice = o.ice;
    this.half = o.half;
    this.rings = o.rings;
    this.shooter = o.shooter;
    this.struck = o.struck;
    this.contacts = o.contacts;
    this.fired = o.fired;
    this.tick = o.tick;
    this.moving = o.moving;
    this.timedOut = o.timedOut;
    this.capHits = o.capHits;
    return this;
  }

  count(side) {
    let c = 0;
    for (let i = 0; i < this.n; i++) if (this.alive[i] && this.side[i] === side) c++;
    return c;
  }

  /** Distance from a point to the nearest drop-off (negative = open air); outward normal lands in nx, ny. */
  edge(x, y, half = this.half) {
    const ax = x < 0 ? -x : x;
    const ay = y < 0 ? -y : y;
    const sx = x < 0 ? -1 : 1;
    const sy = y < 0 ? -1 : 1;
    let d;
    if (this.round) {
      const l = Math.sqrt(x * x + y * y);
      d = half - l;
      this.nx = l > 1e-9 ? x / l : 0;
      this.ny = l > 1e-9 ? y / l : 1;
    } else if (ax > ay) {
      d = half - ax;
      this.nx = sx;
      this.ny = 0;
    } else {
      d = half - ay;
      this.nx = 0;
      this.ny = sy;
    }
    const a = this.pit;
    if (a > 0 && a < half) {
      const px = a - ax;
      const py = a - ay;
      const q = px > 0 && py > 0 ? Math.sqrt(px * px + py * py) : px > py ? px : py;
      if (q < d) {
        d = q;
        if (px > 0 && py > 0) {
          this.nx = (sx * px) / q;
          this.ny = (sy * py) / q;
        } else {
          this.nx = px > py ? sx : 0;
          this.ny = px > py ? 0 : sy;
        }
      }
    }
    return d;
  }

  /** Start a flick. (ix, iy) is an impulse; v = J / m. Returns false when it is below the minimum flick. */
  launch(i, ix, iy) {
    if (i < 0 || i >= this.n || !this.alive[i]) throw new Error(`Cannot flick disc ${i}`);
    let j = Math.sqrt(ix * ix + iy * iy);
    if (!(j >= J_MIN * (1 - 1e-9))) return false;
    if (j > J_MAX) {
      ix *= J_MAX / j;
      iy *= J_MAX / j;
      j = J_MAX;
    }
    this.beginShot(i);
    this.vx[i] = ix / this.m[i];
    this.vy[i] = iy / this.m[i];
    this.moving = true;
    if (this.log) this.log.push({ type: 'flick', i, x: this.x[i], y: this.y[i], power: j / J_MAX, tick: 0 });
    return true;
  }

  beginShot(i) {
    this.shooter = i;
    this.struck = 0;
    this.contacts = 0;
    this.fired = 0;
    this.tick = 0;
    this.timedOut = false;
    this.depth.fill(0);
    this.hold.fill(BRACED);
  }

  /** Radial shove around disc `c` (Pulse strike, Sovereign quake). Symmetric: never asks whose disc it is. */
  shove(c, reach, power, skip = -1) {
    for (let i = 0; i < this.n; i++) {
      if (i === c || i === skip || !this.alive[i]) continue;
      const dx = this.x[i] - this.x[c];
      const dy = this.y[i] - this.y[c];
      const d = Math.sqrt(dx * dx + dy * dy);
      const gap = d - this.r[c] - this.r[i];
      if (gap >= reach || d < 1e-9) continue;
      const v = (power * (1 - (gap > 0 ? gap : 0) / reach)) / this.m[i];
      this.vx[i] += (dx / d) * v;
      this.vy[i] += (dy / d) * v;
      this.hold[i] = SLIPPING;
      if (i !== this.shooter && this.depth[i] === 0) this.depth[i] = 2;
      this.moving = true;
    }
    if (this.log) this.log.push({ type: 'wave', i: c, x: this.x[c], y: this.y[c], r: reach + this.r[c], tick: this.tick });
  }

  /** Arena Sovereign's end-of-turn quake. Settling restarts with a fresh 5 s budget. */
  quake(i) {
    const q = KINDS[this.kind[i]].quake;
    this.beginShot(-1);
    this.shove(i, q.r, q.power);
    return this.moving;
  }

  /** Remove the outermost ring. Returns the discs whose centers were standing on it. */
  collapse() {
    this.rings++;
    this.half = BOARD_EXTENT - TILE * this.rings;
    const lost = [];
    for (let i = 0; i < this.n; i++) {
      if (!this.alive[i] || this.edge(this.x[i], this.y[i]) > 0) continue;
      this._drop(i, 1);
      lost.push(i);
    }
    if (this.log) this.log.push({ type: 'collapse', ring: this.rings, lost });
    this.bumpers = this.bumpers.filter((b) => this.edge(b.x, b.y) > 0);
    return lost;
  }

  _drop(i, by) {
    this.alive[i] = 0;
    this.lostAt[i] = this.tick;
    this.lostBy[i] = by;
    if (this.log) this.log.push({ type: 'drop', i, x: this.x[i], y: this.y[i], vx: this.vx[i], vy: this.vy[i], by, tick: this.tick });
    this.vx[i] = 0;
    this.vy[i] = 0;
  }

  /** Advance one 120 Hz tick. */
  step() {
    const { n, x, y, vx, vy, r, alive } = this;
    this.tick++;
    let live = false;
    for (let i = 0; i < n; i++) if (alive[i] && (vx[i] !== 0 || vy[i] !== 0)) live = this._brake(i) || live;

    let left = DT;
    for (let pass = 0; live; pass++) {
      if (pass === MAX_EVENTS) {
        this.capHits++; // hold the remainder of this tick still rather than ever stepping through a disc
        break;
      }
      let best = left;
      let what = 0; // 1 disc, 2 bumper, 3 edge
      let a = -1;
      let b = -1;
      for (let i = 0; i < n; i++) {
        if (!alive[i]) continue;
        const ux = vx[i];
        const uy = vy[i];
        if (ux === 0 && uy === 0) continue;
        const px = x[i];
        const py = y[i];
        for (let j = 0; j < n; j++) {
          if (j === i || !alive[j]) continue;
          const wx = vx[j];
          const wy = vy[j];
          if (j < i && (wx !== 0 || wy !== 0)) continue; // that pair was tested from j
          const dx = x[j] - px;
          const dy = y[j] - py;
          const rx = wx - ux;
          const ry = wy - uy;
          const q = dx * rx + dy * ry;
          if (q >= 0) continue;
          const s = r[i] + r[j];
          const c = dx * dx + dy * dy - s * s;
          if (c > -2 * q * best) continue;
          let t = 0;
          if (c <= 0) {
            if (pass > 5 && q > -RESTING * s) continue; // squeezed discs at rest against each other
          } else {
            const v2 = rx * rx + ry * ry;
            const h = q * q - v2 * c;
            if (h < 0) continue;
            t = (-q - Math.sqrt(h)) / v2;
          }
          if (t < best) {
            best = t;
            what = 1;
            a = i;
            b = j;
          }
        }
        for (let k = 0; k < this.bumpers.length; k++) {
          const p = this.bumpers[k];
          const dx = p.x - px;
          const dy = p.y - py;
          const q = -(dx * ux + dy * uy);
          if (q >= 0) continue;
          const s = r[i] + p.r;
          const c = dx * dx + dy * dy - s * s;
          if (c > -2 * q * best) continue;
          let t = 0;
          if (c <= 0) {
            if (pass > 5 && q > -RESTING * s) continue;
          } else {
            const v2 = ux * ux + uy * uy;
            const h = q * q - v2 * c;
            if (h < 0) continue;
            t = (-q - Math.sqrt(h)) / v2;
          }
          if (t < best) {
            best = t;
            what = 2;
            a = i;
            b = k;
          }
        }
        const t = this._exit(px, py, ux, uy);
        if (t < best) {
          best = t;
          what = 3;
          a = i;
        }
      }
      for (let i = 0; i < n; i++) {
        if (!alive[i]) continue;
        x[i] += vx[i] * best;
        y[i] += vy[i] * best;
      }
      if (this.onAdvance) this.onAdvance(best);
      left -= best;
      if (what === 0) break;
      if (what === 1) this._hit(a, b, pass);
      else if (what === 2) this._bounce(a, this.bumpers[b], pass);
      else this._drop(a, 0);
    }

    live = false;
    for (let i = 0; i < n; i++) if (alive[i] && (vx[i] !== 0 || vy[i] !== 0)) live = true;
    if (live && this.tick >= SETTLE_TICKS) {
      vx.fill(0);
      vy.fill(0);
      this.timedOut = true;
      live = false;
    }
    this.moving = live;
    return live;
  }

  /** Friction, ice, boss grip and sleep snap. Returns whether the disc still moves. */
  _brake(i) {
    let ux = this.vx[i];
    let uy = this.vy[i];
    const px = this.x[i];
    const py = this.y[i];
    let mu = this.fr[i];
    for (let k = 0; k < this.ice.length; k++) {
      const p = this.ice[k];
      const dx = px - p.x;
      const dy = py - p.y;
      if (dx * dx + dy * dy < p.r * p.r) {
        mu *= ICE_FRICTION;
        break;
      }
    }
    if (KINDS[this.kind[i]].grip) {
      const hold = this.hold[i];
      if (hold === SLIPPING) mu *= SKID;
      else if (this.edge(px, py) < GRIP_BAND) {
        const out = ux * this.nx + uy * this.ny;
        if (out > 0) {
          // Claws dig in against a push straight at the nearest edge; sliding along the edge is untouched.
          let keep = out - (GRIP_A + GRIP_B * out) * GRIP_HOLD[hold] * DT;
          if (keep < 0) keep = 0;
          ux += this.nx * (keep - out);
          uy += this.ny * (keep - out);
          if (this.log) this.log.push({ type: 'grip', i, x: px, y: py, nx: this.nx, ny: this.ny, tick: this.tick });
        }
      }
    }
    const s = Math.sqrt(ux * ux + uy * uy);
    const t = s - (FRICTION_A + FRICTION_B * s) * mu * DT;
    if (t <= V_SLEEP) {
      this.vx[i] = 0;
      this.vy[i] = 0;
      return false;
    }
    this.vx[i] = ux * (t / s);
    this.vy[i] = uy * (t / s);
    return true;
  }

  /** Time until this center leaves the board along a straight line (Infinity when it stays). */
  _exit(px, py, ux, uy) {
    const h = this.half;
    let t = Infinity;
    if (this.round) {
      const v2 = ux * ux + uy * uy;
      const q = px * ux + py * uy;
      const c = px * px + py * py - h * h;
      const s = q * q - v2 * c;
      if (s >= 0) {
        const k = (Math.sqrt(s) - q) / v2;
        t = k > 0 ? k : 0;
      } else if (c > 0) t = 0;
    } else {
      const tx = ux > 0 ? (h - px) / ux : ux < 0 ? (-h - px) / ux : Infinity;
      const ty = uy > 0 ? (h - py) / uy : uy < 0 ? (-h - py) / uy : Infinity;
      t = tx < ty ? tx : ty;
      if (t < 0) t = 0;
    }
    const a = this.pit;
    if (a > 0 && a < h) {
      // Entering an open corner: both |x| and |y| beyond the notch lines. All four corners, a long ray may cross the board.
      for (let c = 0; c < 4; c++) {
        const sx = c & 1 ? 1 : -1;
        const sy = c & 2 ? 1 : -1;
        const qx = sx * px;
        const qy = sy * py;
        const wx = sx * ux;
        const wy = sy * uy;
        const ex = qx > a ? 0 : wx > 0 ? (a - qx) / wx : Infinity;
        const ey = qy > a ? 0 : wy > 0 ? (a - qy) / wy : Infinity;
        const k = ex > ey ? ex : ey;
        if (k < t && qx + wx * k >= a - 1e-12 && qy + wy * k >= a - 1e-12) t = k;
      }
    }
    return t;
  }

  _hit(a, b, pass) {
    const { x, y, vx, vy, m } = this;
    const s = this.shooter;
    if (b === s) {
      b = a;
      a = s; // the flicked disc is always `a`
    }
    const dx = x[b] - x[a];
    const dy = y[b] - y[a];
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = dx / d;
    const ny = dy / d;
    const va = vx[a] * nx + vy[a] * ny;
    const vb = vx[b] * nx + vy[b] * ny;
    const u = va - vb;
    if (u <= 0) return;
    const ea = this.e[a];
    const eb = this.e[b];
    const e = u < SOFT_CONTACT || pass > 24 ? 0 : ea > eb ? ea : eb;
    const jn = ((1 + e) * u * m[a] * m[b]) / (m[a] + m[b]);
    let gain = 1;
    let first = false;
    const k = KINDS[this.kind[a]];
    if (a === s && va > 0) {
      // Only a strike the flicked disc itself drives; being bumped while it rests is plain physics.
      first = (this.struck & (1 << b)) === 0;
      gain = first || k.impact < 1 ? k.impact : 1; // a strong strike counts once per target
      if (gain > 1) gain = 1 + (gain - 1) * (m[b] > m[a] ? m[a] / m[b] : 1) * (u < SLAM ? u / SLAM : 1);
    }
    let na = va - jn / m[a];
    let nb = vb + (jn * gain) / m[b];
    if (first) {
      if (this.contacts === 0 && k.heat) nb += k.heat / m[b];
      const speed = Math.sqrt(vx[a] * vx[a] + vy[a] * vy[a]);
      let w = va / speed; // 1 = dead straight
      let fade = 1;
      for (let i = 0; i < k.focus; i++) fade *= w;
      w = k.carry * va * (fade > 0 ? fade : 0);
      const cap = nb * 0.9;
      if (w > cap) w = cap;
      if (na < w) na = w;
    }
    vx[a] += nx * (na - va);
    vy[a] += ny * (na - va);
    vx[b] += nx * (nb - vb);
    vy[b] += ny * (nb - vb);

    if (first) {
      this.struck |= 1 << b;
      this.contacts++;
      if (this.depth[b] === 0) this.depth[b] = this.contacts;
      if (k.impact >= 2) {
        if (this.hold[b] === BRACED) this.hold[b] = LOOSE;
      } else {
        this.edge(x[b], y[b]);
        if (nx * this.nx + ny * this.ny < SIDE_ON) this.hold[b] = SLIPPING;
      }
    } else if (a !== s) {
      const da = this.depth[a];
      const db = this.depth[b];
      if (da > 0 && db === 0) this.depth[b] = da + 1;
      else if (db > 0 && da === 0) this.depth[a] = db + 1;
      this.hold[a] = this.hold[b] = SLIPPING;
    }
    if (this.log && u > 0.02) {
      const at = this.r[a];
      this.log.push({ type: 'hit', i: a, j: b, x: x[a] + nx * at, y: y[a] + ny * at, nx, ny, u, first, order: this.contacts, tick: this.tick });
    }
    if (first && k.wave && !this.fired) {
      this.fired = 1;
      this.shove(a, k.wave.r, k.wave.power, b); // the struck disc already took the hit itself
    } else if (first && k.heat && this.contacts === 1 && this.log) {
      this.log.push({ type: 'heat', i: b, x: x[a] + nx * this.r[a], y: y[a] + ny * this.r[a], nx, ny, tick: this.tick });
    }
  }

  _bounce(a, p, pass) {
    const { x, y, vx, vy } = this;
    const dx = p.x - x[a];
    const dy = p.y - y[a];
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = dx / d;
    const ny = dy / d;
    const u = vx[a] * nx + vy[a] * ny;
    if (u <= 0) return;
    const j = (1 + (u < SOFT_CONTACT || pass > 24 ? 0 : BUMPER_E)) * u;
    vx[a] -= nx * j;
    vy[a] -= ny * j;
    if (this.log && u > 0.02) this.log.push({ type: 'bumper', i: a, x: p.x - nx * p.r, y: p.y - ny * p.r, bx: p.x, by: p.y, nx, ny, u, tick: this.tick });
  }

  /** Run until everything rests (hard stop at the 5 s budget). */
  settle() {
    while (this.moving) this.step();
    return this;
  }

  /** FNV-1a over the exact bits of the state: equal hash = bit-identical simulation. */
  hash() {
    const bytes = new Uint8Array(this.f.buffer, this.f.byteOffset, MAX_DISCS * 4 * 8);
    let h = 2166136261;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619);
    for (let i = 0; i < this.n; i++) h = Math.imul(h ^ (this.alive[i] + i * 2 + this.lostAt[i] * 64), 16777619);
    return (h >>> 0).toString(16).padStart(8, '0');
  }
}

/* --------------------------------------------------------------------- reach -- */

const reachCache = new Map();

/**
 * How far a lone disc travels on bare, endless board for a given pull (0..1 of J_MAX), measured by running the real tick.
 */
export function reachOf(kind, pull = 1) {
  const key = kind * 1000 + Math.round(pull * 100);
  if (!reachCache.has(key)) {
    const w = new World({ shape: 'round' });
    w.half = 1e6;
    w.add(kind, 0, 0, 0);
    w.launch(0, (Math.round(pull * 100) / 100) * J_MAX, 0);
    w.settle();
    reachCache.set(key, w.x[0]);
  }
  return reachCache.get(key);
}

/**
 * Radius of the hint ring: the longest slide disc i could make from where it stands, at full pull, in any direction.
 * Ice makes one direction longer than another; the ring stays a single circle, so it promises "never past here" and
 * gives away neither a direction nor where a shot will stop.
 */
export function reachFrom(world, i) {
  let far = reachOf(world.kind[i]);
  if (!world.ice.length) return far;
  const [x, y] = [world.x[i], world.y[i]];
  const lone = new World({ shape: 'round', ice: world.ice });
  lone.half = 1e6;
  lone.add(world.kind[i], 0, x, y);
  for (let k = 0, ux = 1, uy = 0; k < 126; k++, [ux, uy] = turnBy(ux, uy, 0.05)) {
    [lone.x[0], lone.y[0]] = [x, y];
    lone.launch(0, ux * J_MAX, uy * J_MAX);
    lone.settle();
    const [dx, dy] = [lone.x[0] - x, lone.y[0] - y];
    far = Math.max(far, Math.sqrt(dx * dx + dy * dy));
  }
  return far;
}

/** Travel of a resting target after a straight full-power hit across `gap` (rim to rim) on open board. */
export function knockbackOf(shooter, target, gap = 0.1) {
  const w = new World({ shape: 'round' });
  w.half = 1e6;
  w.add(shooter, 0, 0, 0);
  const x0 = KINDS[shooter].r + KINDS[target].r + gap;
  w.add(target, 1, x0, 0);
  w.launch(0, J_MAX, 0);
  w.settle();
  return { target: w.x[1] - x0, shooter: w.x[0], forward: w.x[0] - gap };
}

/* ------------------------------------------------------------------- aim aid -- */

/**
 * Everything the aim overlay may know: direction in, first contact out. Pull strength is deliberately not a parameter,
 * so no caller can draw a stopping point, a distance or a second bounce from it.
 */
export function aimPreview(world, i, dx, dy) {
  const l = Math.sqrt(dx * dx + dy * dy);
  if (l < 1e-9) return null;
  const ux = dx / l;
  const uy = dy / l;
  const { x, y, r, alive, n } = world;
  let best = Infinity;
  let hit = -1;
  let post = null;
  const cast = (cx, cy, rr) => {
    const qx = cx - x[i];
    const qy = cy - y[i];
    const q = qx * ux + qy * uy;
    if (q <= 0) return Infinity;
    const c = qx * qx + qy * qy - rr * rr;
    const h = q * q - c;
    return h < 0 ? Infinity : Math.max(0, q - Math.sqrt(h));
  };
  for (let j = 0; j < n; j++) {
    if (j === i || !alive[j]) continue;
    const t = cast(x[j], y[j], r[i] + r[j]);
    if (t < best) {
      best = t;
      hit = j;
    }
  }
  for (const p of world.bumpers) {
    const t = cast(p.x, p.y, r[i] + p.r);
    if (t < best) {
      best = t;
      hit = -1;
      post = p;
    }
  }
  if (world._exit(x[i], y[i], ux, uy) < best) return { ux, uy, hit: -1, post: null }; // it would drop before touching anything
  if (hit < 0) return { ux, uy, hit: -1, post };
  const cx = x[i] + ux * best;
  const cy = y[i] + uy * best;
  const nx = (x[hit] - cx) / (r[i] + r[hit]);
  const ny = (y[hit] - cy) / (r[i] + r[hit]);
  return { ux, uy, hit, post: null, cx, cy, nx, ny };
}
