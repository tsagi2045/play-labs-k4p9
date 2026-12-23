/**
 * telegraph.js — everything the player is told before a flick, as plain data. No DOM, no WebGL, no rules.
 *
 * It lives apart from app.js so verify-ai.mjs can hold the real overlay to its promises:
 *  - aim cue: a direction in and a direction out. Both arrows have a fixed length, so the pull can never leak a distance
 *  - turn rings: exactly one foe is announced, by a pulse around it, never by an aim line
 *  - reach ring: one circle that no lone slide of that disc can leave
 */
import { aimPreview, reachFrom } from './physics-13to1.js';
import { FOE } from './match.js';
import { SIDE_COLORS } from './themes.js';

const STUB = { length: 0.27, width: 0.021 };
const REBOUND = { length: 0.17, width: 0.019 };

const stubFrom = (w, i, dx, dy, alpha) => ({ ...STUB, x: w.x[i] + dx * (w.r[i] + 0.014), y: w.y[i] + dy * (w.r[i] + 0.014), dx, dy, alpha });
const cordOf = (w, i, dx, dy, pull) => ({ x: w.x[i], y: w.y[i], dx, dy, r: w.r[i], pull });

/** While the player pulls: a stub out of the disc, an arrow out of the first disc it meets, and the cord. Only the cord knows the pull. */
export function aimCues(w, i, dx, dy, pull) {
  const p = aimPreview(w, i, dx, dy);
  return {
    stub: stubFrom(w, i, p.ux, p.uy, 1),
    rebound: p.hit < 0 ? null : { ...REBOUND, x: w.x[p.hit] + p.nx * (w.r[p.hit] + 0.012), y: w.y[p.hit] + p.ny * (w.r[p.hit] + 0.012), dx: p.nx, dy: p.ny, alpha: 1 },
    cord: cordOf(w, i, p.ux, p.uy, pull),
  };
}

/** A cord that pulls itself back: the gesture, shown without a word. `show` 0..1 fades it. */
export const gestureCues = (w, i, pull, show) => ({ stub: stubFrom(w, i, 0, -1, show * 0.7), rebound: null, cord: cordOf(w, i, 0, -1, pull * show) });

/**
 * Rings on the ground. The one foe that acts next breathes; `picked` and `hover` are the player's own discs (-1 = none).
 * `crouch` = { i } while that foe winds up: the ring then holds still at its widest.
 */
export function turnRings(match, { time, crouch = null, picked = -1, hover = -1 }) {
  const w = match.world;
  const rows = [];
  const next = match.next;
  if ((match.phase === 'aim' || match.phase === 'foe') && next >= 0 && w.alive[next]) {
    const k = crouch && crouch.i === next ? 1 : 0.5 + 0.5 * Math.sin(time * 5.4);
    rows.push({ i: next, side: FOE, x: w.x[next], z: w.y[next], r: w.r[next] + 0.026 + 0.022 * k, w: 0.0062, c: SIDE_COLORS.foe, a: 0.5 + 0.45 * k, glow: 0.4 * k });
  }
  if (picked >= 0) rows.push({ i: picked, side: w.side[picked], x: w.x[picked], z: w.y[picked], r: w.r[picked] + 0.024, w: 0.0052, c: SIDE_COLORS.player, a: 0.95, glow: 0.3 });
  if (hover >= 0 && hover !== picked) rows.push({ i: hover, side: w.side[hover], x: w.x[hover], z: w.y[hover], r: w.r[hover] + 0.02, w: 0.004, c: SIDE_COLORS.player, a: 0.5, glow: 0 });
  return rows;
}

/** Max Reach Hint Ring. Depends on the disc and where it stands, never on the current pull or direction. */
export const reachRing = (w, i) => ({ x: w.x[i], y: w.y[i], r: reachFrom(w, i) });
