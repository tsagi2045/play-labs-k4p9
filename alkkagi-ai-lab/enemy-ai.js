/**
 * enemy-ai.js — fair shot-picking for the foe side (and for the player's side in Watch mode).
 *
 * Fairness contract
 *  - It only ever returns an impulse for World.launch(), the same call the player's drag makes: same J_MAX, same mass law.
 *  - It imagines shots by running the real physics on a copy; it gets no hidden bonus and never edits the live world.
 *  - It announces one disc before the player flicks and must use that disc (a new one is announced only if it fell).
 *  - Its hand shakes: the chosen shot is always disturbed by a seeded angle/power error set per stage.
 *
 * How it thinks: (1) list hits, edge/corner pushes and offset cuts for the disc, (2) roll each one out with exact physics,
 * (3) replay the best few with its own hand-shake added, so shots that only work when perfect — or that risk carrying
 * the disc off the board — score badly, (4) fire the winner with one real shake.
 */
import { BOARD_EXTENT, J_MAX, J_MIN, KINDS, TILE, World, reachOf, turnBy } from './physics-13to1.js';
import { FOE, PLAYER } from './match.js';

const DEG = Math.PI / 180;

/** Skill used for the player's side in Watch mode and in the verifier: a steady but human hand. */
export const PLAYER_SKILL = { aim: 1.5, pull: 0.05, loose: 6, wit: 2 };

const KILL = 100;
const LOSS = 115;
const SUICIDE = 170; // on top of LOSS
const PRESS = 30;
const GUARD = 24;
const DANGER = 0.42; // rim distance where a disc starts to feel unsafe
const MARCH = 8; // how much the Ironclad likes closing in on its nearest rival

/** Hand-shake samples used to price risk: [aim sd, pull sd, weight]. */
const SHAKES = [[0, 0, 0.26], [1, -0.6, 0.18], [-1, 0.6, 0.18], [0.5, 1, 0.1], [-0.5, -1, 0.1], [1.9, 0.4, 0.09], [-1.9, -0.4, 0.09]];
/** Aim points across the target, as a fraction of (r1 + r2). */
const CUTS = [0, -0.38, 0.38, -0.72, 0.72];
const PULLS = [1, 0.8, 0.62, 0.46];

const scratch = new World();

/** 0 deep inside, 1 on the lip. A cracked ring already counts as open air. */
function danger(w, i, crack) {
  const half = BOARD_EXTENT - TILE * (w.rings + (crack ? 1 : 0));
  const q = 1 - w.edge(w.x[i], w.y[i], half) / DANGER;
  if (q <= 0) return 0;
  return q >= 1 ? 1.25 : q * q;
}

/** Heavier discs are harder to finish, so the same rim distance worries them less. */
const frailty = KINDS.map((k) => (k.m > 2 ? 0.72 : k.m > 0.7 ? 1 : 1.08));

function nearestRival(w, i) {
  let best = 4;
  for (let t = 0; t < w.n; t++) {
    if (!w.alive[t] || w.side[t] === w.side[i]) continue;
    const dx = w.x[t] - w.x[i];
    const dy = w.y[t] - w.y[i];
    best = Math.min(best, dx * dx + dy * dy);
  }
  return Math.sqrt(best);
}

/** Score a finished rollout for `side`. */
function judge(before, w, side, shooter, crack) {
  let v = 0;
  let mine = 0;
  let theirs = 0;
  for (let i = 0; i < w.n; i++) {
    if (!before.alive[i]) continue;
    const own = w.side[i] === side;
    if (!w.alive[i]) {
      const boss = KINDS[w.kind[i]].boss ? 90 : 0;
      v += own ? -LOSS - boss : KILL + boss;
      if (i === shooter) v -= SUICIDE;
    } else if (own) {
      mine++;
      v -= GUARD * danger(w, i, crack) * frailty[w.kind[i]];
      if (KINDS[w.kind[i]].grip) v -= MARCH * nearestRival(w, i);
    } else {
      theirs++;
      v += PRESS * danger(w, i, crack) * frailty[w.kind[i]];
    }
  }
  if (!theirs && (mine || side === PLAYER)) v += 900;
  else if (!mine) v -= 900;
  return w.contacts > 0 ? v + 4 : v;
}

/** Play one imagined shot to rest on a copy of the board. Includes the Sovereign's own quake, which hits both sides. */
function imagine(match, i, ix, iy) {
  const w = scratch.copyFrom(match.world);
  w.log = null;
  if (!w.launch(i, ix, iy)) return null;
  w.settle();
  const met = w.contacts;
  const boss = match.sovereign;
  if (w.side[i] === FOE && boss >= 0 && w.alive[boss] && w.quake(boss)) w.settle();
  w.contacts = met;
  return w;
}

/**
 * Every shot worth imagining for disc i. `rich` = full search, otherwise the quick look used to pick who acts.
 * `wit` is the stage's repertoire: 0 straight hits only, 1 + pushes toward the nearest rim, 2 + corner pushes and offset cuts.
 */
function ideas(match, i, rich, wit = 2) {
  const w = match.world;
  const list = [];
  const kind = w.kind[i];
  const far = reachOf(kind) * (w.ice.length ? 1.5 : 1);
  const pulls = rich ? PULLS : [1, 0.66];
  const add = (dx, dy, gap) => {
    const l = Math.sqrt(dx * dx + dy * dy);
    if (l < 1e-9) return;
    for (const p of pulls) {
      if (p < 1 && gap >= 0 && reachOf(kind, p) < gap * 1.15) continue;
      list.push([(dx / l) * p * J_MAX, (dy / l) * p * J_MAX]);
    }
  };
  for (let t = 0; t < w.n; t++) {
    if (!w.alive[t] || w.side[t] === w.side[i]) continue;
    const dx = w.x[t] - w.x[i];
    const dy = w.y[t] - w.y[i];
    const l = Math.sqrt(dx * dx + dy * dy);
    const s = w.r[t] + w.r[i];
    const gap = l - s;
    if (gap > far) continue;
    // Straight hits and offset cuts across the face of the target.
    for (const c of rich && wit > 1 ? CUTS : [0]) add(dx - (dy / l) * c * s, dy + (dx / l) * c * s, gap);
    if (wit < 1) continue;
    // Pushes: stand behind the target (ghost ball) relative to where it should go.
    w.edge(w.x[t], w.y[t]);
    const goals = [[w.nx, w.ny]];
    if (rich && wit > 1) {
      goals.push([w.x[t], w.y[t]]);
      goals.push([w.x[t] < 0 ? -1 : 1, w.y[t] < 0 ? -1 : 1]);
    }
    for (const [gx, gy] of goals) {
      const g = Math.sqrt(gx * gx + gy * gy);
      if (g < 1e-6) continue;
      const ax = w.x[t] - (gx / g) * s - w.x[i];
      const ay = w.y[t] - (gy / g) * s - w.y[i];
      if (ax * gx + ay * gy > 0.24 * g * Math.sqrt(ax * ax + ay * ay)) add(ax, ay, gap);
    }
  }
  // Nothing in reach (Heavy, bosses): step toward the nearest rival, or back off the rim.
  if (rich) {
    let near = -1;
    let best = Infinity;
    for (let t = 0; t < w.n; t++) {
      if (!w.alive[t] || w.side[t] === w.side[i]) continue;
      const d = (w.x[t] - w.x[i]) ** 2 + (w.y[t] - w.y[i]) ** 2;
      if (d < best) [best, near] = [d, t];
    }
    if (near >= 0) add(w.x[near] - w.x[i], w.y[near] - w.y[i], -1);
    if (w.x[i] * w.x[i] + w.y[i] * w.y[i] > 0.02) list.push(...[0.3, 0.55].map((p) => toCentre(w, i, p)));
  } else if (!list.length) list.push(toCentre(w, i, 0.5));
  return list;
}

function toCentre(w, i, p) {
  const l = Math.sqrt(w.x[i] * w.x[i] + w.y[i] * w.y[i]) || 1;
  return [(-w.x[i] / l) * p * J_MAX, (-w.y[i] / l) * p * J_MAX];
}

/** Disturb an impulse the way a hand does: rotate a little, pull a little more or less. Always a legal flick. */
function shake([ix, iy], angle, gain) {
  const [x, y] = turnBy(ix, iy, angle);
  const j = Math.sqrt(x * x + y * y);
  const k = Math.min(J_MAX, Math.max(J_MIN * 1.02, j * (1 + gain))) / j;
  return [x * k, y * k];
}

/** Rank shots for one disc: exact rollouts, then the best few again under hand-shake. Highest value first. */
function rank(match, i, skill, keep) {
  const crack = match.crack > 0;
  const side = match.world.side[i];
  const quick = [];
  for (const shot of ideas(match, i, true, skill.wit)) {
    const w = imagine(match, i, shot[0], shot[1]);
    if (w) quick.push({ i, shot, value: judge(match.world, w, side, i, crack) });
  }
  quick.sort((a, b) => b.value - a.value);
  const best = quick.slice(0, keep);
  for (const s of best) {
    let value = 0;
    let risk = 0;
    for (const [a, g, weight] of SHAKES) {
      const [x, y] = shake(s.shot, a * skill.aim * DEG, g * skill.pull);
      const w = imagine(match, i, x, y);
      value += weight * judge(match.world, w, side, i, crack);
      if (!w.alive[i]) risk += weight;
    }
    s.value = value;
    s.risk = risk;
  }
  return best.sort((a, b) => b.value - a.value);
}

/** Soft choice: `loose` = 0 always takes the best, larger values drift to lesser shots (early stages). */
function choose(list, loose, r) {
  if (list.length < 2 || loose <= 0) return list[0];
  let total = 0;
  const top = list[0].value;
  const w = list.map((s) => {
    const d = (top - s.value) / loose;
    const k = d > 6 ? 0 : 1 / (1 + d + d * d * 0.5 + (d * d * d) / 6); // Taylor of e^-d: exact arithmetic only
    total += k * k;
    return k * k;
  });
  let pick = r.next() * total;
  for (let k = 0; k < list.length; k++) if ((pick -= w[k]) <= 0) return list[k];
  return list[0];
}

/** Shots likely to throw the own disc away are off the table whenever a calmer one exists. */
const calm = (list) => {
  const ok = list.filter((s) => s.risk <= 0.12);
  return ok.length ? ok : [...list].sort((a, b) => a.risk - b.risk).slice(0, 1);
};

const withError = (shot, skill, r) => {
  const [ix, iy] = shake(shot, r.bell() * skill.aim * DEG, r.bell() * skill.pull);
  return { ix, iy };
};

export const brain = {
  /** Who acts next (announced before the player flicks). Quick look at every foe, softly choosing the best. */
  pickActor(match) {
    const w = match.world;
    const list = [];
    for (let i = match.squadSize; i < w.n; i++) {
      if (!w.alive[i]) continue;
      let value = -Infinity;
      for (const s of ideas(match, i, false, match.stage.ai.wit)) {
        const v = imagine(match, i, s[0], s[1]);
        if (v) value = Math.max(value, judge(w, v, FOE, i, match.crack > 0));
      }
      if (i === match.lastFoe) value -= 12; // spread the action around
      list.push({ i, value });
    }
    if (!list.length) return -1;
    list.sort((a, b) => b.value - a.value);
    return choose(list, match.stage.ai.loose, match.ai).i;
  },

  /** The announced disc's flick: { ix, iy } for World.launch(). */
  planShot(match, i) {
    const skill = match.stage.ai;
    const list = calm(rank(match, i, skill, 8));
    return withError(choose(list, skill.loose * 0.5, match.ai).shot, skill, match.ai);
  },
};

/** Player-side autopilot (Watch mode, verifier): same thinking, free choice of disc. */
export function planPlayer(match, skill = PLAYER_SKILL, r = match.ai) {
  const w = match.world;
  let all = [];
  for (let i = 0; i < match.squadSize; i++) if (w.alive[i]) all.push(...rank(match, i, skill, 4));
  all = calm(all.sort((a, b) => b.value - a.value));
  const pick = choose(all.slice(0, 6), skill.loose, r);
  return { i: pick.i, ...withError(pick.shot, skill, r) };
}
