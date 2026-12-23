/**
 * app.js — the director: input, clocks, impact feel and the run flow around match.js.
 *
 * Rules live in match.js. This file only decides WHEN a tick happens and how it looks, so the browser plays exactly
 * what verify-ai.mjs tests. URL options: ?stage=5&theme=frost&shape=round&seed=7&watch&ring&speed=2&mute
 */
import { TAU, clamp, hash, lerp, smooth } from './gl.js';
import { DT, J_MAX, J_MIN, KINDS, rng } from './physics-13to1.js';
import { HOME, LAST_STAGE, STAGES, energyOf, squadFits } from './stages-10.js';
import { FOE, Match, PLAYER, carryOver, freeSpot } from './match.js';
import { PLAYER_SKILL, brain, planPlayer } from './enemy-ai.js';
import { aimCues, gestureCues, reachRing, turnRings } from './telegraph.js';
import { RING_FALL, createRenderer } from './renderer.js';
import { SIDE_COLORS, THEMES, THEME_IDS } from './themes.js';
import { ELEMENT } from './discs.js';
import { createCast } from './cast.js';
import { createFx } from './fx.js';
import { createHud } from './hud.js';
import { createSfx } from './sfx.js';

/* Drag feel, in board units measured on the board plane. */
const DEAD_ZONE = 0.045;
const FULL_PULL = 0.5;
const GRAB = 0.055; // extra reach around a disc when grabbing it
/* Pacing, in seconds. */
const FOE_PAUSE = 0.35;
const WATCH_PAUSE = 0.55;
const WIND_UP = 0.26;
const RETELL = 0.65;
const QUAKE_CHARGE = 0.38;
const WIN_SLOW = 1.0;
const LOSS_SLOW = 0.6;
const CARD_DELAY = 0.45; // board at rest -> result card
const CARD_DELAY_FEAT = 1.3; // the same after a scoring flick: its badges are read first
const WATCH_NEXT = 1.25; // card up -> next stage, in Watch mode
const RING_GROW = 0.38; // the hint ring spreads out from its disc, so it reads as "this far"

const url = new URLSearchParams(location.search);
const pickNumber = (key, lo, hi, fallback) => {
  const n = Number.parseInt(url.get(key), 10);
  return n >= lo && n <= hi ? n : fallback;
};
const state = {
  theme: THEMES[url.get('theme')] ? url.get('theme') : 'obsidian',
  shape: url.get('shape') === 'round' ? 'round' : 'square',
  ring: url.has('ring'),
  watch: url.has('watch'),
  speed: pickNumber('speed', 1, 2, 1),
  seed: pickNumber('seed', 1, 1e9, 1),
  stage: pickNumber('stage', 1, LAST_STAGE, 1),
  start: 1,
  attempt: 0,
  banked: 0,
  mode: 'flick',
  squads: {},
};
state.start = state.stage;

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = document.getElementById('stage');
const fx = createFx(rng(1, 'fx').next);
const cast = createCast();
const sfx = createSfx();
const hud = createHud({
  stage: (n) => jump(n),
  theme: (id) => dress(id),
  shape: (shape) => reshape(shape),
  ring: () => toggle('ring'),
  watch: () => toggle('watch'),
  speed: (n) => { state.speed = n; sfx.ui(); },
  mute: () => { sfx.mute(!sfx.muted); sfx.ui(); },
  restart: () => newRun(),
  mode: (m) => setMode(m),
  add: (kind) => editSquad((list) => {
    const spot = freeSpot(match.world, kind);
    return spot ? [...list, { kind, ...spot }] : [];
  }),
  drop: (kind) => editSquad((list) => list.toSpliced(list.findLastIndex((d) => d.kind === kind), 1)),
  go: () => go(),
});

let renderer = null;
let match = null;
let log = [];
let pilot = null; // error stream of the Watch-mode player hand
let picked = -1;
let hover = -1;
let drag = null;
let result = null;
let beat = { t: 0, pause: 0, plan: null }; // whichever side the computer is moving
let quake = null;
let falling = [];
const posts = new Map(); // bumper glow
let reach = null; // hint ring of the selected disc: { key, ring, since }

/* Clocks and camera feel. `t` is on-screen time (slows down with the action); `real` never does. */
let real = 0;
let t = 0;
let acc = 0;
let hold = 0;
let stops = 0;
let slow = 0;
let loose = 0;
let shownCrack = 0;
let rumble = 0;
let shake = 0;
let zoom = 1;
let flash = 0;
let drain = 0;
let idle = 0;
let gripAt = 0;

/* ------------------------------------------------------------------ run flow -- */

const stage = () => STAGES[state.stage - 1];
const alive = (i) => i >= 0 && i < match.world.n && match.world.alive[i] === 1;
const myTurn = () => match.phase === 'aim' && !state.watch && !result;
const canEdit = () => myTurn() && !match.locked;
const cardUp = () => Boolean(result) && result.t > result.wait;

function deal({ enter = true } = {}) {
  log = [];
  match = new Match({ stage: stage(), shape: state.shape, seed: state.seed, attempt: state.attempt, squad: state.squads[state.stage] || null, brain, log });
  pilot = rng(state.seed, `pilot:${state.stage}:${state.attempt}`);
  cast.reset(match.world, t, enter);
  drag = result = quake = null;
  hover = -1;
  picked = Math.min(Math.max(picked, 0), match.squadSize - 1);
  beat = { t: 0, pause: WATCH_PAUSE, plan: null };
  acc = hold = stops = slow = loose = shownCrack = rumble = shake = flash = drain = idle = 0;
  falling = [];
  posts.clear();
  reach = null;
  if (enter) {
    fx.clear();
    hud.clearPops();
    renderer.clearLights();
    picked = nearestToCentre();
    state.mode = 'flick';
  }
}

function newRun() {
  state.seed++;
  Object.assign(state, { stage: state.start, attempt: 0, banked: 0, squads: {} });
  sfx.ui();
  deal();
}

/** Jumping to a stage makes it the start of a new run, so R brings you back to it. */
function jump(n) {
  state.start = n;
  Object.assign(state, { stage: n, attempt: 0, banked: 0, squads: {} });
  sfx.ui();
  deal();
}

/**
 * Main button of the result card. Win: next stage. Loss: Rebuy, the same board and squad with new dice for the foe's hand.
 * Does nothing until the card is up, so a key pressed in the heat of the last flick can never throw a run away.
 */
function go() {
  if (!cardUp()) return;
  if (result.win && result.last) return newRun();
  if (result.win) {
    state.banked += match.score;
    const kept = state.squads[state.stage];
    state.stage++;
    state.attempt = 0;
    if (kept) state.squads[state.stage] = carryOver(kept, stage(), state.shape, state.seed);
  } else state.attempt++;
  sfx.ui();
  deal();
}

function toggle(key) {
  state[key] = !state[key];
  sfx.ui();
  if (key !== 'watch') return; // the hint ring may be switched in the middle of a pull: that is how to compare the two
  dropDrag();
  if (match.phase === 'aim') beat = { t: 0, pause: WATCH_PAUSE, plan: null }; // a foe already winding up keeps its shot
}

function dress(id) {
  state.theme = id;
  hud.paint(THEMES[id].css);
  sfx.ui();
}

function reshape(shape) {
  if (shape === state.shape) return;
  state.shape = shape;
  state.squads = {};
  sfx.ui();
  deal();
}

function setMode(mode) {
  if (mode === 'place' && !canEdit()) return;
  dropDrag();
  state.mode = mode;
  sfx.ui();
}

/* --------------------------------------------------------------- squad editing -- */

const squadNow = () => Array.from({ length: match.squadSize }, (_, i) => ({ kind: match.world.kind[i], x: match.world.x[i], y: match.world.y[i] }));

/** Rebuild the board with an edited squad; an empty one, or one the stage's squad rules forbid, is refused. */
function editSquad(change) {
  if (!canEdit()) return;
  const list = change(squadNow());
  if (!list.length || !squadFits(stage(), list.map((d) => d.kind))) return void sfx.deny();
  state.squads[state.stage] = list;
  sfx.ui();
  deal({ enter: false });
}

const nearestToCentre = () => {
  let best = -1;
  for (let i = 0; i < match.squadSize; i++) if (alive(i) && (best < 0 || Math.abs(match.world.x[i]) < Math.abs(match.world.x[best]))) best = i;
  return best;
};

/* ----------------------------------------------------------------------- input -- */

const at = (e) => renderer.pick(e.clientX, e.clientY);

function friendAt([x, y]) {
  let best = -1;
  let near = Infinity;
  for (let i = 0; i < match.squadSize; i++) {
    const d = Math.hypot(match.world.x[i] - x, match.world.y[i] - y) - match.world.r[i];
    if (alive(i) && d < GRAB && d < near) [best, near] = [i, d];
  }
  return best;
}

/** A disc being placed already stands on its last legal spot: make that the formation. */
function placed(i) {
  state.squads[state.stage] = squadNow();
  match.retell();
  sfx.clack(match.world.x[i], 0.15, match.world.m[i]);
}

/** Call the drag off as if it never began: no shot, and a disc being placed returns to where it stood. */
function dropDrag() {
  if (drag && drag.type === 'place' && match.place(drag.i, ...drag.home)) cast.snap(match.world, drag.i);
  drag = null;
}

// Browsers keep sound off until the page is touched, and any touch will do: a button counts as much as the board.
for (const type of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(type, () => sfx.unlock(), true);

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || drag) return dropDrag(); // a second finger calls the pull off
  if (!myTurn()) return;
  const p = at(e);
  const i = friendAt(p);
  if (state.mode === 'place') {
    if (i < 0) return;
    picked = i;
    const home = [match.world.x[i], match.world.y[i]];
    drag = { type: 'place', id: e.pointerId, i, home, dx: home[0] - p[0], dy: home[1] - p[1], x: home[0], y: home[1], ok: true };
  } else {
    if (i >= 0) picked = i;
    if (!alive(picked)) return;
    drag = { type: 'pull', id: e.pointerId, from: [e.clientX, e.clientY], ux: 0, uy: -1, pull: 0, notch: 0 };
  }
  idle = 0;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (!drag) {
    hover = myTurn() ? friendAt(at(e)) : -1;
    return;
  }
  if (e.pointerId !== drag.id) return;
  if (e.buttons & ~1) return dropDrag(); // so does the right button: mid-drag it arrives as a move, not as a press
  const p = at(e);
  if (drag.type === 'place') {
    [drag.x, drag.y] = [p[0] + drag.dx, p[1] + drag.dy];
    drag.ok = match.place(drag.i, drag.x, drag.y);
    if (drag.ok) cast.snap(match.world, drag.i);
    return;
  }
  // Slingshot, relative to where the press began: works from anywhere on screen. Both ends are read through the same
  // camera, so a board still gliding into place cannot pull the cord by itself.
  const from = renderer.pick(...drag.from);
  const dx = from[0] - p[0];
  const dy = from[1] - p[1];
  const l = Math.hypot(dx, dy);
  drag.pull = clamp((l - DEAD_ZONE) / (FULL_PULL - DEAD_ZONE));
  if (l > 1e-6) [drag.ux, drag.uy] = [dx / l, dy / l];
  const notch = Math.floor(drag.pull * 12);
  if (notch > drag.notch) sfx.ratchet(match.world.x[picked], drag.pull);
  drag.notch = notch;
});

canvas.addEventListener('pointerup', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  if (d.type === 'place') return placed(d.i);
  if (d.pull <= 0 || !myTurn() || !alive(picked)) return; // inside the dead zone: the shot is called off
  const j = J_MIN + (J_MAX - J_MIN) * d.pull;
  fire({ i: picked, ix: d.ux * j, iy: d.uy * j });
});

canvas.addEventListener('pointercancel', dropDrag);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('blur', dropDrag);

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  const key = e.key.toLowerCase();
  const onButton = document.activeElement instanceof HTMLButtonElement;
  if (/^[0-9]$/.test(key)) jump(key === '0' ? 10 : Number(key));
  else if (key === 'r') newRun();
  else if (key === 't') dress(THEME_IDS[(THEME_IDS.indexOf(state.theme) + 1) % THEME_IDS.length]);
  else if (key === 'b') reshape(state.shape === 'square' ? 'round' : 'square');
  else if (key === 'h') toggle('ring');
  else if (key === 'w') toggle('watch');
  else if (key === 'f') state.speed = 3 - state.speed;
  else if (key === 'm') sfx.mute(!sfx.muted);
  else if (key === 'escape') dropDrag();
  else if ((key === ' ' || key === 'enter') && !onButton) {
    e.preventDefault();
    if (result) go();
    else setMode(state.mode === 'place' ? 'flick' : 'place');
  }
});

/* --------------------------------------------------------------- events -> feel -- */

const warm = (kind, foe) => (foe ? [1.1, 0.12, 0.14] : ELEMENT[kind].light);
const jolt = (amount) => { shake = Math.max(shake, calm.matches ? 0 : amount); };

/** How hard a hit lands, 0..1: follows the momentum handed over, so Heavy booms and Volt ticks. */
const weightOf = (e) => {
  const w = match.world;
  return clamp((e.u * Math.min(w.m[e.i], w.m[e.j] * 1.6) * (e.first ? KINDS[w.kind[e.i]].impact : 1)) / 6);
};

const REACT = {
  flick(e) {
    const w = match.world;
    cast.kick(e.i, 5 + 4 * e.power);
    sfx.flick(e.x, e.power, w.m[e.i]);
    fx.ring({ x: e.x, z: e.y, r0: w.r[e.i], r1: w.r[e.i] + 0.1 + 0.08 * e.power, life: 0.28, w: 0.006, c: w.side[e.i] ? SIDE_COLORS.foe : SIDE_COLORS.player, glow: 0.4 });
    for (let k = 0; k < 7; k++) fx.skid(e.x, e.y, [0.6, 0.6, 0.65]);
    jolt(0.004 * e.power);
    stops = 0;
  },
  hit(e) {
    const w = match.world;
    const power = weightOf(e);
    cast.hurt(e.j, power);
    cast.kick(e.i, -2 - 5 * power);
    fx.hit(e.x, e.y, e.nx, e.ny, power, warm(w.kind[e.i], w.side[e.i] === FOE));
    sfx.clack(e.x, power, (w.m[e.i] + w.m[e.j]) / 2);
    if (power > 0.12) renderer.light(e.x, 0.13, e.y, [2.6 * power + 0.5, 1.7 * power + 0.3, 0.9 * power], 0.2);
    if (power > 0.28 && stops < 4) {
      hold = Math.max(hold, 0.018 + 0.055 * power);
      stops++;
    }
    jolt(0.016 * power * power);
  },
  heat(e) {
    fx.heat(e.x, e.y, e.nx, e.ny);
    sfx.heat(e.x);
    renderer.light(e.x, 0.12, e.y, [2.8, 1.0, 0.15], 0.35, 10);
  },
  wave(e) {
    if (match.beat === 'quake') {
      // The shove is already decided; hold the board still for a beat so it can be read coming.
      quake = { e, t: 0 };
      hold = QUAKE_CHARGE;
      sfx.charge(e.x);
      return;
    }
    fx.wave(e.x, e.y, e.r, [0.85, 0.36, 1.25], false);
    sfx.wave(e.x, false);
    renderer.light(e.x, 0.16, e.y, [1.3, 0.5, 2.2], 0.35, 7);
    jolt(0.006);
  },
  bumper(e) {
    const power = clamp(e.u / 5);
    fx.bumper(e.x, e.y, e.nx, e.ny, power);
    sfx.bumper(e.x, power);
    cast.kick(e.i, -4 * power);
    posts.set(`${e.bx},${e.by}`, 1);
  },
  grip(e) {
    cast.grip(e.i);
    if (t - gripAt < 0.03) return;
    gripAt = t;
    fx.grip(e.x, e.y, e.nx, e.ny);
    sfx.grip(e.x);
  },
  drop(e) {
    const w = match.world;
    const foe = w.side[e.i] === FOE;
    const boss = Boolean(KINDS[w.kind[e.i]].boss);
    w.edge(e.x, e.y);
    cast.fall(e.i, e, w.nx, w.ny);
    fx.drop(e.x, e.y, foe ? SIDE_COLORS.foe : SIDE_COLORS.player, boss);
    sfx.drop(e.x, foe, boss);
    if (!e.by) hold = Math.max(hold, boss ? 0.12 : 0.04);
    if (boss) {
      flash = 0.12;
      jolt(0.03);
    }
  },
  collapse(e) {
    falling.push({ ring: e.ring - 1, t: 0 });
    loose = shownCrack = 0;
    const half = 1 - (e.ring - 0.5) / 8;
    const rim = Array.from({ length: 56 }, (_, i) => {
      const a = (i / 56) * TAU;
      const [x, y] = [Math.cos(a), Math.sin(a)];
      const k = match.world.round ? half : half / Math.max(Math.abs(x), Math.abs(y));
      return [x * k, y * k];
    });
    fx.rubble(rim, state.theme === 'frost' ? [0.6, 0.75, 0.85] : state.theme === 'walnut' ? [0.4, 0.26, 0.16] : [0.32, 0.26, 0.34]);
    sfx.collapse();
    jolt(0.026);
  },
  lock(e) {
    slow = e.result === 'win' ? WIN_SLOW : LOSS_SLOW;
    if (e.result === 'win') flash = Math.max(flash, 0.1);
  },
  retell(e) {
    beat.pause = FOE_PAUSE + RETELL;
    const w = match.world;
    for (const delay of [0, 0.22]) fx.ring({ x: w.x[e.i], z: w.y[e.i], r0: w.r[e.i], r1: w.r[e.i] + 0.17, life: 0.5, delay, w: 0.009, c: SIDE_COLORS.foe, glow: 0.6 });
    sfx.turn(true);
  },
  crack() {
    /* handled by watchCracks(), which also covers the second warning */
  },
  score(e) {
    const w = match.world;
    const s = match.shooter;
    const where = alive(s) ? [w.x[s], w.y[s]] : [clamp(w.x[s], -0.8, 0.8), clamp(w.y[s], -0.8, 0.8)];
    const [x, head] = renderer.project(...where, 0.2);
    hud.feat(x, head, renderer.project(where[0], where[1] + w.r[s])[1], e);
    sfx.badge(1 + e.mult);
    if (e.mult > 1) fx.burst(where[0], 0.1, where[1], 8 + e.mult * 6, [1.3, 0.95, 0.35]);
  },
};

function drainLog() {
  if (!log.length) return;
  for (const e of log.splice(0)) REACT[e.type](e);
}

function watchCracks() {
  if (match.crack === shownCrack) return;
  if (match.crack > 0) {
    sfx.crack(match.crack === 1 ? 1 : 0);
    rumble = 1;
    jolt(match.crack === 1 ? 0.012 : 0.007);
  }
  shownCrack = match.crack;
}

/* ----------------------------------------------------------------------- turns -- */

function fire(shot) {
  if (!match.flick(shot.i, shot.ix, shot.iy)) throw new Error('Flick below minimum power');
  if (match.active === PLAYER) picked = shot.i;
  beat = { t: 0, pause: FOE_PAUSE, plan: null };
  state.mode = 'flick';
  acc = 0;
  drainLog();
}

/** The board came to rest. */
function rested() {
  acc = 0;
  cast.mark(match.world);
  if (match.phase === 'over') {
    result = { win: match.result === 'win', last: state.stage === LAST_STAGE, t: 0, wait: match.feat ? CARD_DELAY_FEAT : CARD_DELAY, rung: false };
    return;
  }
  beat.t = 0;
  beat.plan = null;
  if (match.phase === 'aim') {
    beat.pause = WATCH_PAUSE;
    if (!alive(picked)) picked = nearestToCentre();
  }
  sfx.turn(match.phase === 'foe');
}

/** Moves whichever side the computer plays: pause, think, wind up (no aim line), flick. */
function computer(dt) {
  const foe = match.phase === 'foe';
  if (!foe && !(match.phase === 'aim' && state.watch)) return;
  if (cast.busy(t)) return;
  beat.t += dt;
  if (!beat.plan) {
    if (beat.t < beat.pause) return;
    beat.plan = foe ? match.foeShot() : planPlayer(match, PLAYER_SKILL, pilot);
    beat.t = 0;
    if (!foe) picked = beat.plan.i;
  }
  if (beat.t >= WIND_UP) fire(beat.plan);
}

function simulate(dt, rate) {
  if (hold > 0) {
    hold -= dt;
    return;
  }
  if (match.phase !== 'roll') return;
  acc += dt * rate;
  while (acc >= DT && match.phase === 'roll' && hold <= 0) {
    cast.mark(match.world);
    match.step();
    acc -= DT;
    drainLog();
  }
  if (match.phase !== 'roll') rested();
}

/* ----------------------------------------------------------------------- frame -- */

function aimOverlay() {
  if (drag && drag.type === 'pull' && drag.pull > 0 && alive(picked)) return aimCues(match.world, picked, drag.ux, drag.uy, drag.pull);
  // First seconds of a fresh board: the cord shows the gesture by itself, without a word.
  if (myTurn() && !match.locked && !drag && state.mode === 'flick' && state.stage === 1 && idle > 2.2 && alive(picked)) {
    const k = (idle - 2.2) % 2.6;
    const show = smooth(0, 0.35, k) * smooth(1.9, 1.5, k);
    if (show > 0.02) return gestureCues(match.world, picked, 0.65 * smooth(0.1, 1.3, k), show);
  }
  return { stub: null, rebound: null, cord: null };
}

const groundRings = (crouch) => turnRings(match, { time: t, crouch, picked: myTurn() && state.mode === 'flick' && alive(picked) ? picked : -1, hover: myTurn() && alive(hover) ? hover : -1 });

/** Measured once per disc and turn, then spread outward from the disc. */
function hintRing() {
  if (!state.ring || match.phase !== 'aim' || !alive(picked) || state.mode !== 'flick') return (reach = null);
  const key = `${match.turn}:${picked}`;
  if (!reach || reach.key !== key) reach = { key, ring: reachRing(match.world, picked), since: real };
  const k = calm.matches ? 1 : clamp((real - reach.since) / RING_GROW);
  return { ...reach.ring, r: reach.ring.r * (1 - (1 - k) ** 3), alpha: 1 };
}

function sight() {
  const w = match.world;
  const spot = (i) => (alive(i) ? { i, x: w.x[i], y: w.y[i] } : null);
  if (match.phase === 'roll') {
    const s = spot(match.shooter);
    return { friend: s, foe: s };
  }
  const aim = drag && drag.type === 'pull' && drag.pull > 0 ? { i: -1, x: w.x[picked] + drag.ux * 0.8, y: w.y[picked] + drag.uy * 0.8 } : null;
  return { friend: aim || spot(match.next), foe: spot(picked) };
}

function view() {
  const w = match.world;
  const kinds = Array.from(w.kind.subarray(0, match.squadSize));
  const over = cardUp() ? { win: result.win, last: result.last } : null;
  return {
    stage: state.stage, theme: state.theme, shape: state.shape, ring: state.ring, watch: state.watch, speed: state.speed, muted: sfx.muted,
    mode: state.mode, canPlace: canEdit(), energyUsed: energyOf(kinds), energyMax: stage().energy,
    roster: ELEMENT.slice(0, 5).map((_, k) => ({ count: kinds.filter((q) => q === k).length, more: squadFits(stage(), [...kinds, k]), less: kinds.includes(k) && kinds.length > 1 })),
    you: w.count(PLAYER), foe: w.count(FOE), side: result ? -1 : match.phase === 'roll' ? match.active : match.phase === 'foe' ? FOE : PLAYER,
    crack: match.crack, score: state.banked + match.score, result: over,
  };
}

function render(dt, vdt) {
  const w = match.world;
  const pull = drag && drag.type === 'pull' ? drag.pull : 0;
  const crouch = quake ? { i: quake.e.i, k: smooth(0, QUAKE_CHARGE, quake.t) } : beat.plan && match.phase !== 'roll' ? { i: beat.plan.i, k: smooth(0, WIND_UP, beat.t) } : null;
  const live = match.phase === 'aim' || match.phase === 'foe';
  const discs = cast.pose(match, t, vdt, {
    alpha: match.phase === 'roll' ? clamp(acc / DT) : 1,
    told: live ? match.next : -1, picked: myTurn() ? picked : -1, pull, look: sight(), crouch,
    shooter: match.phase === 'roll' ? match.shooter : -1, held: drag && drag.type === 'place' ? drag.i : -1,
    cheer: result ? (result.win ? 'friend' : 'foe') : null,
  });

  for (const d of discs) {
    const speed = Math.hypot(w.vx[d.i], w.vy[d.i]);
    if (match.phase !== 'roll' || speed < 0.5 || d.y < -0.01) continue;
    fx.trail(d.i, d.x, d.z, d.r, d.foe ? [1.0, 0.1, 0.14] : ELEMENT[d.kind].light, t);
    if (speed > 1.4 && hash(d.i, Math.floor(t * 60)) < 0.3) fx.skid(d.x, d.z, [0.62, 0.62, 0.66]);
  }
  fx.update(vdt, t);

  const slowing = slow > 0 && match.result === 'win';
  zoom = lerp(zoom, 1 + 0.022 * pull + (slowing && !calm.matches ? 0.055 : 0), 1 - Math.exp(-dt * 7));
  shake *= Math.exp(-dt * 11);
  rumble *= Math.exp(-dt * 3.2);
  flash *= Math.exp(-dt * 9);
  drain = lerp(drain, match.result === 'loss' ? 0.72 : 0, 1 - Math.exp(-dt * 4));
  loose = lerp(loose, match.crack === 2 ? 0.5 : match.crack === 1 ? 1 : 0, 1 - Math.exp(-dt * 6));
  for (const [k, v] of posts) v < 0.02 ? posts.delete(k) : posts.set(k, v * Math.exp(-dt * 6));
  for (const f of falling) f.t += vdt;
  falling = falling.filter((f) => f.t < RING_FALL);

  renderer.frame({
    now: t, dt: vdt, theme: state.theme, round: w.round, half: w.half, pit: w.pit, rings: w.rings, ice: w.ice,
    bumpers: w.bumpers.map((b) => ({ ...b, glow: posts.get(`${b.x},${b.y}`) || 0 })),
    falling, loose, rumble: calm.matches ? 0 : rumble, danger: match.crack ? 0.6 + 0.4 * loose : 0,
    discs, rows: groundRings(crouch), reach: hintRing(), ...aimOverlay(),
    home: canEdit() && state.mode === 'place' ? { ...HOME, alpha: 1 } : null,
    spot: drag && drag.type === 'place' ? { x: drag.x, y: drag.y, r: w.r[drag.i], ok: drag.ok } : null,
    zoom, shakeX: shake * Math.sin(real * 91), shakeY: shake * Math.cos(real * 113),
    flash, flashColor: [1, 0.95, 0.88], drain, fx,
  });
  canvas.className = drag ? 'pull' : hover >= 0 ? 'grab' : '';
  if (hud.update(view())) fit(false);
}

let last = 0;
function frame(ms) {
  requestAnimationFrame(frame);
  const gap = (ms - last) / 1000;
  last = ms;
  if (renderer.lost) return;
  const dt = clamp(gap, 0, 0.05);
  real += dt;
  const rate = slow > 0 ? 0.25 : state.speed;
  const vdt = dt * (hold > 0 && !quake ? 0.2 : rate);
  t += vdt;
  slow = Math.max(0, slow - dt);
  idle = myTurn() && !drag ? idle + dt : 0;

  if (quake) {
    quake.t += dt;
    if (quake.t >= QUAKE_CHARGE) {
      const { e } = quake;
      quake = null;
      fx.wave(e.x, e.y, e.r, [1.35, 0.2, 0.42], true);
      sfx.wave(e.x, true);
      renderer.light(e.x, 0.2, e.y, [3, 0.5, 0.9], 0.5, 4);
      cast.kick(e.i, 7);
      jolt(0.02);
    }
  }
  simulate(dt, rate);
  computer(dt * state.speed);
  watchCracks();
  if (result) {
    result.t += dt;
    if (!result.rung && result.t > 0.1) {
      result.rung = true;
      result.win ? sfx.win() : sfx.lose();
      if (result.win) fx.burst(0, 0.1, 0.3, 46, [0.7, 1.2, 1.3]);
    }
    if (state.watch && result.t > result.wait + WATCH_NEXT / state.speed) go();
  }
  render(dt, vdt);
  if (gap < 0.25) renderer.pace(gap);
}

/** Frame the board between the HUD strips. Opening the squad table glides the board aside; a window resize snaps. */
function fit(snap = true) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.resize({ w, h, ...hud.margins(w, h) }, { snap: snap || calm.matches });
}

try {
  renderer = createRenderer(canvas);
  hud.paint(THEMES[state.theme].css);
  fit();
  // Compile and bake all three worlds up front so the theme switch never stutters.
  for (const id of THEME_IDS) renderer.warm(id, state.shape === 'round');
  if (url.has('mute')) sfx.mute(true);
  window.addEventListener('resize', () => fit());
  deal();
  requestAnimationFrame((ms) => {
    last = ms;
    frame(ms);
  });
} catch (error) {
  globalThis.__bootError(error.name === 'GLError' ? 'WebGL 2 required' : String(error));
  throw error;
}

/** Read-only window for the headless checks. */
globalThis.lab = {
  get match() { return match; },
  get state() { return state; },
  get result() { return result; },
  get falling() { return falling.length; },
  stats: () => renderer.stats,
  project: (x, y) => renderer.project(x, y),
};
