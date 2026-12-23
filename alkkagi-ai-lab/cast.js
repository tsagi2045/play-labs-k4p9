/**
 * cast.js — gives every disc a body: tick interpolation, squash and stretch, blinks, glances, fear, tumbling falls.
 * Reads the match and its events; never writes to them.
 */
import { TAU, clamp, hash, lerp, smooth } from './gl.js';
import { KINDS, RIM_BAND } from './physics-13to1.js';

const ENTER = 0.3; // seconds one disc takes to drop onto the board
const GONE = -2.7; // height at which a falling disc has left the frame
const STIFF = 460;
const DAMP = 17;

export function createCast() {
  let cast = [];

  const actor = (i, kind, born) => ({
    i, kind, born, landed: false, px: 0, py: 0, x: 0, y: 0, sq: 0, sv: 0, flash: 0, heat: 0, glow: 0, fear: 0, squeeze: 0, grip: 0, gx: 0, gz: 1, tilt: 0, tx: 0, tz: 1, lift: 0, fall: null,
  });

  return {
    /** Fresh board. `enter` drops the discs in; false keeps them standing (squad edits). */
    reset(world, now, enter) {
      cast = Array.from({ length: world.n }, (_, i) => {
        const a = actor(i, world.kind[i], enter ? now + (world.side[i] ? 0.1 + 0.022 * i : 0.018 * i) : now - 9);
        a.landed = !enter;
        [a.px, a.py] = [world.x[i], world.y[i]];
        return a;
      });
    },

    /** Remember positions before a physics tick. */
    mark(world) {
      for (const a of cast) {
        a.px = world.x[a.i];
        a.py = world.y[a.i];
      }
    },

    /** A disc was moved by hand: no glide from the old spot. */
    snap(world, i) {
      [cast[i].px, cast[i].py] = [world.x[i], world.y[i]];
    },

    /** Squash impulse; positive stretches up, negative flattens. */
    kick(i, amount) {
      cast[i].sv += amount;
    },

    hurt(i, power) {
      const a = cast[i];
      a.sv -= 3 + power * 9;
      a.squeeze = 1;
      a.flash = Math.max(a.flash, 0.25 + power * 0.6);
    },

    grip(i) {
      cast[i].grip = 1;
    },

    /** Start the fall of a disc whose center crossed an edge. (nx, ny) = outward normal there. */
    fall(i, e, nx, ny) {
      const out = Math.max(0.22 - (e.vx * nx + e.vy * ny), 0);
      cast[i].fall = { t: 0, x: e.x, y: e.y, vx: (e.vx + nx * out) * (e.by ? 0.2 : 0.62), vy: (e.vy + ny * out) * (e.by ? 0.2 : 0.62), nx, ny, by: e.by, delay: e.by ? 0.1 : 0, spin: 3.4 + 3 * hash(i, 5) };
    },

    /**
     * Posed discs for the renderer.
     * cue = { alpha, told, picked, pull, look: {friend, foe} ({i,x,y} or null each), crouch: {i,k} | null, shooter, held, cheer: 'friend' | 'foe' | null }
     */
    pose(match, now, dt, cue) {
      const w = match.world;
      const out = [];
      for (const a of cast) {
        const i = a.i;
        const k = KINDS[a.kind];
        const foe = w.side[i] === 1;
        if (!w.alive[i] && !a.fall) continue;

        a.sv += (-STIFF * a.sq - DAMP * a.sv) * dt;
        a.sq = clamp(a.sq + a.sv * dt, -0.34, 0.26);
        a.flash = Math.max(0, a.flash - dt * 5.5);
        a.squeeze = Math.max(0, a.squeeze - dt * 3.2);
        a.grip = Math.max(0, a.grip - dt * 5);

        let x = lerp(a.px, w.x[i], cue.alpha);
        let z = lerp(a.py, w.y[i], cue.alpha);
        let y = 0;
        let tilt = 0;
        let [tx, tz] = [0, 1];
        const ease = 1 - Math.exp(-dt * 11);

        if (a.fall) {
          const f = a.fall;
          f.t += dt;
          const t = Math.max(0, f.t - f.delay);
          x = f.x + (f.vx * (1 - Math.exp(-t * 1.3))) / 1.3;
          z = f.y + (f.vy * (1 - Math.exp(-t * 1.3))) / 1.3;
          y = -4.4 * t * t;
          tilt = f.by ? t * 1.2 : 1.05 * smooth(0, 0.22, t) + f.spin * Math.max(0, t - 0.12);
          [tx, tz] = [f.ny, -f.nx];
          if (y < GONE) continue;
        } else {
          const age = now - a.born;
          if (age < 0) continue;
          if (age < ENTER) y = 0.62 * (1 - (age / ENTER) ** 2);
          else if (!a.landed) {
            a.landed = true;
            a.sv -= 4.5;
          }
          const speed = Math.hypot(w.vx[i], w.vy[i]);
          const lean = Math.min(0.17, speed * 0.05);
          a.tilt = lerp(a.tilt, lean, ease);
          if (speed > 0.05) [a.tx, a.tz] = [-w.vy[i] / speed, w.vx[i] / speed]; // leans back against its own rush
          tilt = a.tilt;
          [tx, tz] = [a.tx, a.tz];
          a.lift = lerp(a.lift, cue.held === i ? 0.075 : 0, ease);
          y += a.lift;
          if (cue.cheer && (cue.cheer === 'foe') === foe) y += 0.055 * Math.abs(Math.sin(now * 7.5 + hash(i, 2) * TAU));
        }

        const told = cue.told === i && !a.fall;
        const picked = cue.picked === i && !a.fall;
        const flying = cue.shooter === i;
        const crouch = cue.crouch && cue.crouch.i === i ? cue.crouch.k : 0;
        const beat = 0.5 + 0.5 * Math.sin(now * 5.4);
        const glow = crouch ? 0.6 + crouch : told ? 0.18 + 0.72 * beat : picked ? 0.55 + 0.5 * cue.pull : flying ? 0.7 : 0;
        a.glow = lerp(a.glow, glow, 1 - Math.exp(-dt * 14));
        a.heat = lerp(a.heat, picked ? cue.pull : flying ? 0.7 : 0, ease);

        const rim = a.fall ? 1 : clamp(1 - w.edge(x, z) / RIM_BAND);
        a.fear = lerp(a.fear, a.fall ? 1 : rim * 0.8, ease);
        const at = foe ? cue.look.foe : cue.look.friend;
        const eye = at && i !== at.i ? [at.x - x, at.y - z] : [Math.sin(now * 0.7 + i * 2.1) * 0.5, foe ? 1 : -1];
        const l = Math.hypot(eye[0], eye[1]) || 1;
        a.gx = lerp(a.gx, eye[0] / l, ease * 0.7);
        a.gz = lerp(a.gz, eye[1] / l, ease * 0.7);
        const every = 2.4 + 3.2 * hash(i, 11);
        const phase = (now + hash(i, 12) * 9) % every;
        const open = a.fall || phase > 0.15 ? 1 : Math.abs(phase / 0.075 - 1);

        const squash = clamp(a.sq - crouch * 0.17 - (picked ? cue.pull * 0.09 : 0) + (told && !crouch ? 0.022 * beat : 0), -0.36, 0.3);
        out.push({
          i, kind: a.kind, foe, x, y, z, r: k.r, tilt, tiltX: tx, tiltZ: tz, wide: 1 - squash * 0.42, tall: 1 + squash, seed: hash(i, 7) * 40, t: now,
          glow: a.glow, flash: a.flash, heat: a.heat, open, squeeze: clamp(a.squeeze * 0.8 + (flying ? 0.3 : 0) + (picked ? cue.pull * 0.25 : 0)), fear: a.fear, gaze: [a.gx, a.gz], grip: a.grip,
        });
      }
      return out;
    },

    /** True while something is still dropping in or falling away. */
    busy: (now) => cast.some((a) => (a.fall && a.fall.t < 0.75) || now < a.born + ENTER),
  };
}
