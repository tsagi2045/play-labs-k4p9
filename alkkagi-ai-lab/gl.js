/**
 * gl.js — small WebGL 2 toolkit: math, programs, meshes, dynamic batches, baked textures, MSAA + glow + tonemap.
 *
 * Adapted from the visual-direction-v2 prototype. Everything maps to Godot 4 `Compatibility`: plain meshes,
 * 8-bit targets, MSAA, a small LDR glow. Nothing is loaded from disk or network. GL failures always throw.
 */

class GLError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GLError';
  }
}

/* ----------------------------------------------------------------- math -- */

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Stable 0..1 hash for look-only variation (never used by the simulation). */
export const hash = (i, seed = 0) => {
  const s = Math.sin(i * 127.1 + seed * 311.7 + 74.7) * 43758.5453;
  return s - Math.floor(s);
};

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
};

/** Column-major 4x4 matrices. */
export const mat4 = {
  identity: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  translate: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
  scale: (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
  axisAngle(axis, a) {
    const [x, y, z] = v3.norm(axis);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const k = 1 - c;
    return [c + x * x * k, y * x * k + z * s, z * x * k - y * s, 0, x * y * k - z * s, c + y * y * k, z * y * k + x * s, 0, x * z * k + y * s, y * z * k - x * s, c + z * z * k, 0, 0, 0, 0, 1];
  },
  perspective(fovY, aspect, near, far) {
    const f = 1 / Math.tan(fovY / 2);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  },
  lookAt(eye, target, up = [0, 1, 0]) {
    const z = v3.norm(v3.sub(eye, target));
    const x = v3.norm(v3.cross(up, z));
    const y = v3.cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -v3.dot(x, eye), -v3.dot(y, eye), -v3.dot(z, eye), 1];
  },
  invert(m) {
    const [a, b, c, d, e, f, g, h, i, j, k, l, n, o, p, q] = m;
    const b0 = a * f - b * e, b1 = a * g - c * e, b2 = a * h - d * e, b3 = b * g - c * f, b4 = b * h - d * f, b5 = c * h - d * g;
    const b6 = i * o - j * n, b7 = i * p - k * n, b8 = i * q - l * n, b9 = j * p - k * o, b10 = j * q - l * o, b11 = k * q - l * p;
    const det = b0 * b11 - b1 * b10 + b2 * b9 + b3 * b8 - b4 * b7 + b5 * b6;
    if (!det) throw new GLError('mat4.invert: singular matrix');
    const s = 1 / det;
    return [
      (f * b11 - g * b10 + h * b9) * s, (c * b10 - b * b11 - d * b9) * s, (o * b5 - p * b4 + q * b3) * s, (k * b4 - j * b5 - l * b3) * s,
      (g * b8 - e * b11 - h * b7) * s, (a * b11 - c * b8 + d * b7) * s, (p * b2 - n * b5 - q * b1) * s, (i * b5 - k * b2 + l * b1) * s,
      (e * b10 - f * b8 + h * b6) * s, (b * b8 - a * b10 - d * b6) * s, (n * b4 - o * b2 + q * b0) * s, (j * b2 - i * b4 - l * b0) * s,
      (f * b7 - e * b9 - g * b6) * s, (a * b9 - b * b7 + c * b6) * s, (o * b1 - n * b3 - p * b0) * s, (i * b3 - j * b1 + k * b0) * s,
    ];
  },
  /** Inverse-transpose upper 3x3, for normals under squash and stretch. */
  normal3(m) {
    const i = mat4.invert(m);
    return [i[0], i[4], i[8], i[1], i[5], i[9], i[2], i[6], i[10]];
  },
  point(m, p) {
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return [(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w, (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]) / w];
  },
};

/* ------------------------------------------------------- context & errors -- */

export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) throw new GLError('WebGL 2 is unavailable (hardware acceleration may be off).');
  return gl;
}

export function checkGL(gl, where) {
  const e = gl.getError();
  if (e !== gl.NO_ERROR && e !== gl.CONTEXT_LOST_WEBGL) throw new GLError(`${where}: gl.getError() = 0x${e.toString(16)}`);
}

/** Fixed attribute slots shared by every mesh and shader. */
const ATTRIBS = { aPos: 0, aNormal: 1, aLocal: 2, aColor: 3 };

export function createProgram(gl, name, vertexSource, fragmentSource) {
  const compile = (type, label, source) => {
    const src = `#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n${source}`;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || 'no info log';
      const line = Number((/ERROR: \d+:(\d+)/.exec(log) || [])[1] || 0);
      const near = src.split('\n').slice(Math.max(0, line - 3), line + 2).map((l, i) => `${Math.max(1, line - 2) + i}| ${l}`).join('\n');
      throw new GLError(`[${name}] ${label} shader failed to compile:\n${log}\n${near}`);
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, 'vertex', vertexSource);
  const fs = compile(gl.FRAGMENT_SHADER, 'fragment', fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  for (const [attr, slot] of Object.entries(ATTRIBS)) gl.bindAttribLocation(program, slot, attr);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new GLError(`[${name}] program failed to link:\n${gl.getProgramInfoLog(program)}`);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  const uniforms = new Map();
  let units = 0;
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    uniforms.set(info.name.replace(/\[0\]$/, ''), { type: info.type, size: info.size, loc: gl.getUniformLocation(program, info.name), unit: info.type === gl.SAMPLER_2D ? units++ : -1 });
  }
  const declared = vertexSource + fragmentSource;
  return {
    name,
    use() {
      gl.useProgram(program);
      return this;
    },
    /** Typed uniform setter. Optimised-out uniforms are fine; undeclared names are a bug and throw. */
    set(values) {
      for (const key in values) {
        const value = values[key];
        const u = uniforms.get(key);
        if (!u) {
          if (!declared.includes(key)) throw new GLError(`[${name}] unknown uniform "${key}"`);
          continue;
        }
        switch (u.type) {
          case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, value) : gl.uniform1f(u.loc, value); break;
          case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, value); break;
          case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, value); break;
          case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, value); break;
          case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, value); break;
          case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, value); break;
          case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, value); break;
          case gl.SAMPLER_2D:
            gl.activeTexture(gl.TEXTURE0 + u.unit);
            gl.bindTexture(gl.TEXTURE_2D, value);
            gl.uniform1i(u.loc, u.unit);
            break;
          default: throw new GLError(`[${name}] unsupported uniform type for "${key}"`);
        }
      }
      return this;
    },
    dispose: () => gl.deleteProgram(program),
  };
}

/* ---------------------------------------------------------------- meshes -- */

/** `color` is optional vec4; meshes without it read the constant (1,1,1,0). */
export function createMesh(gl, { position, normal, local, color, index }) {
  const vao = gl.createVertexArray();
  const buffers = [];
  gl.bindVertexArray(vao);
  const attach = (slot, data, size) => {
    if (!data || !data.length) return;
    const b = gl.createBuffer();
    buffers.push(b);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, size, gl.FLOAT, false, 0, 0);
  };
  attach(ATTRIBS.aPos, position, 3);
  attach(ATTRIBS.aNormal, normal, 3);
  attach(ATTRIBS.aLocal, local, 3);
  attach(ATTRIBS.aColor, color, 4);
  gl.vertexAttrib4f(ATTRIBS.aColor, 1, 1, 1, 0);
  const ib = gl.createBuffer();
  buffers.push(ib);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  const count = index.length;
  return {
    draw() {
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    },
    dispose() {
      gl.deleteVertexArray(vao);
      buffers.forEach((b) => gl.deleteBuffer(b));
    },
  };
}

const fullscreen = () => ({ position: [-1, -1, 0, 3, -1, 0, -1, 3, 0], index: [0, 1, 2] });

/** Per-frame triangle batch for trails, sparks, ribbons and glows. Vertex = pos3 normal3 local3 color4. */
export function createBatch(gl, maxVertices = 12000) {
  const stride = 13;
  const data = new Float32Array(maxVertices * stride);
  let n = 0;
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  [[ATTRIBS.aPos, 3, 0], [ATTRIBS.aNormal, 3, 12], [ATTRIBS.aLocal, 3, 24], [ATTRIBS.aColor, 4, 36]].forEach(([slot, size, offset]) => {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, size, gl.FLOAT, false, stride * 4, offset);
  });
  gl.bindVertexArray(null);
  const UV = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const api = {
    clear() {
      n = 0;
    },
    get room() {
      return maxVertices - n;
    },
    vertex(p, u, v, kind, c) {
      const o = n++ * stride;
      data[o] = p[0]; data[o + 1] = p[1]; data[o + 2] = p[2];
      data[o + 3] = 0; data[o + 4] = 1; data[o + 5] = 0;
      data[o + 6] = u; data[o + 7] = v; data[o + 8] = kind;
      data[o + 9] = c[0]; data[o + 10] = c[1]; data[o + 11] = c[2]; data[o + 12] = c[3];
    },
    /** Quad with per-corner colours; look-only, so a full batch simply drops the extra particle. */
    quad(p, c, kind) {
      if (n + 6 > maxVertices) return;
      for (const i of [0, 1, 2, 0, 2, 3]) api.vertex(p[i], UV[i][0], UV[i][1], kind, c[i]);
    },
    streak(a, b, wa, wb, ca, cb, view, kind = 0) {
      const side = v3.norm(v3.cross(v3.sub(a, b), view));
      api.quad([v3.mad(b, side, -wb), v3.mad(b, side, wb), v3.mad(a, side, wa), v3.mad(a, side, -wa)], [cb, cb, ca, ca], kind);
    },
    billboard(p, size, c, right, up, kind = 0, angle = 0, stretch = 1) {
      const cs = Math.cos(angle) * size;
      const sn = Math.sin(angle) * size;
      const r = v3.add(v3.scale(right, cs), v3.scale(up, sn));
      const u = v3.scale(v3.add(v3.scale(right, -sn), v3.scale(up, cs)), stretch);
      api.quad([v3.sub(v3.sub(p, r), u), v3.sub(v3.add(p, r), u), v3.add(v3.add(p, r), u), v3.add(v3.sub(p, r), u)], [c, c, c, c], kind);
    },
    draw() {
      if (!n) return;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, n * stride));
      gl.drawArrays(gl.TRIANGLES, 0, n);
    },
  };
  return api;
}

/* -------------------------------------------------------------- textures -- */

function createTarget(gl, width, height, format, mips = 1) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, mips, format, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  assertFramebuffer(gl, `target ${width}x${height}`);
  return {
    tex, fbo, width, height,
    dispose() {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
    },
  };
}

function assertFramebuffer(gl, label) {
  const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (s !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new GLError(`Framebuffer incomplete (${label}): 0x${s.toString(16)}`);
}

const VS_FULL = 'layout(location=0) in vec3 aPos; out vec2 vUv; void main(){ vUv=aPos.xy*.5+.5; gl_Position=vec4(aPos.xy,0.,1.); }';

/** Render procedural materials once into mip-mapped textures ({ name: fragment source reading vUv }). */
export function bakeTextures(gl, size, passes, uniforms = {}) {
  const quad = createMesh(gl, fullscreen());
  const mips = Math.floor(Math.log2(size)) + 1;
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  const out = {};
  for (const [name, fs] of Object.entries(passes)) {
    const target = createTarget(gl, size, size, gl.RGBA8, mips);
    gl.viewport(0, 0, size, size);
    const program = createProgram(gl, `bake/${name}`, VS_FULL, fs);
    program.use().set(uniforms);
    quad.draw();
    program.dispose();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, target.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    gl.deleteFramebuffer(target.fbo);
    checkGL(gl, `bake ${name}`);
    out[name] = target.tex;
  }
  quad.dispose();
  return out;
}

/* -------------------------------------- MSAA + 8-bit LDR + glow + tonemap -- */

const FS_DOWN = `in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uThreshold;
void main(){
  vec3 c=texture(uTex,vUv).rgb*4.;
  c+=texture(uTex,vUv+uPx*vec2(-1.,-1.)).rgb+texture(uTex,vUv+uPx*vec2(1.,-1.)).rgb+texture(uTex,vUv+uPx*vec2(-1.,1.)).rgb+texture(uTex,vUv+uPx*vec2(1.,1.)).rgb;
  c/=8.;
  if(uThreshold>0.){ float l=max(c.r,max(c.g,c.b)),t=clamp((l-uThreshold*.72)/(uThreshold*.46),0.,1.); c*=t*t*(3.-2.*t)*1.45; }
  o=vec4(clamp(c,0.,1.),1.);
}`;
const FS_UP = `in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uGain;
void main(){
  vec3 c=texture(uTex,vUv).rgb*4.;
  c+=(texture(uTex,vUv+uPx*vec2(-1.,0.)).rgb+texture(uTex,vUv+uPx*vec2(1.,0.)).rgb+texture(uTex,vUv+uPx*vec2(0.,-1.)).rgb+texture(uTex,vUv+uPx*vec2(0.,1.)).rgb)*2.;
  c+=texture(uTex,vUv+uPx*vec2(-1.,-1.)).rgb+texture(uTex,vUv+uPx*vec2(1.,-1.)).rgb+texture(uTex,vUv+uPx*vec2(-1.,1.)).rgb+texture(uTex,vUv+uPx*vec2(1.,1.)).rgb;
  o=vec4(c/16.*uGain,1.);
}`;
const FS_COMPOSITE = `in vec2 vUv; out vec4 o; uniform sampler2D uScene,uBloom; uniform float uGlow,uExposure,uVignette,uContrast,uFlash,uDrain; uniform vec2 uSize; uniform vec3 uFlashCol;
float h(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
vec3 neutral(vec3 c){ float m=max(c.r,max(c.g,c.b)); if(m<.76) return c; float d=.24; float n=1.-d*d/(m+d-.76); c*=n/m; float g=1.-1./(.15*(m-n)+1.); return mix(c,vec3(n),g); }
void main(){
  vec3 c=texture(uScene,vUv).rgb+texture(uBloom,vUv).rgb*uGlow;
  c*=uExposure;
  c=mix(c,vec3(dot(c,vec3(.2126,.7152,.0722)))*.82,uDrain);
  c+=uFlashCol*uFlash;
  vec2 q=(vUv-.5)*vec2(min(uSize.x/uSize.y,1.8)/1.25,1.);
  float v=clamp((length(q)*1.35-.30)/.72,0.,1.); c*=1.-uVignette*v*v*(3.-2.*v);
  c=neutral(c);
  c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c)); c=clamp(c,0.,1.); c=mix(c,c*c*(3.-2.*c),uContrast);
  o=vec4(c+(h(gl_FragCoord.xy)-.5)/255.,1.);
}`;

/** `look` = { glow, threshold, exposure, vignette, contrast }, passed per frame so themes can switch instantly. */
export function createPost(gl, levels = 5) {
  const format = gl.SRGB8_ALPHA8;
  const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
  const samples = Math.min(4, supported && supported.length ? Math.max(...supported) : 0);
  const quad = createMesh(gl, fullscreen());
  const down = createProgram(gl, 'post/down', VS_FULL, FS_DOWN);
  const up = createProgram(gl, 'post/up', VS_FULL, FS_UP);
  const composite = createProgram(gl, 'post/composite', VS_FULL, FS_COMPOSITE);
  let W = 0;
  let H = 0;
  let msaa = null;
  let scene = null;
  let chain = [];
  const release = () => {
    if (msaa) {
      gl.deleteFramebuffer(msaa.fbo);
      gl.deleteRenderbuffer(msaa.color);
      gl.deleteRenderbuffer(msaa.depth);
    }
    if (scene) scene.dispose();
    chain.forEach((c) => c.dispose());
    msaa = scene = null;
    chain = [];
  };
  return {
    quad,
    resize(w, h) {
      if (w === W && h === H && msaa) return;
      release();
      W = w;
      H = h;
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      const buffer = (fmt, attach) => {
        const rb = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attach, gl.RENDERBUFFER, rb);
        return rb;
      };
      msaa = { fbo, color: buffer(format, gl.COLOR_ATTACHMENT0), depth: buffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT) };
      assertFramebuffer(gl, `MSAA x${samples} ${w}x${h}`);
      scene = createTarget(gl, w, h, format);
      for (let i = 1; i <= levels; i++) chain.push(createTarget(gl, Math.max(2, w >> i), Math.max(2, h >> i), gl.RGBA8));
    },
    begin() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, msaa.fbo);
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
    end(look, { flash = 0, flashColor = [1, 1, 1], drain = 0 } = {}) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msaa.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scene.fbo);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.depthMask(false);
      let src = scene;
      down.use();
      chain.forEach((dst, i) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.width, dst.height);
        down.set({ uTex: src.tex, uPx: [1 / src.width, 1 / src.height], uThreshold: i === 0 ? look.threshold : 0 });
        quad.draw();
        src = dst;
      });
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      up.use();
      for (let i = chain.length - 1; i > 0; i--) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, chain[i - 1].fbo);
        gl.viewport(0, 0, chain[i - 1].width, chain[i - 1].height);
        up.set({ uTex: chain[i].tex, uPx: [1 / chain[i].width, 1 / chain[i].height], uGain: 0.8 });
        quad.draw();
      }
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      composite.use().set({ uScene: scene.tex, uBloom: chain[0].tex, uGlow: look.glow, uExposure: look.exposure, uVignette: look.vignette, uContrast: look.contrast, uSize: [W, H], uFlash: flash, uFlashCol: flashColor, uDrain: drain });
      quad.draw();
    },
  };
}

/* ---------------------------------------------------------------- camera -- */

/**
 * Perspective camera on a fixed direction that always fits `points` inside NDC limits { left, right, top, bottom },
 * whatever the window shape. When a side panel eats into the frame the lens slides sideways instead of turning, so the
 * board never changes perspective. Moves between fits are eased.
 */
export function createCamera({ pitch, fov, points }) {
  const dir = [0, Math.sin(pitch), Math.cos(pitch)];
  const right = [1, 0, 0];
  const up = v3.cross(dir, right);
  let aspect = 1;
  let goal = null;
  let pose = null; // { distance, centre, slide }
  const build = ({ distance, centre, slide }, off = [0, 0, 0]) => {
    const target = [off[0], off[1], centre + off[2]];
    const eye = v3.mad(target, dir, distance);
    const proj = mat4.perspective(fov, aspect, Math.max(0.1, distance - 4), distance + 30);
    return { eye, target, viewProj: mat4.mul(mat4.translate(slide, 0, 0), mat4.mul(proj, mat4.lookAt(eye, target))) };
  };
  const bounds = (distance, centre) => {
    const { viewProj } = build({ distance, centre, slide: 0 });
    const b = { x: 0, top: -9, bottom: 9 };
    for (const p of points) {
      const q = mat4.point(viewProj, p);
      b.x = Math.max(b.x, Math.abs(q[0]));
      b.top = Math.max(b.top, q[1]);
      b.bottom = Math.min(b.bottom, q[1]);
    }
    return b;
  };
  return {
    fit(a, m) {
      aspect = a;
      const centreFor = (distance) => {
        let s = 0;
        let step = 1;
        for (let i = 0; i < 22; i++) {
          const b = bounds(distance, s);
          s += (b.top + b.bottom > m.top + m.bottom ? -1 : 1) * step;
          step *= 0.62;
        }
        return s;
      };
      let lo = 2.4;
      let hi = 60;
      for (let i = 0; i < 26; i++) {
        const mid = (lo + hi) / 2;
        const b = bounds(mid, centreFor(mid));
        if (b.x * 2 <= m.right - m.left && b.top - b.bottom <= m.top - m.bottom) hi = mid;
        else lo = mid;
      }
      const centre = centreFor(hi);
      const half = bounds(hi, centre).x;
      goal = { distance: hi, centre, slide: Math.max(0, m.left + half) + Math.min(0, m.right - half) };
      pose = pose || { ...goal };
    },
    snap() {
      pose = { ...goal };
    },
    /** Step toward the latest fit. Returns whether anything moved. */
    ease(dt) {
      const k = 1 - Math.exp(-dt * 14);
      let moved = false;
      for (const key of ['distance', 'centre', 'slide']) {
        const d = goal[key] - pose[key];
        if (d === 0) continue;
        pose[key] = Math.abs(d) < 1e-4 ? goal[key] : pose[key] + d * k;
        moved = true;
      }
      return moved;
    },
    /** zoom > 1 moves in; x, y shake the frame in screen axes. */
    at({ zoom = 1, x = 0, y = 0 } = {}) {
      const cam = build({ ...pose, distance: pose.distance / zoom }, v3.add(v3.scale(right, x), v3.scale(up, y)));
      return { ...cam, dir, right, up, inverse: mat4.invert(cam.viewProj) };
    },
  };
}

/** Screen point (NDC) -> board plane y = 0, as [x, z]. */
export function pickBoard(cam, nx, ny) {
  const a = mat4.point(cam.inverse, [nx, ny, -1]);
  const b = mat4.point(cam.inverse, [nx, ny, 1]);
  const k = a[1] / (a[1] - b[1]);
  return [a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k];
}
