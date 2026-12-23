/**
 * geo.js — procedural mesh builders: lathes, faceted lofts, crystals, horns, and the column-tile Go board.
 *
 * Builders return plain arrays { position, normal, local, color, index }. Discs are modelled at unit radius (1 = the
 * physics collider), y up, face toward +z (the camera). `color` alpha: 0..1 = metalness, > 1.5 = emissive.
 */
import { TAU, clamp, hash, mat4, v3 } from './gl.js';

const emptyGeo = () => ({ position: [], normal: [], local: [], color: [], index: [] });

export const trs = (x, y, z, sx = 1, sy = sx, sz = sx, rot = null) => mat4.mul(mat4.translate(x, y, z), rot ? mat4.mul(rot, mat4.scale(sx, sy, sz)) : mat4.scale(sx, sy, sz));

/** Rotation that carries +y onto `dir`. */
export function aim(dir) {
  const d = v3.norm(dir);
  if (d[1] > 0.99999) return mat4.identity();
  return mat4.axisAngle([d[2], 0, -d[0]], Math.acos(clamp(d[1], -1, 1)));
}

/** Merge parts [{ geo, m, color }] into one mesh; `color` overrides the part's own vertex colours. */
export function merge(parts) {
  const g = emptyGeo();
  for (const { geo, m = mat4.identity(), color = null } of parts) {
    const base = g.position.length / 3;
    const nm = mat4.normal3(m);
    const flip = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
    for (let i = 0; i < geo.position.length; i += 3) {
      const x = geo.position[i], y = geo.position[i + 1], z = geo.position[i + 2];
      const a = geo.normal[i], b = geo.normal[i + 1], c = geo.normal[i + 2];
      g.position.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
      g.normal.push(...v3.norm([nm[0] * a + nm[3] * b + nm[6] * c, nm[1] * a + nm[4] * b + nm[7] * c, nm[2] * a + nm[5] * b + nm[8] * c]));
      g.local.push(geo.local[i] || 0, geo.local[i + 1] || 0, geo.local[i + 2] || 0);
      const k = (i / 3) * 4;
      g.color.push(...(color || (geo.color.length ? geo.color.slice(k, k + 4) : [1, 1, 1, 0])));
    }
    for (let i = 0; i < geo.index.length; i += 3) {
      const [a, b, c] = [geo.index[i], geo.index[i + 1], geo.index[i + 2]];
      g.index.push(base + a, base + (flip ? c : b), base + (flip ? b : c));
    }
  }
  return g;
}

/** One flat normal per triangle (chiselled look). Keeps local coords and colours. */
function flatShade(geo) {
  const g = emptyGeo();
  for (let i = 0; i < geo.index.length; i += 3) {
    const id = [geo.index[i], geo.index[i + 1], geo.index[i + 2]];
    const v = id.map((k) => geo.position.slice(k * 3, k * 3 + 3));
    const n = v3.norm(v3.cross(v3.sub(v[1], v[0]), v3.sub(v[2], v[0])));
    id.forEach((k, j) => {
      g.position.push(...v[j]);
      g.normal.push(...n);
      g.local.push(geo.local[k * 3] || 0, geo.local[k * 3 + 1] || 0, geo.local[k * 3 + 2] || 0);
      if (geo.color && geo.color.length) g.color.push(...geo.color.slice(k * 4, k * 4 + 4));
      g.index.push(g.index.length);
    });
  }
  return g;
}

/** Lathe a [radius, y, color?] profile around +y, smooth where the profile is smooth. aLocal = (angle, profile, radius). */
export function lathe(profile, { sides = 56, color = [1, 1, 1, 0], crease = 0.6 } = {}) {
  const g = emptyGeo();
  const bands = profile.slice(1).map((b, i) => {
    const a = profile[i];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  });
  const blend = (a, b) => {
    if (!b || a[0] * b[0] + a[1] * b[1] < crease) return a;
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  bands.forEach((n, j) => {
    const lo = blend(n, bands[j - 1]);
    const hi = blend(n, bands[j + 1]);
    const base = g.position.length / 3;
    const tint = profile[j + 1][2] || color;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (const [k, nn] of [[j, lo], [j + 1, hi]]) {
        g.position.push(profile[k][0] * c, profile[k][1], profile[k][0] * s);
        g.normal.push(nn[0] * c, nn[1], nn[0] * s);
        g.local.push(i / sides, k / (profile.length - 1), profile[k][0]);
        g.color.push(...tint);
      }
      if (i < sides) g.index.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
    }
  });
  return g;
}

export function sphere(rows = 16, sides = 24) {
  return lathe(Array.from({ length: rows + 1 }, (_, i) => {
    const a = -Math.PI / 2 + (i / rows) * Math.PI;
    return [Math.max(1e-4, Math.cos(a)), Math.sin(a)];
  }), { sides, crease: -1 });
}

export function torus(r = 1, tube = 0.1, sides = 48, ring = 10) {
  return lathe(Array.from({ length: ring + 1 }, (_, i) => {
    const a = -Math.PI / 2 + (i / ring) * TAU;
    return [r + Math.cos(a) * tube, Math.sin(a) * tube];
  }), { sides, crease: -1 });
}

/** Closed outline (unit radius) as [x, z] points; wide = tooth tip, narrow = notch floor. */
export function sawOutline(teeth, { tip = 1.05, notch = 0.84, lean = 0.62 } = {}) {
  const pts = [];
  for (let i = 0; i < teeth; i++) {
    // Long rising edge, short drop: reads as a blade, never as a circle. Offset keeps a flat side toward the camera.
    for (const [k, r] of [[0, notch], [lean, tip], [lean + 0.16, tip * 0.985]]) {
      const a = ((i + k) / teeth) * TAU + Math.PI / 2 - (lean * 0.5 * TAU) / teeth;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  return pts;
}

/** Gear-like outline with square teeth (Ironclad). */
export function gearOutline(teeth, { tip = 1.04, notch = 0.88 } = {}) {
  const pts = [];
  for (let i = 0; i < teeth; i++) {
    for (const [k, r] of [[0.06, notch], [0.16, tip], [0.64, tip], [0.74, notch]]) {
      const a = ((i + k) / teeth) * TAU + Math.PI / 2 - (0.4 * TAU) / teeth;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  return pts;
}

/**
 * Faceted loft of an outline through rows { s, y, round, color }: `round` 0 keeps the outline, 1 melts it to a circle.
 * The last row is closed with a shallow cap. aLocal = (angle, row 0..1, radius).
 */
export function facetLoft(path, rows, capRise = 0.03) {
  const g = emptyGeo();
  const n = path.length;
  const at = (row, i) => {
    const [x, z] = path[i % n];
    const l = Math.hypot(x, z);
    const r = (l + (0.96 - l) * (row.round || 0)) * row.s;
    return [(x / l) * r, row.y, (z / l) * r];
  };
  const tri = (a, b, c, v, color) => {
    const nn = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
    for (const p of [a, b, c]) {
      g.position.push(...p);
      g.normal.push(...nn);
      g.local.push(Math.atan2(p[2], p[0]) / TAU, v, Math.hypot(p[0], p[2]));
      g.color.push(...color);
      g.index.push(g.index.length);
    }
  };
  rows.slice(1).forEach((row, j) => {
    const prev = rows[j];
    const color = row.color || [1, 1, 1, 0];
    for (let i = 0; i < n; i++) {
      const a = at(prev, i), b = at(prev, i + 1), c = at(row, i + 1), d = at(row, i);
      tri(a, c, b, (j + 1) / rows.length, color);
      tri(a, d, c, (j + 1) / rows.length, color);
    }
  });
  const last = rows[rows.length - 1];
  const top = [0, last.y + capRise, 0];
  for (let i = 0; i < n; i++) tri(at(last, i), top, at(last, i + 1), 1, last.capColor || last.color || [1, 1, 1, 0]);
  return g;
}

/** Prism with a pointed tip along +y, base at y = 0, height 1, radius 1. aLocal.y = height. */
export function crystal(sides = 6, shoulder = 0.62, waist = 0.82, skew = 0.12) {
  const g = emptyGeo();
  const rings = [[waist, 0], [1, shoulder * 0.5], [0.86, shoulder]];
  for (const [r, y] of rings) for (let i = 0; i < sides; i++) {
    const a = (i / sides) * TAU + 0.3;
    g.position.push(Math.cos(a) * r, y, Math.sin(a) * r);
    g.local.push(i / sides, y, r);
  }
  g.position.push(skew, 1, skew * 0.4);
  g.local.push(0, 1, 0);
  for (let j = 0; j < 3; j++) for (let i = 0; i < sides; i++) {
    const a = j * sides + i;
    const b = j * sides + ((i + 1) % sides);
    if (j === 2) g.index.push(a, 3 * sides, b);
    else g.index.push(a, a + sides, b, b, a + sides, b + sides);
  }
  return flatShade(g);
}

/** Curved tapering horn: grows along +y and hooks toward +x. aLocal.y = 0 at the root, 1 at the tip. */
export function horn({ bend = 1.2, length = 1, base = 0.2, sides = 14, segments = 14, ridges = 0 } = {}) {
  const g = emptyGeo();
  let x = 0;
  let y = 0;
  for (let j = 0; j <= segments; j++) {
    const k = j / segments;
    const a = Math.PI / 2 + bend * 0.45 - bend * 1.5 * k;
    const r = base * (1 - k) ** 0.78 * (1 + ridges * 0.09 * Math.sin(k * 30) * (1 - k)) + 0.004;
    const nx = Math.cos(a - Math.PI / 2);
    const ny = Math.sin(a - Math.PI / 2);
    for (let i = 0; i <= sides; i++) {
      const b = (i / sides) * TAU;
      g.position.push(x + nx * Math.cos(b) * r, y + ny * Math.cos(b) * r, Math.sin(b) * r);
      g.normal.push(nx * Math.cos(b), ny * Math.cos(b), Math.sin(b));
      g.local.push(i / sides, k, r);
      if (j < segments && i < sides) {
        const p = j * (sides + 1) + i;
        g.index.push(p, p + sides + 1, p + 1, p + 1, p + sides + 1, p + sides + 2);
      }
    }
    x += (Math.cos(a) * length) / segments;
    y += (Math.sin(a) * length) / segments;
  }
  return g;
}

/** Flat plate extruded from a 2D outline (x, y), centred on z, with a bevelled front. Used for bolts and emblems. */
export function plate(outline, depth = 0.12, bevel = 0.8) {
  const g = emptyGeo();
  const n = outline.length;
  const c = outline.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0]);
  const ring = (k, z) => outline.map(([x, y]) => [c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k, z]);
  const rows = [ring(bevel, -depth), ring(1, -depth * 0.4), ring(1, depth * 0.4), ring(bevel, depth)];
  rows.flat().forEach((p) => {
    g.position.push(...p);
    g.local.push(p[0], p[1], p[2]);
  });
  let area = 0;
  outline.forEach(([x, y], i) => {
    const [u, v] = outline[(i + 1) % n];
    area += x * v - u * y;
  });
  const ccw = area > 0;
  const tri = (a, b, d) => (ccw ? g.index.push(a, b, d) : g.index.push(a, d, b));
  for (let j = 0; j < 3; j++) for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    tri(j * n + i, j * n + k, (j + 1) * n + i);
    tri(j * n + k, (j + 1) * n + k, (j + 1) * n + i);
  }
  // Ear-clip the caps so concave emblems (a lightning bolt) fill correctly.
  const ids = outline.map((_, i) => i);
  const P = (i) => outline[i];
  const cross = (a, b, d) => (P(b)[0] - P(a)[0]) * (P(d)[1] - P(a)[1]) - (P(b)[1] - P(a)[1]) * (P(d)[0] - P(a)[0]);
  const sign = ccw ? 1 : -1;
  let guard = 200;
  while (ids.length > 2 && guard-- > 0) {
    for (let k = 0; k < ids.length; k++) {
      const a = ids[(k + ids.length - 1) % ids.length], b = ids[k], d = ids[(k + 1) % ids.length];
      if (cross(a, b, d) * sign <= 0) continue;
      if (ids.some((q) => q !== a && q !== b && q !== d && cross(a, b, q) * sign >= 0 && cross(b, d, q) * sign >= 0 && cross(d, a, q) * sign >= 0)) continue;
      tri(3 * n + a, 3 * n + b, 3 * n + d);
      tri(a, d, b);
      ids.splice(k, 1);
      break;
    }
  }
  return flatShade(g);
}

/* ------------------------------------------------------------------- board -- */

const RINGS = 8;
const TILE_W = 1 / RINGS;
/** Round board: tiles per ring, outermost first; the last ring is a single centre stone. */
const ARC_TILES = [48, 42, 36, 30, 24, 18, 12, 1];

/** Keep the part of a convex polygon where x*nx + z*nz <= d. */
function clip(poly, nx, nz, d) {
  const out = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const da = a[0] * nx + a[1] * nz - d;
    const db = b[0] * nx + b[1] * nz - d;
    if (da <= 0) out.push(a);
    if (da < 0 !== db < 0 && Math.abs(da - db) > 1e-9) {
      const k = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
    }
  });
  return out;
}

const inset = (poly, d) => {
  // Move every edge of a convex CCW polygon inward by d.
  const n = poly.length;
  const lines = poly.map((a, i) => {
    const b = poly[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
    return [nx, nz, a[0] * nx + a[1] * nz + d];
  });
  return poly.map((_, i) => {
    const [a, b, c] = lines[(i + n - 1) % n];
    const [d2, e, f] = lines[i];
    const det = a * e - b * d2;
    if (Math.abs(det) < 1e-6) return [poly[i][0] + d2 * d, poly[i][1] + e * d];
    return [(c * e - b * f) / det, (a * f - c * d2) / det];
  });
};

/** All tile footprints of the board as { ring, poly (CCW seen from +y down), c: [x, z] }. The physics edge is their outer edge. */
function footprints(round, pit) {
  const tiles = [];
  const push = (ring, poly) => {
    if (poly.length < 3) return;
    const c = poly.reduce((s, p) => [s[0] + p[0] / poly.length, s[1] + p[1] / poly.length], [0, 0]);
    tiles.push({ ring, poly, c });
  };
  const add = (ring, poly) => {
    if (!pit || !poly.some(([x, z]) => Math.abs(x) > pit + 1e-6 && Math.abs(z) > pit + 1e-6)) return push(ring, poly);
    // Bite out the open corner: keep the part inside |x| <= pit, then the part beyond it with |z| <= pit.
    const cx = poly.reduce((s, p) => s + p[0], 0) >= 0 ? 1 : -1;
    const cz = poly.reduce((s, p) => s + p[1], 0) >= 0 ? 1 : -1;
    push(ring, clip(poly, cx, 0, pit));
    push(ring, clip(clip(poly, -cx, 0, -pit), 0, cz, pit));
    return undefined;
  };
  if (round) {
    ARC_TILES.forEach((count, ring) => {
      const outer = 1 - ring * TILE_W;
      const inner = outer - TILE_W;
      if (count === 1) return add(ring, Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * TAU) * outer, Math.sin((i / 16) * TAU) * outer]));
      const sub = Math.max(2, Math.round(96 / count));
      for (let i = 0; i < count; i++) {
        const a0 = ((i + (ring % 2) * 0.5) / count) * TAU;
        const a1 = a0 + TAU / count;
        const arc = (r, from, to) => Array.from({ length: sub + 1 }, (_, k) => {
          const a = from + ((to - from) * k) / sub;
          return [Math.cos(a) * r, Math.sin(a) * r];
        });
        add(ring, [...arc(outer, a0, a1), ...arc(inner, a1, a0)]);
      }
      return undefined;
    });
  } else {
    const n = RINGS * 2;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = -1 + i * TILE_W, z = -1 + j * TILE_W;
      const ring = Math.min(i, j, n - 1 - i, n - 1 - j);
      add(ring, [[x, z], [x + TILE_W, z], [x + TILE_W, z + TILE_W], [x, z + TILE_W]]);
    }
  }
  return tiles;
}

/**
 * The board as falling-ready columns: one { top, side } geometry pair per ring.
 * aLocal = (tile centre x, tile centre z, tile random); aColor = (root 0..1, ring, tile random 2, 0).
 */
export function boardRings(round, pit) {
  const rings = Array.from({ length: RINGS }, () => ({ top: emptyGeo(), side: emptyGeo() }));
  footprints(round, pit).forEach(({ ring, poly, c }, id) => {
    const r1 = hash(id, 3);
    const r2 = hash(id, 9);
    const { top, side } = rings[ring];
    const rim = inset(poly, 0.0008);
    const face = inset(poly, 0.0034);
    const vert = (g, p, n, root) => {
      g.position.push(...p);
      g.normal.push(...n);
      g.local.push(c[0], c[1], r1);
      g.color.push(root, ring, r2, 0);
      return g.position.length / 3 - 1;
    };
    const yTop = 0;
    const yLip = -0.0045;
    // Top face
    const centre = vert(top, [c[0], yTop, c[1]], [0, 1, 0], 0);
    const loop = face.map((p) => vert(top, [p[0], yTop, p[1]], [0, 1, 0], 0));
    loop.forEach((v, i) => top.index.push(centre, loop[(i + 1) % loop.length], v));
    // Bevel, wall, tapered root
    const depth = 0.17 + 0.05 * r1;
    const root = depth + 0.1 + 0.34 * (ring / RINGS) ** 0.8 + 0.26 * r2 * (0.35 + ring / RINGS);
    const waist = poly.map((p) => [c[0] + (p[0] - c[0]) * 0.93, c[1] + (p[1] - c[1]) * 0.93]);
    const tip = poly.map((p) => [c[0] + (p[0] - c[0]) * (0.3 + 0.25 * r1), c[1] + (p[1] - c[1]) * (0.3 + 0.25 * r1)]);
    const rows = [[face, yTop, 0], [rim, yLip, 0], [waist, -depth, 0.4], [tip, -root, 1]];
    for (let j = 0; j < rows.length - 1; j++) {
      const [A, ya, ra] = rows[j];
      const [B, yb, rb] = rows[j + 1];
      for (let i = 0; i < poly.length; i++) {
        const k = (i + 1) % poly.length;
        const a = [A[i][0], ya, A[i][1]], b = [A[k][0], ya, A[k][1]], d = [B[k][0], yb, B[k][1]], e = [B[i][0], yb, B[i][1]];
        const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(e, a)));
        const v = [vert(side, a, n, ra), vert(side, b, n, ra), vert(side, d, n, rb), vert(side, e, n, rb)];
        side.index.push(v[0], v[1], v[2], v[0], v[2], v[3]);
      }
    }
  });
  return rings;
}

/** Bumper post at unit radius, height 1: capped pillar with a soft ring. */
export const post = () => merge([
  { geo: lathe([[0.0001, 0], [1.0, 0], [1.0, 0.1], [0.84, 0.17], [0.76, 0.3], [0.76, 0.62], [0.94, 0.72], [1.0, 0.8, [1, 1, 1, 0]], [1.0, 0.9, [1, 1, 1, 2]], [0.9, 1.0, [1, 1, 1, 0]], [0.5, 1.07], [0.0001, 1.09]], { sides: 40 }) },
]);
