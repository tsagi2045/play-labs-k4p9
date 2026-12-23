/**
 * match.js — one stage as a pure state machine: strict 1:1 turns, photo-finish, sudden death, kill-gated score.
 *
 * The browser and verify-ai.mjs drive this same class, so what the tests prove is what the player plays.
 *
 *   'aim' (player flicks) -> 'roll' -> 'foe' (telegraphed disc flicks) -> 'roll' -> end of full turn -> 'aim' ...
 *   -> 'over' once a side has zero discs and the board has come to rest
 */
import { KINDS, RIM_BAND, World, rng } from './physics-13to1.js';
import { HOME, MAX_SQUAD, canPlace, layout, squadFits } from './stages-10.js';

export const PLAYER = 0;
export const FOE = 1;
/** Full turns a cracked ring stays standing. */
export const CRACK_TURNS = 2;

/** Legal Home Zone spot closest to (x, y) for one more disc of this kind, or null when the zone is full. */
export function freeSpot(world, kind, x = 0, y = 0.56) {
  const r = KINDS[kind].r + 0.012;
  let best = null;
  let near = Infinity;
  for (let py = HOME.top + 0.02; py <= HOME.bottom; py += 0.03) for (let px = -HOME.x; px <= HOME.x; px += 0.03) {
    const d = (px - x) ** 2 + 2 * (py - y) ** 2;
    if (d < near && canPlace(world, px, py, r)) [best, near] = [{ x: px, y: py }, d];
  }
  return best;
}

/** Set up a wish list of discs on a stage: whatever the squad rules allow, each on its own spot or the nearest free one. */
export function muster(wish, stage, shape, seed) {
  const plan = layout(stage, shape, seed);
  const w = new World(plan.arena);
  for (const d of plan.foes) w.add(d.kind, FOE, d.x, d.y);
  const list = [];
  for (const d of wish) {
    if (!squadFits(stage, [...list.map((q) => q.kind), d.kind])) continue;
    const spot = canPlace(w, d.x, d.y, KINDS[d.kind].r) ? d : freeSpot(w, d.kind, d.x, d.y);
    if (!spot) continue;
    w.add(d.kind, PLAYER, spot.x, spot.y);
    list.push({ kind: d.kind, x: spot.x, y: spot.y });
  }
  return list;
}

/** A formation the player made travels to the next stage; what that stage's own squad has and this one lacks fills the new slots. */
export function carryOver(kept, stage, shape, seed) {
  const lacks = layout(stage, shape, seed).squad;
  for (const d of kept) {
    const i = lacks.findIndex((q) => q.kind === d.kind);
    if (i >= 0) lacks.splice(i, 1);
  }
  return muster([...kept, ...lacks], stage, shape, seed);
}

export class Match {
  /**
   * `brain` supplies pickActor(match) and planShot(match, i) for the foe side.
   * `squad` overrides the default formation; `attempt` only changes the AI's error stream (a Rebuy keeps the board).
   */
  constructor({ stage, shape = 'square', seed = 1, attempt = 0, squad = null, brain, log = null }) {
    const plan = layout(stage, shape, seed);
    this.stage = stage;
    this.shape = shape;
    this.seed = seed;
    this.attempt = attempt;
    this.brain = brain;
    this.ai = this._dice();
    this.world = new World(plan.arena);
    this.world.log = log;
    this.log = log;
    for (const d of squad || plan.squad) this.world.add(d.kind, PLAYER, d.x, d.y);
    this.squadSize = this.world.n;
    if (this.squadSize < 1 || this.squadSize > MAX_SQUAD) throw new Error(`Squad must hold 1-${MAX_SQUAD} discs`);
    for (const d of plan.foes) this.world.add(d.kind, FOE, d.x, d.y);

    this.phase = 'aim';
    this.turn = 1; // full turns: player flick + foe flick
    this.flicks = [0, 0];
    this.locked = false; // formation locks on Shot 1
    this.active = PLAYER;
    this.beat = 'flick';
    this.shooter = -1;
    this.lastFoe = -1;
    this.stall = 0; // consecutive full turns without an elimination
    this.crack = 0; // full turns until the cracked ring falls (0 = sound)
    this.fell = false;
    this.result = null; // 'win' | 'loss', locked the tick it happens
    this.lockedAt = null;
    this.score = 0;
    this.feat = null;
    this.standing = this._alive();
    this.before = this._alive();
    this.rimStart = false;
    this.next = brain.pickActor(this);
    this.told = this.next; // the disc that pulsed before the current player flick
  }

  /** The foe's dice, always from the top. */
  _dice() {
    return rng(this.seed, `ai:${this.stage.n}:${this.attempt}`);
  }

  _alive() {
    return Array.from(this.world.alive.subarray(0, this.world.n));
  }

  get sovereign() {
    const w = this.world;
    for (let i = this.squadSize; i < w.n; i++) if (w.alive[i] && KINDS[w.kind[i]].quake) return i;
    return -1;
  }

  /** Move a squad disc inside the Home Zone (before Shot 1 only). */
  place(i, x, y) {
    const w = this.world;
    if (this.locked || this.phase !== 'aim' || w.side[i] !== PLAYER || !canPlace(w, x, y, w.r[i], i)) return false;
    w.x[i] = x;
    w.y[i] = y;
    return true;
  }

  /** The formation changed: announce again. Fresh dice, so only where discs stand matters, not how often they moved. */
  retell() {
    if (this.locked) return;
    this.ai = this._dice();
    this.next = this.told = this.brain.pickActor(this);
  }

  /** One flick by whoever's turn it is. Same entry point and same physics call for both sides. Returns false below min power. */
  flick(i, ix, iy) {
    const w = this.world;
    const side = this.phase === 'aim' ? PLAYER : this.phase === 'foe' ? FOE : -1;
    if (side < 0) throw new Error(`No flick allowed in phase "${this.phase}"`);
    if (w.side[i] !== side || !w.alive[i]) throw new Error(`Disc ${i} may not flick now`);
    if (side === FOE && i !== this.next) throw new Error('Only the telegraphed disc may act');
    const rim = w.edge(w.x[i], w.y[i]) > RIM_BAND;
    if (!w.launch(i, ix, iy)) return false;
    this.before = this._alive();
    this.locked = true;
    this.active = side;
    this.shooter = i;
    this.rimStart = rim;
    this.flicks[side]++;
    this.feat = null;
    this.beat = 'flick';
    this.phase = 'roll';
    return true;
  }

  /** One 120 Hz tick. */
  step() {
    if (this.phase !== 'roll') return false;
    this.world.step();
    this._judge();
    if (!this.world.moving) this._rest();
    return true;
  }

  /** Photo-finish. Both sides are read after the whole tick, so a same-tick double wipe goes to the player. */
  _judge() {
    if (this.result) return;
    const foes = this.world.count(FOE);
    const mine = foes ? this.world.count(PLAYER) : 1;
    if (foes && mine) return;
    this.result = foes ? 'loss' : 'win';
    this.lockedAt = { turn: this.turn, side: this.active, beat: this.beat };
    if (this.log) this.log.push({ type: 'lock', result: this.result });
  }

  _rest() {
    if (this.beat === 'flick' && this.active === PLAYER) this._score();
    if (this.result) {
      this.phase = 'over';
      return;
    }
    if (this.active === PLAYER) {
      this.phase = 'foe';
      if (!this.world.alive[this.next]) {
        this.next = this.brain.pickActor(this); // the announced disc fell: announce its replacement
        if (this.log) this.log.push({ type: 'retell', i: this.next });
      }
      return;
    }
    if (this.beat === 'flick') {
      this.lastFoe = this.shooter;
      const boss = this.sovereign;
      if (boss >= 0) {
        this.beat = 'quake';
        if (this.world.quake(boss)) return; // stays in 'roll' until the shove settles
      }
    }
    this._endTurn();
  }

  _endTurn() {
    const now = this._alive();
    this.stall = now.some((a, i) => a !== this.standing[i]) ? 0 : this.stall + 1;
    if (this.crack > 0 && --this.crack === 0) {
      this.beat = 'collapse';
      this.fell = true;
      this.stall = 0;
      this.world.collapse();
      this._judge();
      if (this.result) {
        this.phase = 'over';
        return;
      }
    }
    if (this.crack === 0 && this.stall >= (this.fell ? this.stage.again : this.stage.stall)) {
      this.crack = CRACK_TURNS;
      if (this.log) this.log.push({ type: 'crack', ring: this.world.rings + 1 });
    }
    this.standing = this._alive();
    this.turn++;
    this.phase = 'aim';
    this.next = this.told = this.brain.pickActor(this);
  }

  /** Base x Mult, paid only by a player flick that knocks off at least one enemy. Collapse and foe turns pay 0. */
  _score() {
    const w = this.world;
    const downed = [];
    for (let i = this.squadSize; i < w.n; i++) if (this.before[i] && !w.alive[i]) downed.push(i);
    if (!downed.length) return;
    const base = downed.reduce((sum, i) => sum + KINDS[w.kind[i]].base, 0);
    const multi = downed.length - 1;
    const chain = downed.filter((i) => w.depth[i] >= 2).length;
    const s = this.shooter;
    const rim = this.rimStart && w.alive[s] && w.edge(w.x[s], w.y[s]) < RIM_BAND ? 1 : 0;
    const mult = 1 + multi + chain + rim;
    this.score += base * mult;
    this.feat = { base, mult, points: base * mult, multi, chain, rim, downed };
    if (this.log) this.log.push({ type: 'score', ...this.feat });
  }

  /** Foe turn: the announced disc's shot (same launch rules as the player). */
  foeShot() {
    if (this.phase !== 'foe') throw new Error('Not the foe turn');
    return { i: this.next, ...this.brain.planShot(this, this.next) };
  }

  /** Run the current motion to rest without rendering. */
  finishRoll() {
    while (this.phase === 'roll') this.step();
    return this;
  }
}
