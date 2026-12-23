/**
 * discs.js — the pieces, designed to read at ~55 px.
 *
 * Friend = one smooth round glossy pebble, saturated element colour, teal rim, big round eyes.
 * Foe    = saw-notched dark stone (never a circle), crimson rim, fierce slanted glowing eyes  <- constant grammar
 *          + one swappable twin MARK per theme: obsidian wedges / oni horns / ice shards       <- themes.js
 * A small gem on a foe's crown shows which archetype it is; size shows its weight.
 */
import { TAU, clamp, createMesh, createProgram, mat4, v3 } from './gl.js';
import { aim, crystal, facetLoft, gearOutline, horn, lathe, merge, plate, sawOutline, sphere, torus, trs } from './geo.js';
import { GLSL_COMMON, GLSL_LIGHT } from './shaders.js';
import { SIDE_COLORS } from './themes.js';

/** Element colours: [main, light]. Order follows KINDS in physics-13to1.js. */
export const ELEMENT = [
  { id: 'flame', main: [0.95, 0.088, 0.008], light: [1.25, 0.46, 0.05], css: '#ff7a2e' },
  { id: 'hydro', main: [0.008, 0.14, 0.72], light: [0.09, 0.6, 1.12], css: '#3aa8ff' },
  { id: 'heavy', main: [0.085, 0.1, 0.135], light: [0.95, 0.58, 0.16], css: '#d9ae5f' },
  { id: 'volt', main: [0.95, 0.44, 0.006], light: [1.25, 0.88, 0.1], css: '#ffd83d' },
  { id: 'pulse', main: [0.24, 0.024, 0.62], light: [0.78, 0.26, 1.15], css: '#b57bff' },
  { id: 'ironclad', main: [0.2, 0.2, 0.22], light: [1.3, 0.5, 0.12], css: '#ff6a4a' },
  { id: 'sovereign', main: [0.3, 0.03, 0.1], light: [1.4, 0.25, 0.5], css: '#ff3d8a' },
];

const PITCH = 1.0; // ~57 degrees: the face plane looks straight at the camera
const FACE_N = [0, Math.sin(PITCH), Math.cos(PITCH)];
const FACE_U = [1, 0, 0];
const FACE_V = [0, Math.cos(PITCH), -Math.sin(PITCH)];
const RIM = [1, 1, 1, 2]; // emissive: takes the side colour
const PART = { friend: 0, foe: 1, solid: 2, eye: 3, glare: 4, mark: 5, flame: 6, water: 7, post: 8 };

const basis = (x, y, z, t) => [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, t[0], t[1], t[2], 1];
/** Matrix that places a unit shape on the face plane at (u, v), turned by `roll`, scaled (sx, sy, sz). */
const onFace = (u, v, lift, roll, sx, sy, sz, origin) => {
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  const a = v3.add(v3.scale(FACE_U, c), v3.scale(FACE_V, s));
  const b = v3.add(v3.scale(FACE_U, -s), v3.scale(FACE_V, c));
  const p = v3.add(v3.add(v3.mad(origin, FACE_U, u), v3.scale(FACE_V, v)), v3.scale(FACE_N, lift));
  return basis(v3.scale(a, sx), v3.scale(b, sy), v3.scale(FACE_N, sz), p);
};

/* ------------------------------------------------------------------ friend -- */

function pebble(h, belly = 1) {
  const k = h / 0.64;
  const p = [[0.0001, 0], [0.6, 0], [0.84, 0.045], [0.935, 0.14], [0.95, 0.25], [0.93, 0.35], [0.85, 0.46], [0.7, 0.55], [0.48, 0.61], [0.24, 0.635], [0.0001, 0.64]];
  return merge([
    { geo: lathe(p.map(([r, y]) => [r * (r > 0.5 ? belly : 1), y * k]), { sides: 72, color: [1, 1, 1, 0] }) },
    { geo: torus(0.95, 0.06, 72, 12), m: trs(0, 0.25 * k, 0, 1, 1.05, 1), color: RIM },
  ]);
}

const FRIENDS = [
  { h: 0.66, eye: [0.31, 0.02, 0.255], origin: [0, 0.5, 0.2] },
  { h: 0.56, eye: [0.32, 0.02, 0.255], origin: [0, 0.42, 0.22] },
  { h: 0.8, eye: [0.28, 0.0, 0.215], origin: [0, 0.64, 0.26] },
  { h: 0.62, eye: [0.34, 0.02, 0.28], origin: [0, 0.47, 0.2] },
  { h: 0.64, eye: [0.31, 0.02, 0.25], origin: [0, 0.48, 0.22] },
];

function friendCrest(id) {
  const tongue = (x, z, w, len, lean) => ({ geo: lathe(Array.from({ length: 15 }, (_, i) => {
    const t = i / 14;
    return [Math.max(1e-4, Math.sin(Math.PI * Math.min(1, t * 1.02) ** 0.62) * (1 - t * 0.35)), t];
  }), { sides: 18, crease: -1 }), m: trs(x, 0.44, z, w, len, w * 0.8, aim(lean)) });
  if (id === 'flame') return [{ part: PART.flame, geo: merge([tongue(0, -0.36, 0.25, 0.98, [0.05, 1, -0.42]), tongue(-0.34, -0.26, 0.18, 0.64, [-0.42, 1, -0.3]), tongue(0.34, -0.26, 0.18, 0.7, [0.42, 1, -0.3])]) }];
  if (id === 'hydro') return [{ part: PART.water, geo: merge([
    { geo: horn({ bend: 1.9, length: 1.05, base: 0.24, sides: 18, segments: 22 }), m: trs(-0.1, 0.42, -0.34, 1, 1, 1, aim([-0.1, 1, -0.55])) },
    { geo: horn({ bend: 1.7, length: 0.62, base: 0.16, sides: 14, segments: 16 }), m: trs(-0.42, 0.4, -0.18, 1, 1, 1, aim([-0.35, 1, -0.4])) },
    { geo: sphere(12, 16), m: trs(0.44, 0.72, -0.34, 0.085) },
  ]) }];
  if (id === 'heavy') return [{ part: PART.solid, rough: 0.26, geo: merge([
    { geo: lathe([[0.0001, 0], [0.5, 0], [0.5, 0.13], [0.42, 0.2], [0.22, 0.2], [0.18, 0.13], [0.0001, 0.13]], { sides: 6, crease: 2, color: [0.95, 0.6, 0.18, 1] }), m: trs(0, 0.72, -0.3, 1, 1, 1, aim([0, 1, -0.1])) },
    ...[-1, 1].map((s) => ({ geo: sphere(8, 12), m: trs(s * 0.62, 0.5, -0.2, 0.11, 0.08, 0.11), color: [0.95, 0.6, 0.18, 1] })),
    ...[-1, 1].map((s) => ({ geo: sphere(8, 12), m: trs(s * 0.62, 0.48, 0.3, 0.09, 0.07, 0.09), color: [0.95, 0.6, 0.18, 1] })),
  ]) }];
  if (id === 'volt') return [{ part: PART.solid, rough: 0.3, geo: merge([
    { geo: plate([[-0.06, 1.02], [0.34, 1.02], [0.12, 0.62], [0.36, 0.62], [-0.2, -0.05], [-0.04, 0.42], [-0.28, 0.42]], 0.075, 0.82), m: mat4.mul(trs(0.0, 0.44, -0.36), mat4.axisAngle([1, 0, 0], -0.62)), color: [1.3, 1.08, 0.36, 1.9] },
  ]) }];
  return [
    { part: PART.solid, rough: 0.2, bob: 1, geo: merge([{ geo: sphere(14, 20), m: trs(0, 0, 0, 0.17), color: [1.1, 0.72, 1.3, 1.9] }, { geo: torus(0.36, 0.045, 40, 10), m: mat4.axisAngle([1, 0, 0.25], -0.5), color: [0.9, 0.42, 1.25, 1.8] }]) },
    { part: PART.solid, rough: 0.3, geo: lathe([[0.18, 0.55], [0.11, 0.66], [0.1, 0.78], [0.0001, 0.8]], { sides: 18, color: [0.5, 0.2, 0.8, 0.2] }), m: trs(0, 0, -0.3) },
  ];
}

/* --------------------------------------------------------------------- foe -- */

const BODY = [1, 1, 1, 0];
const EDGE = [1, 1, 1, 0.5]; // shader: lighter facet
/** Saw-notched stone with a sloped crimson ledge that a high camera sees all the way round. */
function foeBody(teeth, h, tip = 1.06, notch = 0.83) {
  const k = h / 0.66;
  return facetLoft(sawOutline(teeth, { tip, notch }), [
    { s: 0.78, y: 0 },
    { s: 0.97, y: 0.09 * k, color: BODY },
    { s: 1.0, y: 0.2 * k, color: BODY },
    { s: 0.985, y: 0.235 * k, color: RIM },
    { s: 0.845, y: 0.325 * k, color: RIM },
    { s: 0.82, y: 0.32 * k, color: BODY },
    { s: 0.74, y: 0.47 * k, round: 0.25, color: EDGE },
    { s: 0.55, y: 0.6 * k, round: 0.5, color: BODY },
    { s: 0.3, y: 0.655 * k, round: 0.85, color: EDGE },
  ], 0.02);
}

function ironcladBody() {
  const path = gearOutline(10);
  return merge([
    { geo: facetLoft(path, [
      { s: 0.8, y: 0 }, { s: 0.98, y: 0.1, color: BODY }, { s: 1.0, y: 0.3, color: BODY }, { s: 0.985, y: 0.335, color: RIM }, { s: 0.87, y: 0.41, color: RIM },
      { s: 0.85, y: 0.405, color: BODY }, { s: 0.8, y: 0.58, round: 0.2, color: EDGE }, { s: 0.62, y: 0.7, round: 0.4, color: BODY }, { s: 0.34, y: 0.75, round: 0.9, color: EDGE },
    ], 0.02) },
  ]);
}
/** Iron over the stone: riveted hoop, crest and nose guard. Same metal in every theme. */
function ironPlates() {
  const [iron, bright] = [[0.3, 0.32, 0.36, 0.85], [0.74, 0.7, 0.62, 0.9]];
  const slab = plate([[-1, -1], [1, -1], [1, 1], [-1, 1]], 1, 0.8);
  const o = foeOrigin(0.75);
  return merge([
    { geo: lathe([[0.79, 0.4], [0.885, 0.425], [0.885, 0.5], [0.79, 0.57]], { sides: 48, crease: 2 }), color: iron },
    ...Array.from({ length: 12 }, (_, i) => {
      const a = ((i + 0.5) / 12) * TAU;
      return { geo: sphere(8, 12), m: trs(Math.cos(a) * 0.86, 0.515, Math.sin(a) * 0.86, 0.062, 0.05, 0.062), color: bright };
    }),
    { geo: slab, m: onFace(0, 0.02, 0.11, 0, 0.062, 0.43, 0.05, o), color: iron },
    { geo: slab, m: trs(0, 0.76, -0.42, 0.085, 0.045, 0.3, mat4.axisAngle([1, 0, 0], -0.32)), color: iron },
    ...[0.3, -0.2].map((v) => ({ geo: sphere(8, 12), m: onFace(0, v, 0.165, 0, 0.036, 0.036, 0.025, o), color: bright })),
  ]);
}
/** Ground claws that light up while the Ironclad braces against the rim. */
const claws = () => merge(Array.from({ length: 6 }, (_, i) => {
  const a = ((i + 0.5) / 6) * TAU + Math.PI / 2;
  return { geo: crystal(4, 0.3, 0.9, 0), m: trs(Math.cos(a) * 0.93, 0.13, Math.sin(a) * 0.93, 0.13, 0.3, 0.1, aim([Math.cos(a), -0.42, Math.sin(a)])), color: [1, 1, 1, 0] };
}));

const FOES = [
  { teeth: 8, h: 0.66 }, { teeth: 8, h: 0.58 }, { teeth: 10, h: 0.84, tip: 1.05, notch: 0.87 }, { teeth: 6, h: 0.6, tip: 1.1, notch: 0.78 }, { teeth: 8, h: 0.66 },
];
const foeOrigin = (h) => [0, h * 0.985, 0.25];

/** The twin mark, one builder per theme. `reach` scales length, `spread` how far the pair opens. */
const MARKS = {
  wedge(root, len, side) {
    return [
      { geo: crystal(4, 0.22, 0.95, 0.05), m: trs(side * 0.44, root, -0.2, 0.165, len, 0.12, aim([side * 0.56, 0.82, -0.5])) },
      { geo: crystal(4, 0.22, 0.95, 0.05), m: trs(side * 0.62, root - 0.06, 0.02, 0.095, len * 0.52, 0.08, aim([side * 0.95, 0.72, -0.2])) },
    ];
  },
  oni(root, len, side) {
    const turn = side > 0 ? mat4.identity() : mat4.scale(-1, 1, 1);
    return [{ geo: horn({ bend: -1.05, length: len * 1.12, base: 0.19, sides: 18, segments: 20, ridges: 1 }), m: mat4.mul(turn, mat4.mul(trs(0.42, root - 0.02, -0.18), mat4.mul(mat4.axisAngle([1, 0, 0], -0.42), mat4.axisAngle([0, 0, 1], -0.62)))) }];
  },
  ice(root, len, side) {
    return [
      { geo: crystal(6, 0.7, 0.62, 0.06), m: trs(side * 0.42, root, -0.22, 0.17, len * 1.32, 0.17, aim([side * 0.46, 0.9, -0.5])) },
      { geo: crystal(6, 0.66, 0.62, 0.06), m: trs(side * 0.62, root - 0.05, -0.08, 0.125, len * 0.84, 0.125, aim([side * 0.95, 0.74, -0.3])) },
      { geo: crystal(6, 0.62, 0.62, 0.06), m: trs(side * 0.22, root + 0.02, -0.34, 0.09, len * 0.6, 0.09, aim([side * 0.12, 0.9, -0.62])) },
    ];
  },
};
const twin = (mark, root, len) => merge([-1, 1].flatMap((s) => MARKS[mark](root, len, s)));
/** Sovereign's crown: the theme mark repeated around the back of the head. */
function crown(mark) {
  const parts = [...MARKS[mark](0.56, 1.02, -1), ...MARKS[mark](0.56, 1.02, 1)];
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.62;
    const d = [Math.cos(a) * 0.55, 0.9, Math.sin(a) * 0.55];
    const len = [0.44, 0.6, 0.86, 0.6, 0.44][i];
    parts.push({ geo: mark === 'oni' ? horn({ bend: 0.2, length: 1, base: 0.16, sides: 12, segments: 12, ridges: 1 }) : crystal(mark === 'ice' ? 6 : 4, mark === 'ice' ? 0.66 : 0.24, 0.8, 0.03), m: trs(Math.cos(a) * 0.5, 0.62, Math.sin(a) * 0.5 + 0.02, mark === 'oni' ? 0.75 : 0.11, len, mark === 'oni' ? 0.75 : 0.11, aim(d)) });
  }
  return merge(parts);
}

/* ----------------------------------------------------------------- shaders -- */

const VS = `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNormal; layout(location=2) in vec3 aLocal; layout(location=3) in vec4 aColor;
uniform mat4 uModel,uVP; uniform mat3 uNormalM; uniform float uMirror,uTime,uSeed; uniform int uPart;
out vec3 vW,vN,vO,vL; out vec4 vC;
void main(){ vec3 p=aPos; if(uPart==6){ float k=aLocal.y*aLocal.y; p.x+=sin(uTime*7.+aLocal.y*4.+uSeed+aPos.x*5.)*.11*k; p.z+=cos(uTime*5.3+aLocal.y*3.+uSeed)*.06*k; p.y*=1.+.06*sin(uTime*11.+uSeed*3.); }
  vec4 w=uModel*vec4(p,1.); vW=w.xyz; vN=uNormalM*aNormal; vO=p; vL=aLocal; vC=aColor; w.y*=uMirror; gl_Position=uVP*w; }`;

const FS = `${GLSL_COMMON}${GLSL_LIGHT}
in vec3 vW,vN,vO,vL; in vec4 vC; out vec4 o;
uniform int uPart,uArch,uTheme; uniform float uTime,uClip,uSeed,uRough,uGlow,uFlash,uHeat;
uniform vec3 uMain,uLight,uRim,uBody2,uTip; uniform vec4 uEye; /* open, squeeze, fear, side */ uniform vec3 uGaze;
void clipMirror(vec3 w){ if(uClip>.5){ vec3 m=vec3(w.x,-w.y,w.z),e=vec3(uCam.x,-uCam.y,uCam.z); float k=e.y/(e.y-m.y); if(w.y<0.||edgeD(mix(e,m,k).xz)<.004) discard; } }
float over(float d,float px){ return sat(.5-d/px); }
void main(){
  clipMirror(vW); vec3 N=normalize(vN),V=normalize(uCam-vW); float NV=dot(N,V); if(NV<0.&&uPart!=1){ N=-N; NV=-NV; } NV=sat(NV);
  float ao=mix(.45,1.,smoothstep(.0,.34,vO.y)); vec3 c=vec3(0.);
  if(uPart==0){
    if(vC.a>1.5){ c=uRim*(.85+.55*uGlow)*(.75+.35*N.y)+vec3(.25)*pw(1.-NV,3.); o=vec4(ldrFit(abyss(c+uFlash,vW.y)),1.); return; }
    float up=smoothstep(.12,.62,vO.y),r=length(vO.xz); vec3 alb=mix(uMain*.55,uMain,up); float rough=.17,metal=0.; vec3 em=vec3(0.);
    if(uArch==0){ float m=vnoise3(vO*3.6+uSeed),k=smoothstep(.10,.0,abs(vnoise3(vO*4.2+uSeed+7.)-.5)); alb=mix(uMain*.42,mix(uMain,uLight,.34),smoothstep(.2,.95,up*.62+m*.5)); em+=vec3(1.2,.42,.05)*k*(1.-up*.65)*(.45+.35*uHeat); }
    else if(uArch==1){ float w=sin(vO.x*9.+sin(vO.z*7.+uTime*.9)*1.6+uTime*.7)*sin(vO.z*8.-uTime*.5); alb=mix(uMain*.45,mix(uMain,uLight,.26),up); alb=mix(alb,uLight*.8,smoothstep(.55,.95,w)*.40*up); em+=uLight*.10*pw(1.-NV,2.); rough=.08; }
    else if(uArch==2){ float hm=vnoise3(vO*11.+uSeed); N=normalize(N+(vec3(vnoise3(vO*9.),vnoise3(vO*9.+7.),vnoise3(vO*9.+3.))-.5)*.20); alb=mix(uMain*.75,uMain*1.9,hm*.5+up*.4); metal=.55; rough=.34; float bd=smoothstep(.03,.0,abs(r-.62))*step(.4,vO.y); alb=mix(alb,uLight,bd); metal=mix(metal,1.,bd); }
    else if(uArch==3){ alb=mix(uMain*.5,mix(uMain,uLight,.34),up); float z=abs(fract(atan(vO.z,vO.x)/TAU*3.+.25+.10*sin(r*22.))-.5); em+=uLight*.35*smoothstep(.05,.0,z)*smoothstep(.95,.5,r)*(.6+.4*sin(uTime*13.+uSeed)); }
    else { float rg=smoothstep(.055,.015,abs(fract(r*2.6-uTime*.28)-.5)*.5); alb=mix(uMain*.45,mix(uMain,uLight,.22),up); em+=uLight*.34*rg*up; }
    alb=mix(alb,alb*.42,smoothstep(.34,.12,length((vO.xz-vec2(0.,.30))*vec2(.72,1.15)))*.35);
    c=surface(vW,alb*.86,metal,rough,N,V,ao*.80,1.,.10)+em; c+=envMap(reflect(-V,N),.05)*(.03+.5*pw(1.-NV,4.))*(1.-metal)*.7; c+=uRim*.16*smoothstep(.16,.0,abs(vO.y-.26))*smoothstep(.80,.95,r); }
  else if(uPart==1){
    if(vC.a>1.5){ c=uRim*(.80+1.15*uGlow)*(.72+.42*N.y); c+=vec3(.55,.12,.08)*pw(1.-NV,3.); o=vec4(ldrFit(abyss(c+uFlash,vW.y)),1.); return; }
    float edge=vC.a>.25?1.:0.,n=vnoise3(vO*7.+uSeed); vec3 alb=mix(uMain,uBody2,edge*.85); float rough=uRough; vec3 em=vec3(0.);
    if(uTheme==1){ float g=vnoise3(vO*vec3(4.,26.,4.)+uSeed); alb*=.7+.6*g; }
    else if(uTheme==2){ alb=mix(alb,vec3(.42,.60,.74),smoothstep(.50,.86,n+N.y*.25)*edge*.42); }
    if(uArch==5){ alb=mix(alb,vec3(.085,.082,.095),.6); rough=.5; }
    c=surface(vW,alb,uArch==5?.65:0.,max(rough,.44),N,V,ao,1.,.15)+em; c+=uRim*(.20+.25*uGlow)*smoothstep(.18,.0,abs(vO.y-.30))*smoothstep(1.,.75,length(vO.xz)); c+=uBody2*1.2*pw(1.-NV,3.); }
  else if(uPart==2){ float e=max(vC.a-1.,0.); vec3 alb=vC.rgb; c=surface(vW,alb,e>0.?0.:vC.a,uRough,N,V,1.,1.,.2)*(e>0.?.35:1.)+alb*e*(.80+.25*uGlow); }
  else if(uPart==3){ /* round, glossy, friendly */
    vec3 g=normalize(uGaze); float d=length(vO-g),px=max(fwidth(d),1e-3); float R=.80-.22*uEye.z; vec3 w=vec3(.95,.97,1.)*(.62+.42*sat(dot(N,uKeyDir)*.5+.5));
    vec3 ir=mix(uMain*.22,uMain*.75+.02,smoothstep(R*.4,R,d)); w=mix(w,ir,over(d-R,px)); w=mix(w,vec3(.006,.006,.012),over(d-R*.70,px)); vec3 h1=normalize(g+vec3(-.34,.30,.12)); w=mix(w,vec3(1.35),over(length(vO-h1)-.25,px)); w=mix(w,vec3(.8,.9,1.),over(length(vO-normalize(g+vec3(.30,-.16,.2)))-.12,px)*.8);
    float lid=dot(vO,vec3(0.,${FACE_V[1].toFixed(4)},${FACE_V[2].toFixed(4)})); float open=mix(-1.05,1.05,uEye.x); float shut=over(open-lid,max(fwidth(lid),1e-3)); vec3 skin=surface(vW,uMain*.8,0.,.3,N,V,1.,1.,.3);
    c=mix(w,skin,shut); c=mix(c,vec3(.01,.008,.015),over(abs(lid-open)-.075,max(fwidth(lid),1e-3))*step(uEye.x,.97)); }
  else if(uPart==4){ /* slanted ember glare under a heavy brow */
    vec2 q=vO.xy; q.x*=uEye.w; float px=max(fwidth(q.x)+fwidth(q.y),1e-3)*.7; float brow=q.y-(mix(-.90,.20,uEye.x)-.16*q.x),low=-q.y-(.62-.18*q.x); float d=max(max(brow,low),length(q)-.96);
    vec3 hot=mix(vec3(1.7,.95,.42),uLight,smoothstep(-.35,.30,d+.22)); hot*=.95+.75*uGlow; float slit=length((q-vec2(-.12+uGaze.x*uEye.w*.3,-.18))*vec2(2.6,1.05))-.40; hot=mix(hot,vec3(.10,.005,.004),over(slit,px)*.92);
    vec3 pit=vec3(.010,.004,.007),lid=mix(pit,surface(vW,uMain,0.,.5,N,V,1.,1.,.15),1.-uEye.x); c=mix(mix(lid,pit,over(abs(low+.10)-.07,px)),hot,over(d,px)); }
  else if(uPart==5){ float h=vL.y; vec3 alb=uMain,em=vec3(0.); float rough=.2;
    if(uTheme==0){ em=uTip*(smoothstep(.45,1.,h)*.62+.10)*(.8+.7*uGlow); alb=mix(uMain,uMain*2.4,step(.5,fract(vL.x*2.))); em+=vec3(.30,.16,.55)*pw(1.-NV,2.)*.55; rough=.10; }
    else if(uTheme==1){ float rg=smoothstep(.25,.0,abs(fract(h*7.)-.5)); alb=mix(uMain*(.62+.45*smoothstep(0.,.35,h)),uTip,smoothstep(.62,.96,h)); alb*=1.-.22*rg*(1.-h); em=uTip*uGlow*.6*smoothstep(.5,1.,h); rough=.30; }
    else { alb=uMain; em=uTip*(.10+.32*pw(1.-NV,1.6)+.30*smoothstep(.5,1.,h))+vec3(1.,.06,.12)*uGlow*.35*h; rough=.07; }
    c=surface(vW,alb,0.,rough,N,V,mix(.5,1.,smoothstep(0.,.25,h)),1.,uTheme==2?.6:.2)*(uTheme==2?.72:1.)+em; }
  else if(uPart==6){ float h=vL.y; c=mix(vec3(1.25,.20,.02),vec3(1.35,.95,.28),smoothstep(.0,.62,1.-h+.25*NV-.1)); c=mix(c,vec3(1.3,.32,.03),smoothstep(.55,1.,h)); c*=.92+.22*uHeat; }
  else if(uPart==8){ c=vC.a>1.5?uLight*(.75+uGlow):surface(vW,uMain,uHeat,uRough,N,V,mix(.4,1.,smoothstep(0.,.5,vO.y)),1.,.2)+uLight*uGlow*.3; }
  else { float f=pw(1.-NV,1.8); c=surface(vW,uMain*.8+uLight*.12,0.,.06,N,V,1.,1.,.6)+uLight*(.16+.55*f); }
  c=mix(c,vec3(1.3,1.25,1.2),uFlash*.75); o=vec4(ldrFit(abyss(c,vW.y)),1.); }`;

/* --------------------------------------------------------------------- kit -- */

export function createDiscKit(gl) {
  const program = createProgram(gl, 'disc', VS, FS);
  const mesh = (g) => createMesh(gl, g);
  const eye = mesh(sphere(18, 28));
  const gem = mesh(crystal(5, 0.5, 0.75, 0));
  const friends = FRIENDS.map((f, i) => ({ ...f, body: mesh(pebble(f.h)), crest: friendCrest(ELEMENT[i].id).map((c) => ({ ...c, mesh: mesh(c.geo) })) }));
  const foes = FOES.map((f) => ({ ...f, body: mesh(foeBody(f.teeth, f.h, f.tip, f.notch)) }));
  const iron = mesh(ironcladBody());
  const plates = mesh(ironPlates());
  const claw = mesh(claws());
  const king = mesh(foeBody(9, 0.72, 1.06, 0.84));
  // Loose shards, never a closed hoop: a hoop on a foe means one thing only, "this one acts next".
  const orbit = mesh(merge(Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * TAU;
    return { geo: crystal(4, 0.5, 0.35, 0), m: trs(Math.cos(a), 0, Math.sin(a), 0.06, 0.32, 0.06, aim([-Math.sin(a), 0, Math.cos(a)])), color: RIM };
  })));
  const marks = {};
  for (const id of Object.keys(MARKS)) marks[id] = { twin: foes.map((f) => mesh(twin(id, f.h * 0.72, f.h > 0.8 ? 0.8 : 0.92))), iron: mesh(twin(id, 0.52, 0.86)), crown: mesh(crown(id)) };
  const I = mat4.identity();

  const put = (model, part, extra) => {
    program.set({ uModel: model, uNormalM: mat4.normal3(model), uPart: part, ...extra });
  };

  /** `d` is one posed disc from renderer.js; `theme` supplies mark + body finish. */
  function drawFriend(d, M) {
    const f = friends[d.kind];
    const el = ELEMENT[d.kind];
    put(M, PART.friend, { uArch: d.kind, uMain: el.main, uLight: el.light, uRim: SIDE_COLORS.player, uGlow: d.glow, uFlash: d.flash, uHeat: d.heat });
    f.body.draw();
    for (const c of f.crest) {
      const m = c.bob ? mat4.mul(M, mat4.mul(trs(0, 1.02 + 0.06 * Math.sin(d.t * 2.6 + d.seed), -0.3), mat4.axisAngle([0, 1, 0.2], d.t * 1.4))) : c.m ? mat4.mul(M, c.m) : M;
      put(m, c.part, { uRough: c.rough || 0.2, uGlow: d.glow + 0.3 * d.heat });
      c.mesh.draw();
    }
    const [ex, ey, er] = f.eye;
    const gx = clamp(d.gaze[0], -1, 1);
    const gz = clamp(d.gaze[1], -1, 1);
    const look = v3.norm(v3.add(FACE_N, v3.add(v3.scale(FACE_U, gx * 0.52), v3.scale(FACE_V, -gz * 0.5))));
    for (const s of [-1, 1]) {
      const wide = 1 + 0.12 * d.fear;
      put(mat4.mul(M, trs(...v3.add(v3.mad(f.origin, FACE_U, s * ex), v3.scale(FACE_V, ey)), er * wide, er * wide * (1 - 0.25 * d.squeeze), er * wide)), PART.eye, { uEye: [d.open * (1 - d.squeeze), d.squeeze, d.fear, s], uGaze: look, uMain: el.main });
      eye.draw();
    }
  }

  function drawFoe(d, M, theme) {
    const boss = d.kind >= 5;
    const f = boss ? null : foes[d.kind];
    const el = ELEMENT[d.kind];
    const h = boss ? 0.75 : f.h;
    put(M, PART.foe, { uArch: d.kind, uMain: theme.foe.body, uBody2: theme.foe.body2, uRough: theme.foe.rough, uRim: SIDE_COLORS.foe, uGlow: d.glow, uFlash: d.flash, uHeat: d.heat });
    (d.kind === 5 ? iron : d.kind === 6 ? king : f.body).draw();
    put(M, PART.mark, { uMain: theme.foe.mark, uTip: theme.foe.tip });
    const set = marks[theme.mark];
    (d.kind === 5 ? set.iron : d.kind === 6 ? set.crown : set.twin[d.kind]).draw();
    const o = foeOrigin(h);
    const size = boss ? 0.3 : d.kind === 2 ? 0.27 : d.kind === 3 ? 0.31 : 0.29;
    for (const s of [-1, 1]) {
      put(mat4.mul(M, onFace(s * size * 1.08, -0.02, 0.05, s * 0.44, size * 1.06, size * 0.92 * (1 - 0.55 * d.squeeze), 0.09, o)), PART.glare, { uEye: [d.open, d.squeeze, d.fear, s], uGaze: [clamp(d.gaze[0], -1, 1), 0, 0], uMain: theme.foe.body2, uLight: SIDE_COLORS.foeEye });
      eye.draw();
    }
    if (!boss) {
      put(mat4.mul(M, trs(0, h * 0.93, -0.3, 0.13, 0.3, 0.13, aim([0, 1, -0.3]))), PART.water, { uMain: el.main, uLight: el.light });
      gem.draw();
    }
    if (d.kind === 5) {
      put(M, PART.solid, { uRough: 0.36 });
      plates.draw();
      put(M, PART.post, { uMain: [0.05, 0.048, 0.06], uLight: [1.5, 0.5, 0.1], uHeat: 0.6, uRough: 0.42, uGlow: d.grip * 3 });
      claw.draw();
    }
    if (d.kind === 6) {
      const k = 1.2 + 0.04 * Math.sin(d.t * 2.2);
      const g = clamp(d.glow);
      put(mat4.mul(M, trs(0, 0.4 + 0.03 * Math.sin(d.t * 1.7), 0, k, 1, k, mat4.axisAngle([0, 1, 0], d.t * 0.5))), PART.friend, { uRim: [0.5 + 0.9 * g, 0.06 + 0.06 * g, 0.24 + 0.18 * g], uGlow: d.glow });
      orbit.draw();
    }
  }

  return {
    program,
    /** Draw every posed disc. `mirror` renders the planar reflection copy. */
    draw(list, common, theme, mirror = false) {
      program.use().set({ ...common, uMirror: mirror ? -1 : 1, uClip: mirror ? 1 : 0, uTheme: theme.index });
      gl.vertexAttrib4f(3, 1, 1, 1, 0);
      for (const d of list) {
        if (mirror && d.y < -0.02) continue;
        const s = d.r;
        const tilt = d.tilt ? mat4.axisAngle([d.tiltX, 0, d.tiltZ], d.tilt) : I;
        const M = mat4.mul(mat4.translate(d.x, d.y, d.z), mat4.mul(tilt, mat4.scale(s * d.wide, s * d.tall, s * d.wide)));
        program.set({ uSeed: d.seed });
        if (d.foe) drawFoe(d, M, theme);
        else drawFriend(d, M);
      }
    },
    /** Bumper post in the theme's own material. Call right after draw(), which leaves this program bound. */
    post(m, model, { body, metal, rough, ring }, glow = 0) {
      put(model, PART.post, { uMain: body, uLight: ring, uHeat: metal, uRough: rough, uGlow: glow, uFlash: 0 });
      m.draw();
    },
  };
}
