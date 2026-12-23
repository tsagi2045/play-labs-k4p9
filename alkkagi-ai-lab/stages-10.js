/**
 * stages-10.js — data for the 10-stage run: squads, layouts, hazards, bosses, AI skill and sudden-death pace.
 *
 * Pure data + layout(): no physics, no rendering. `stage` RNG only nudges and mirrors a layout, so a seed always
 * rebuilds the same table (a Rebuy replays the exact board).
 */
import { KIND, KINDS, rng } from './physics-13to1.js';

/** Player back area: discs may be moved here until Shot 1. The gap up to y = 0.1 is the no-cheese buffer. */
export const HOME = { x: 0.86, top: 0.42, bottom: 0.9, roundRadius: 0.9 };
export const MAX_SQUAD = 6;

const BUMPER_R = 0.07;
/** Corner notch lines: on the square board 2x2 tiles are missing, on the round board a matching right-angle bite. */
const PIT = { square: 0.75, round: 0.56 };

/**
 * squad   : default formation [kind, x, y] (auto-loaded, editable before Shot 1)
 * foes    : [kind, x, y]
 * slots   : squad size cap for this stage
 * energy  : budget for the squad = the price of its default squad. From Stage 6 on that buys three Heavies and hardly anything else.
 * stall   : full turns without any elimination before the rim cracks (it then falls exactly 2 full turns later)
 * again   : the same count once the first ring has already fallen
 * ai      : aim = aim error in degrees (1 sd), pull = power error (1 sd), loose = how freely it picks lesser shots
 */
export const STAGES = [
  {
    n: 1, slots: 3, energy: 11, stall: 3, again: 1, ai: { aim: 3.4, pull: 0.1, loose: 30, wit: 0 },
    squad: [['heavy', -0.34, 0.44], ['flame', 0.04, 0.6], ['volt', 0.42, 0.52]],
    foes: [['flame', -0.36, -0.03], ['volt', 0.12, -0.24], ['hydro', 0.52, -0.42], ['flame', -0.12, -0.66]],
  },
  {
    n: 2, slots: 4, energy: 13, stall: 3, again: 1, ai: { aim: 3.2, pull: 0.095, loose: 34, wit: 0 },
    squad: [['heavy', -0.36, 0.5], ['flame', -0.04, 0.62], ['flame', 0.34, 0.54], ['volt', 0.66, 0.62]],
    foes: [['flame', -0.5, -0.12], ['volt', 0.44, -0.14], ['hydro', 0.04, -0.48], ['volt', -0.5, -0.62], ['flame', 0.5, -0.66]],
    bumpers: [[0, 0.06]],
  },
  {
    n: 3, slots: 5, energy: 15, stall: 3, again: 1, ai: { aim: 2.9, pull: 0.09, loose: 24, wit: 1 },
    squad: [['heavy', -0.3, 0.48], ['flame', 0.02, 0.6], ['flame', 0.34, 0.5], ['hydro', -0.62, 0.62], ['volt', 0.66, 0.62]],
    foes: [['flame', -0.58, -0.16], ['volt', -0.2, -0.16], ['volt', 0.2, -0.16], ['flame', 0.58, -0.16], ['hydro', 0, -0.6], ['flame', 0.46, -0.68]],
    ice: [[0, -0.24, 0.32]],
  },
  {
    n: 4, slots: 5, energy: 22, stall: 3, again: 1, ai: { aim: 2.7, pull: 0.08, loose: 30, wit: 1 },
    squad: [['heavy', -0.16, 0.48], ['heavy', 0.16, 0.48], ['flame', -0.46, 0.56], ['pulse', 0.46, 0.56], ['volt', 0.72, 0.62]],
    foes: [['pulse', 0, -0.12], ['flame', -0.6, -0.2], ['flame', 0.6, -0.2], ['volt', -0.3, -0.54], ['heavy', 0.28, -0.6], ['volt', -0.02, -0.76]],
    bumpers: [[-0.34, 0.06], [0.34, 0.06]],
    ice: [[0, -0.44, 0.22]],
  },
  {
    n: 5, boss: 'ironclad', slots: 5, energy: 22, stall: 2, again: 0, ai: { aim: 1.9, pull: 0.07, loose: 9, wit: 2 },
    squad: [['heavy', -0.16, 0.48], ['heavy', 0.16, 0.48], ['flame', -0.46, 0.56], ['pulse', 0.46, 0.56], ['volt', 0.72, 0.62]],
    foes: [['ironclad', 0, -0.3], ['heavy', 0, -0.62], ['flame', -0.44, -0.16], ['flame', 0.44, -0.16], ['pulse', -0.5, -0.56]],
  },
  {
    n: 6, slots: 6, energy: 24, stall: 3, again: 1, ai: { aim: 2.0, pull: 0.07, loose: 13, wit: 2 },
    squad: [['heavy', -0.2, 0.48], ['heavy', 0.2, 0.48], ['flame', 0, 0.68], ['pulse', 0.5, 0.54], ['hydro', -0.5, 0.56], ['volt', -0.36, 0.76]],
    foes: [['heavy', 0, -0.2], ['flame', -0.4, -0.1], ['flame', 0.4, -0.1], ['pulse', 0, -0.5], ['hydro', -0.56, -0.44], ['volt', 0.56, -0.44], ['volt', 0.14, -0.76]],
    pits: true,
  },
  {
    n: 7, slots: 6, energy: 24, stall: 3, again: 1, ai: { aim: 1.85, pull: 0.065, loose: 10, wit: 2 },
    squad: [['heavy', -0.22, 0.48], ['heavy', 0.22, 0.48], ['flame', 0, 0.68], ['pulse', 0.52, 0.54], ['hydro', -0.52, 0.56], ['volt', 0.36, 0.76]],
    foes: [['pulse', -0.3, -0.12], ['flame', 0.3, -0.12], ['heavy', 0, -0.32], ['volt', -0.68, -0.2], ['flame', 0.68, -0.2], ['hydro', -0.3, -0.62], ['flame', 0.32, -0.64]],
    bumpers: [[0, 0.08]],
    ice: [[-0.5, -0.34, 0.22], [0.5, -0.34, 0.22]],
  },
  {
    n: 8, slots: 6, energy: 24, stall: 3, again: 1, ai: { aim: 1.7, pull: 0.06, loose: 10, wit: 2 },
    squad: [['heavy', -0.24, 0.48], ['heavy', 0.24, 0.48], ['pulse', 0, 0.58], ['flame', 0.54, 0.56], ['flame', -0.54, 0.56], ['volt', 0.26, 0.76]],
    foes: [['heavy', -0.24, -0.14], ['flame', 0.24, -0.1], ['volt', -0.68, -0.16], ['flame', 0.68, -0.16], ['flame', 0, -0.4], ['pulse', -0.42, -0.46], ['hydro', 0.42, -0.42], ['volt', 0.02, -0.74]],
    bumpers: [[-0.46, 0.12], [0.46, 0.12]],
  },
  {
    n: 9, slots: 6, energy: 24, stall: 3, again: 1, ai: { aim: 1.55, pull: 0.055, loose: 8, wit: 2 },
    squad: [['heavy', -0.22, 0.48], ['heavy', 0.22, 0.48], ['pulse', 0, 0.62], ['flame', 0.52, 0.54], ['flame', -0.52, 0.54], ['volt', 0.34, 0.74]],
    foes: [['heavy', 0, -0.22], ['pulse', 0.3, -0.12], ['flame', -0.62, -0.18], ['hydro', 0.62, -0.18], ['flame', -0.3, -0.12], ['volt', -0.4, -0.5], ['volt', 0.4, -0.5], ['flame', 0.02, -0.74]],
    bumpers: [[0, 0.1]],
    ice: [[0, -0.52, 0.22]],
    pits: true,
  },
  {
    n: 10, boss: 'sovereign', slots: 6, energy: 25, stall: 1, again: 0, ai: { aim: 1.3, pull: 0.05, loose: 6, wit: 2 },
    squad: [['heavy', -0.2, 0.48], ['heavy', 0.2, 0.48], ['flame', -0.5, 0.54], ['flame', 0.5, 0.54], ['pulse', 0, 0.68], ['hydro', 0.32, 0.74]],
    foes: [['sovereign', 0, -0.26], ['heavy', -0.42, -0.1], ['flame', 0.42, -0.1], ['flame', -0.68, -0.36], ['hydro', 0.66, -0.36], ['pulse', -0.3, -0.72], ['heavy', 0.32, -0.7]],
  },
];

export const LAST_STAGE = STAGES.length;

/** Icons for the top track; every entry is visible from Stage 1, so bosses and hazards are always known >= 2 stages ahead. */
export const hazardsOf = (s) => [s.boss, s.bumpers && 'bumper', s.ice && 'ice', s.pits && 'pit'].filter(Boolean);

/** What a list of kinds costs, and whether a stage allows it: any mix within its slots and Energy. One rule for UI, carry-over and tests. */
export const energyOf = (kinds) => kinds.reduce((sum, k) => sum + KINDS[k].energy, 0);
export const squadFits = (stage, kinds) => kinds.length <= stage.slots && energyOf(kinds) <= stage.energy && !kinds.some((k) => KINDS[k].boss);

/** Round boards: pull outlying positions inside the rim, keeping their direction. */
const fit = (x, y, limit) => {
  const l = Math.sqrt(x * x + y * y);
  return l > limit ? [(x / l) * limit, (y / l) * limit] : [x, y];
};

/** Keep a starting disc clear of an open corner by sliding it toward the middle column. */
const shyOf = (pit, x, y, r) => {
  const lim = pit - r - 0.05;
  const ax = x < 0 ? -x : x;
  const ay = y < 0 ? -y : y;
  return pit && ax > lim && ay > lim ? [x < 0 ? -lim : lim, y] : [x, y];
};

/** Build one stage: arena + default squad + foes. Same (stage, shape, seed) = same board, always. */
export function layout(stage, shape = 'square', seed = 1) {
  const r = rng(seed, `stage:${stage.n}`);
  const flip = r.next() < 0.5 ? -1 : 1;
  const round = shape === 'round';
  const pit = stage.pits ? PIT[shape] : 0;
  const foes = stage.foes.map(([kind, x, y], i) => {
    const nudge = i === 0 && stage.boss ? 0 : 0.022;
    const p = [x * flip + r.range(-nudge, nudge), y + r.range(-nudge, nudge)];
    return { kind: KIND[kind], x: p[0], y: p[1] };
  });
  for (const f of foes) {
    if (round) [f.x, f.y] = fit(f.x, f.y, 0.8);
    [f.x, f.y] = shyOf(pit, f.x, f.y, KINDS[f.kind].r);
  }
  return {
    arena: {
      shape,
      pit,
      bumpers: (stage.bumpers || []).map(([x, y]) => ({ x: x * flip, y, r: BUMPER_R })),
      ice: (stage.ice || []).map(([x, y, rr]) => ({ x: x * flip, y, r: rr })),
    },
    squad: stage.squad.map(([kind, x, y]) => {
      const [px, py] = shyOf(pit, ...(round ? fit(x, y, 0.86) : [x, y]), KINDS[KIND[kind]].r);
      return { kind: KIND[kind], x: px, y: py };
    }),
    foes,
  };
}

/** Home-zone rule shared by the UI, the verifier and Match.place(). `self` = index being moved (-1 = new disc). */
export function canPlace(world, x, y, r, self = -1) {
  if (y < HOME.top || y > HOME.bottom || x < -HOME.x || x > HOME.x) return false;
  if (world.round && Math.sqrt(x * x + y * y) > HOME.roundRadius) return false;
  if (world.edge(x, y) < r) return false;
  for (let i = 0; i < world.n; i++) {
    if (i === self || !world.alive[i]) continue;
    const dx = world.x[i] - x;
    const dy = world.y[i] - y;
    const s = world.r[i] + r + 0.004;
    if (dx * dx + dy * dy < s * s) return false;
  }
  return true;
}
