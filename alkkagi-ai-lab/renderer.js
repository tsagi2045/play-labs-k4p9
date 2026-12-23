/**
 * renderer.js — one plain `scene` object in, one frame of pixels out. Owns every GL resource and knows no game rules.
 *
 * Pass order: backdrop -> mirrored pieces -> board (tops blend over the mirror image) -> falling rings -> pieces ->
 * ground telegraphs -> pull cord + particles -> glow + tonemap.
 */
import { TAU, bakeTextures, checkGL, clamp, createBatch, createContext, createMesh, createCamera, createPost, createProgram, hash, lerp, mat4, pickBoard, v3 } from './gl.js';
import { boardRings, post as postGeo, trs } from './geo.js';
import { FS_FIELD, FS_SPRITE, GLSL_COMMON, MAX_LIGHTS, MAX_RINGS, SPRITE, VS_BOARD, VS_FIELD, VS_FULL, VS_SPRITE, boardSide, boardTop } from './shaders.js';
import { SIDE_COLORS, THEMES } from './themes.js';
import { createDiscKit } from './discs.js';

const TEX = 2048;
/** Seconds until a fallen ring has left the frame. */
export const RING_FALL = 2.1;
const SKIN_CACHE = 3;
const PITCH = 1.0;
const FOV = 0.5;

/** Everything the camera must keep in view: the board plus horns standing on the far edge and a strip of the front columns. */
const FRAME = [[-1, 0, -1], [1, 0, -1], [-1, 0, 1], [1, 0, 1], [-0.9, 0.14, -0.95], [0.9, 0.14, -0.95], [-0.9, -0.16, 1], [0.9, -0.16, 1]];

export function createRenderer(canvas, onRestored = () => {}) {
  let gl;
  let R; // every resource that dies with the context
  let lost = false;
  let css = { w: 1, h: 1, top: 0, bottom: 0, side: 0, left: 0 };
  let size = { w: 1, h: 1 };
  let scale = 1; // adaptive resolution
  const pacing = { mean: 1 / 60, frames: 0, before: 0, done: false };
  const lens = createCamera({ pitch: PITCH, fov: FOV, points: FRAME });
  let still = null; // unshaken camera, used for every mouse <-> board conversion
  const lights = [];

  function build() {
    gl = gl || createContext(canvas);
    R = {
      post: createPost(gl),
      kit: createDiscKit(gl),
      batch: createBatch(gl, 24000),
      bumper: createMesh(gl, postGeo()),
      plane: createMesh(gl, { position: [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], index: [0, 1, 2, 0, 2, 3] }),
      field: createProgram(gl, 'field', VS_FIELD, FS_FIELD),
      sprite: createProgram(gl, 'sprite', VS_SPRITE, FS_SPRITE),
      mask: createProgram(gl, 'mask', VS_BOARD, 'out vec4 o; void main(){ o=vec4(0.,0.,0.,1.); }'),
      looks: new Map(),
      skins: new Map(),
      boards: new Map(),
    };
    checkGL(gl, 'build');
  }

  /** Programs of one theme, compiled on first use. */
  function lookOf(id) {
    let look = R.looks.get(id);
    if (!look) {
      const t = THEMES[id];
      look = {
        top: createProgram(gl, `${id}/top`, VS_BOARD, boardTop(t.dress)),
        side: createProgram(gl, `${id}/side`, VS_BOARD, boardSide(t.flank)),
        back: createProgram(gl, `${id}/back`, VS_FULL, GLSL_COMMON + t.back),
      };
      R.looks.set(id, look);
    }
    return look;
  }

  /** Baked albedo + roughness and normal + mask + height for one theme and board shape (small LRU). */
  function skinOf(id, round) {
    const key = `${id}:${round}`;
    let skin = R.skins.get(key);
    if (!skin) {
      const t = THEMES[id];
      const e = (1.5 / TEX).toFixed(6);
      const relief = t.relief.toFixed(4);
      const wrap = (main) => `${GLSL_COMMON}\nin vec2 vUv; out vec4 o;\n${t.surf}\n${main}`;
      skin = bakeTextures(gl, TEX, {
        alb: wrap('void main(){ vec3 a; float r,h,m; surf(vUv*2.-1.,a,r,h,m); o=vec4(sqrt(sat(a)),sat(r)); }'),
        nrm: wrap(`void main(){ vec2 p=vUv*2.-1.; vec3 a; float r,h,m,hx,hy,t; surf(p,a,r,h,m); surf(p+vec2(${e},0.),a,r,hx,t); surf(p+vec2(0.,${e}),a,r,hy,t); o=vec4(clamp(vec2(hx-h,hy-h)/${e}/${relief},-1.,1.)*.5+.5,sat(m),sat(h)); }`),
      }, { uRound: round ? 1 : 0, uHalf: 1, uPit: 0 });
      if (R.skins.size >= SKIN_CACHE) {
        const [old] = R.skins.keys();
        Object.values(R.skins.get(old)).forEach((tex) => gl.deleteTexture(tex));
        R.skins.delete(old);
      }
    } else R.skins.delete(key);
    R.skins.set(key, skin); // most recently used goes last
    return skin;
  }

  function boardOf(round, pit) {
    const key = `${round}:${pit}`;
    let board = R.boards.get(key);
    if (!board) {
      board = boardRings(round, pit).map(({ top, side }) => ({ top: createMesh(gl, top), side: createMesh(gl, side) }));
      R.boards.set(key, board);
    }
    return board;
  }

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    build();
    lost = false;
    api.resize(css, { force: true });
    onRestored();
  });

  const api = {
    get lost() {
      return lost;
    },
    get stats() {
      return { width: size.w, height: size.h, scale };
    },

    /** `box` = CSS size plus the HUD strips to keep clear, all in px. `snap` skips the glide to the new framing. */
    resize(box, { force = false, snap = true } = {}) {
      css = box;
      if (lost) return;
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1) * scale;
      const w = Math.max(2, Math.round(box.w * dpr));
      const h = Math.max(2, Math.round(box.h * dpr));
      if (force || w !== size.w || h !== size.h) {
        size = { w, h };
        canvas.width = w;
        canvas.height = h;
        R.post.resize(w, h);
      }
      lens.fit(box.w / box.h, { left: (2 * Math.max(box.left, box.side)) / box.w - 1, right: 1 - (2 * box.side) / box.w, top: 1 - (2 * box.top) / box.h, bottom: (2 * box.bottom) / box.h - 1 });
      if (snap) lens.snap();
      still = lens.at();
    },

    /** Compile and bake a theme ahead of its first use so switching is instant. */
    warm(id, round) {
      if (lost) return;
      lookOf(id);
      skinOf(id, round);
    },

    /** Mouse position (CSS px) -> physics [x, y] on the board plane. */
    pick(px, py) {
      return pickBoard(still, (px / css.w) * 2 - 1, 1 - (py / css.h) * 2);
    },

    /** Physics point -> CSS px, for DOM labels that sit on the board. */
    project(x, y, lift = 0) {
      const p = mat4.point(still.viewProj, [x, lift, y]);
      return [((p[0] + 1) / 2) * css.w, ((1 - p[1]) / 2) * css.h];
    },

    /** Short-lived point light (hits, waves, bursts). */
    light(x, y, z, color, life = 0.25, falloff = 14) {
      if (lights.length >= MAX_LIGHTS) lights.shift();
      lights.push({ x, y, z, color, life, falloff, age: 0 });
    },

    clearLights() {
      lights.length = 0;
    },

    /** Lower the resolution while the machine misses ~42 fps; undo it if that did not help (a 30 Hz-capped display). */
    pace(dt) {
      const p = pacing;
      p.mean = lerp(p.mean, Math.min(dt, 0.05), 0.04); // single hitches (first frames, tab switches) must not count
      if (p.done || ++p.frames < 70 || p.mean < 0.024) return;
      if (p.before && p.mean > p.before * 0.92) {
        scale = Math.min(1, scale / 0.85);
        p.done = true;
      } else if (scale > 0.6) {
        scale *= 0.85;
        p.before = p.mean;
      } else p.done = true;
      p.frames = 0;
      api.resize(css);
    },

    /**
     * scene = { now, dt, theme, round, half, pit, rings, bumpers, ice, falling: [{ring,t}], loose, rumble, danger,
     *   discs, rows, stub, rebound, reach, home, spot, cord, zoom, shakeX, shakeY, flash, flashColor, drain, fx }
     */
    frame(s) {
      if (lost) return;
      const theme = THEMES[s.theme];
      const look = lookOf(s.theme);
      const skin = skinOf(s.theme, s.round);
      const board = boardOf(s.round, s.pit);
      if (lens.ease(s.dt)) still = lens.at();
      const cam = lens.at({ zoom: s.zoom, x: s.shakeX, y: s.shakeY });
      const t = theme.light;
      const quad = R.post.quad;

      const lightPos = new Float32Array(MAX_LIGHTS * 4);
      const lightCol = new Float32Array(MAX_LIGHTS * 3);
      for (let i = lights.length - 1; i >= 0; i--) if ((lights[i].age += s.dt) >= lights[i].life) lights.splice(i, 1);
      lights.forEach((l, i) => {
        const k = (1 - l.age / l.life) ** 2;
        lightPos.set([l.x, l.y, l.z, l.falloff], i * 4);
        lightCol.set(l.color.map((c) => c * k), i * 3);
      });
      const rig = {
        uVP: cam.viewProj, uCam: cam.eye, uTime: s.now, uRound: s.round ? 1 : 0, uHalf: s.half, uPit: s.pit,
        uKeyDir: v3.norm(t.key), uKeyCol: t.keyCol, uSky: t.sky, uGnd: t.ground, uRimDir: v3.norm(t.rim), uRimCol: t.rimCol,
        uFog: t.fog, uFogY: [t.fogY[0], t.fogY[1], 0, 0], uLightPos: lightPos, uLightCol: lightCol,
      };

      const foot = new Float32Array(16 * 4);
      const footK = new Float32Array(16 * 4);
      s.discs.forEach((d, i) => {
        foot.set([d.x, d.z, d.r, Math.max(0, d.y)], i * 4);
        footK.set([d.y < -0.004 ? 0 : clamp(1 - d.y * 1.6), d.r * 0.72, d.foe ? 1 : 0, d.glow], i * 4);
      });
      const posts = new Float32Array(16);
      s.bumpers.slice(0, 4).forEach((b, i) => posts.set([b.x, b.y, b.r, 1], i * 4));
      const ice = new Float32Array(12);
      s.ice.slice(0, 3).forEach((p, i) => ice.set([p.x, p.y, p.r, 1], i * 4));

      R.post.begin();
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      const c0 = mat4.point(cam.viewProj, [0, 0, 0]);
      look.back.use().set({ uRes: [size.w, size.h], uHorizon: [(c0[0] * size.w) / size.h / 2, c0[1] / 2], uTime: s.now, uRound: 0, uHalf: 1, uPit: 0 });
      quad.draw();
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);

      const ringState = (ring) => {
        const f = s.falling.find((q) => q.ring === ring);
        if (ring < s.rings && !f) return null; // already gone
        return { uFall: f ? f.t : 0, uLoose: f ? 1 : ring === s.rings ? s.loose : 0, uRumble: ring === s.rings ? s.rumble : 0 };
      };
      const rings = board.map((mesh, ring) => ({ mesh, ring, state: ringState(ring) })).filter((q) => q.state);
      const standing = rings.filter((q) => !q.state.uFall);
      const falling = rings.filter((q) => q.state.uFall);

      // Black under the board: the tops then reflect pieces only, never the backdrop shining through.
      gl.disable(gl.DEPTH_TEST);
      R.mask.use().set({ uVP: cam.viewProj, uTime: s.now });
      for (const q of standing) {
        R.mask.set(q.state);
        q.mesh.top.draw();
      }
      gl.enable(gl.DEPTH_TEST);

      const props = () => s.bumpers.forEach((b) => R.kit.post(R.bumper, trs(b.x, 0, b.y, b.r, 0.105, b.r), theme.bumper, b.glow || 0));
      R.kit.draw(s.discs, rig, theme, true);
      props();
      gl.clear(gl.DEPTH_BUFFER_BIT);

      look.top.use().set({ ...rig, uDiscN: s.discs.length, uDiscs: foot, uDiscK: footK, uPosts: posts, uIce: ice, uTeamA: SIDE_COLORS.player, uTeamB: SIDE_COLORS.foe, uAlb: skin.alb, uNrm: skin.nrm, uRelief: theme.relief, uMirrorK: theme.mirror, uDanger: s.danger });
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const q of standing) {
        look.top.set(q.state);
        q.mesh.top.draw();
      }
      gl.disable(gl.BLEND);
      for (const q of falling) {
        look.top.set(q.state);
        q.mesh.top.draw();
      }
      look.side.use().set(rig);
      for (const q of rings) {
        look.side.set(q.state);
        q.mesh.side.draw();
      }

      R.kit.draw(s.discs, rig, theme);
      props();

      gl.enable(gl.BLEND);
      gl.depthMask(false);
      field(s, rig, theme);

      const batch = R.batch;
      batch.clear();
      if (s.cord) cord(batch, s.cord, cam, s.now);
      s.fx.ambient(batch, cam, s.now, theme.ambient);
      s.fx.draw(batch, cam, s.now);
      R.sprite.use().set({ uVP: cam.viewProj });
      batch.draw();

      R.post.end(theme.post, s);
      gl.bindVertexArray(null);
    },

    check: (where) => checkGL(gl, where),
  };

  function field(s, rig, theme) {
    const ring = new Float32Array(MAX_RINGS * 4);
    const ringC = new Float32Array(MAX_RINGS * 4);
    const ringS = new Float32Array(MAX_RINGS * 4);
    s.fx.ringRows(s.rows).slice(0, MAX_RINGS).forEach((o, i) => {
      ring.set([o.x, o.z, o.r, o.w], i * 4);
      ringC.set([...o.c, o.a], i * 4);
      ringS.set([o.dash || 0, o.spin || 0, o.fill || 0, o.glow || 0], i * 4);
    });
    const arrow = (a) => (a ? [[a.x, a.y, a.dx, a.dy], [a.length, a.width, a.alpha, 0]] : [[0, 0, 0, 1], [0, 0, 0, 0]]);
    const [stub, stubL] = arrow(s.stub);
    const [reb, rebL] = arrow(s.rebound);
    const tel = theme.telegraph;
    R.field.use().set({
      uVP: rig.uVP, uTime: s.now, uRound: rig.uRound, uHalf: s.half, uPit: s.pit, uGlowK: tel.glow,
      uRing: ring, uRingC: ringC, uRingS: ringS, uStub: stub, uStubL: stubL, uReb: reb, uRebL: rebL,
      uHome: s.home ? [s.home.x, s.home.top, s.home.bottom, s.home.roundRadius] : [0, 0, 0, 0], uHomeK: [s.home ? s.home.alpha : 0, 0, 0, 0],
      uSpot: s.spot ? [s.spot.x, s.spot.y, s.spot.r, s.spot.ok ? 1 : 2] : [0, 0, 0, 0],
      uReach: s.reach ? [s.reach.x, s.reach.y, s.reach.r, s.reach.alpha] : [0, 0, 0, 0],
      uCase: tel.casing, uAimC: SIDE_COLORS.aim, uHitC: SIDE_COLORS.rebound, uHomeC: tel.home,
    });
    R.plane.draw();
  }

  /** The elastic cord behind the pulled disc: strength shows as colour, thinning and shiver — never as a number. */
  function cord(batch, c, cam, now) {
    const heat = (k) => {
      const a = [0.1, 0.55, 1];
      const b = [1, 0.46, 0.06];
      const d = [1, 0.2, 0.05];
      const u = clamp((k - 0.1) / 0.45);
      const v = clamp((k - 0.62) / 0.38);
      return a.map((x, i) => lerp(lerp(x, b[i], u), d[i], v));
    };
    const col = heat(c.pull).map((x) => x * 1.35);
    const n = 14;
    const side = [-c.dy, c.dx];
    const len = c.r + 0.05 + c.pull * 0.3;
    const amp = 0.006 * c.pull * c.pull;
    const at = (k, off) => {
      const w = Math.sin(k * 9 + now * 70) * amp * Math.sin(Math.PI * k) + off * (1 - k) ** 1.5;
      const d = lerp(c.r * 0.6, len, k);
      return [c.x - c.dx * d + side[0] * w, 0.05 + 0.02 * k, c.y - c.dy * d + side[1] * w];
    };
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
      const w = lerp(0.0085, 0.0045, c.pull);
      batch.streak(at(i / n, s * c.r * 0.8), at((i + 1) / n, s * c.r * 0.8), w, w, [...col, 1], [...col, 1], cam.dir, SPRITE.ribbon);
    }
    const end = at(1, 0);
    batch.billboard(end, 0.05 + 0.03 * c.pull, [...col, 0.55], cam.right, cam.up, SPRITE.glow);
    batch.billboard(end, 0.02, [1.4, 1.35, 1.25, 1], cam.right, cam.up, SPRITE.glow);
    for (let i = 0; i < Math.round(c.pull * 10); i++) {
      const k = (now * 1.7 + hash(i, 4)) % 1;
      const a = hash(i, 9) * TAU;
      const d = lerp(0.13, 0.015, k);
      batch.billboard([end[0] + Math.cos(a) * d, end[1] + 0.02, end[2] + Math.sin(a) * d], 0.0055, [...col, k], cam.right, cam.up, SPRITE.glow);
    }
  }

  build();
  return api;
}
