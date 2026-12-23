/**
 * themes.js — three swappable worlds. A theme owns the board material, backdrop, light rig, ambient particles, the
 * enemy body finish and the enemy's twin MARK. It may never touch the constant part of the enemy grammar:
 * saw-notched silhouette + crimson rim + fierce slanted eyes (see discs.js).
 *
 * GLSL hooks: surf() is baked once into textures; dress() lights the board top; flank() the columns; back the backdrop.
 */

const POINTS = `
vec3 pool(vec3 P,vec3 alb,vec3 N,vec3 V,float rough,float spec){ vec3 c=vec3(0.);
  for(int i=0;i<6;i++){ vec3 lc=uLightCol[i]; if(max(lc.r,max(lc.g,lc.b))<.002) continue; vec3 L=uLightPos[i].xyz-P; float d2=dot(L,L),att=1./(1.+d2*uLightPos[i].w); L/=sqrt(max(d2,1e-5)); c+=lc*att*(alb*sat(dot(N,L)*.75+.25)+min(ggx(N,V,L,rough+.22),1.6)*spec); }
  return c; }
`;

const WOOD = `
vec3 walnut(vec2 p,out float g){
  float warp=fbm(vec2(p.x*1.7,p.y*.42)+3.),r=p.x*7.5+warp*5.2,f=abs(fract(r)-.5)*2.; float fine=fbm(vec2(p.x*82.,p.y*2.6)),pore=smoothstep(.60,.82,vnoise(vec2(p.x*190.,p.y*7.)));
  g=f*.52+fine*.58; vec3 c=mix(vec3(.075,.030,.012),vec3(.33,.150,.058),smoothstep(.10,1.,g)); c=mix(c,vec3(.42,.215,.090),smoothstep(.62,.9,fbm(vec2(p.x*3.1,p.y*.7)+9.))*.40); return c*(1.-.36*pore); }
`;

export const THEMES = {
  obsidian: {
    id: 'obsidian',
    index: 0,
    name: 'Obsidian Spikes',
    mark: 'wedge',
    relief: 0.4,
    mirror: 1,
    post: { glow: 0.2, threshold: 0.7, exposure: 1.06, vignette: 0.34, contrast: 0.34 },
    light: {
      key: [-0.5, 0.74, 0.45], keyCol: [1.6, 1.6, 1.72], sky: [0.24, 0.31, 0.5], ground: [0.08, 0.065, 0.13],
      rim: [0.72, 0.36, -0.6], rimCol: [0.62, 0.52, 1.35], fog: [0.0065, 0.008, 0.019, 0.96], fogY: [-0.35, -2.4],
    },
    telegraph: { casing: [0.004, 0.004, 0.012], home: [0.1, 0.85, 1.0], glow: 1 },
    bumper: { body: [0.2, 0.21, 0.27], metal: 0.85, rough: 0.24, ring: [0.75, 0.6, 1.3] },
    foe: { body: [0.03, 0.026, 0.045], body2: [0.075, 0.05, 0.13], rough: 0.17, metal: 0, mark: [0.05, 0.035, 0.09], tip: [1.5, 0.34, 0.5] },
    ambient: { kind: 'ember', count: 46 },
    css: { ink: '#eef2ff', soft: '#a9b3d6', panel: 'rgba(13,16,31,.72)', line: 'rgba(150,170,235,.22)', accent: '#57e0f2', foe: '#ff3d62' },
    surf: `
void surf(vec2 p,out vec3 alb,out float rough,out float h,out float mask){
  vec3 t=tiles(p); h=.5;
  vec4 f=voronoi(p*1.75+4.2); h+=dot((vec2(f.w,hash21(vec2(f.w,7.)))-.5)*.10,-f.xy/1.75); vec4 f2=voronoi(p*5.3+1.7); h+=dot((vec2(f2.w,hash21(vec2(f2.w,3.)))-.5)*.05,-f2.xy/5.3);
  for(int i=0;i<4;i++){ float fi=float(i); vec2 q=p-vec2(cos(fi*2.1+.6),sin(fi*2.1+.6))*(.62+.3*hash21(vec2(fi,3.))); float l=length(q); h+=sin(l*46.)*exp(-l*4.2)*.00085; }
  float swirl=fbm(p*3.1+fbm(p*2.3)*1.7); alb=mix(vec3(.0125,.0145,.0260),vec3(.0290,.0340,.0580),smoothstep(.25,.8,swirl)*.75+f.w*.25)*(.80+.34*t.z); rough=.17+.05*t.z; mask=0.;
  float vein=smoothstep(.016,.0,abs(fbm(p*2.6+11.)-.5)); alb=mix(alb,vec3(.075,.060,.120),vein*.35);
  float ln=smoothstep(.0044,.0022,t.x),st=smoothstep(.0215,.0185,t.y);
  alb=mix(alb,vec3(.105,.125,.18),st*.8); alb=mix(alb,vec3(.24,.28,.36),ln*.62); h-=.0014*ln; rough=mix(rough,.42,max(ln,st)); mask=max(ln*.36,st*.16); }`,
    dress: `${POINTS}
const vec3 ICE_A=vec3(.020,.105,.190),ICE_B=vec3(.42,.72,.88);
void dress(vec2 p,Top t,vec3 V,float ed,float band,float sh,float ao,float ice,float px,out vec3 c,out float refl){
  vec3 N=t.N; float fr=.045+.955*pw(1.-sat(dot(N,V)),5.);
  vec3 alb=mix(t.alb,t.alb*vec3(1.65,.70,.66)+vec3(.0085,.0014,.0008),band*(1.-ice));
  c=alb*(uKeyCol*sat(dot(N,uKeyDir))*mix(.18,1.,sh)*1.05+hemi(N)*ao*.80);
  c+=envMap(reflect(-V,N),t.rough)*(fr*.21+.004)*mix(.30,1.,sh)*ao+uKeyCol*ggx(N,V,uKeyDir,t.rough+.12)*.020*sh;
  c+=pool(vW,alb*1.6+.010,N,V,t.rough+.10,.05)*ao;
  c+=mix(vec3(.16,.50,.78),vec3(.9,.42,.16),band)*t.mask*.105*mix(.5,1.,sh)*ao;
  c+=vec3(1.,.30,.06)*(1.-smoothstep(.0026,.0026+px*1.5,abs(ed-.125)))*.62;
  refl=(mix(.36,.20,band)+fr*.5)*(1.-t.mask*.5)+ice*.12; }`,
    flank: `
vec3 flank(vec3 P,vec3 N,vec3 V,vec4 T){ float n=fbm(vec2(P.x*7.+P.z*7.,P.y*13.)+T.z*9.); vec3 B=normalize(N+(vec3(n,vnoise(P.xy*37.),vnoise(P.zy*31.))-.5)*.28);
  vec3 c=surface(P,mix(vec3(.018,.020,.034),vec3(.045,.050,.078),n),0.,.26,B,V,mix(1.,.45,T.x),1.,.2);
  float vein=smoothstep(.10,.0,abs(fbm(vec2(P.x*5.+P.z*5.,P.y*8.)+T.z*17.)-.5)); c+=vec3(1.1,.26,.05)*vein*smoothstep(.10,.85,T.x+.25*n)*(.55+.2*sin(uTime*1.3+T.z*30.)); return c; }`,
    back: `
out vec4 o; uniform vec2 uRes,uHorizon; uniform float uTime;
void main(){
  vec2 p=(gl_FragCoord.xy-.5*uRes)/uRes.y; float a=uTime*.05; vec2 lv=vec2(cos(a),sin(a))*.12; float r=length((p-uHorizon)*vec2(.72,1.));
  vec3 c=mix(vec3(.0085,.0120,.0290),vec3(.0022,.0024,.0070),smoothstep(.1,1.05,r));
  float m=fbm(p*2.1+lv+3.); m=mix(m,fbm(p*4.6-lv*1.7+m*1.6),.45); c+=vec3(.014,.038,.085)*pw(m,2.6)*3.2*smoothstep(1.3,.2,r); c+=vec3(.040,.013,.075)*pw(fbm(p*1.7-lv+11.),3.4)*2.8;
  float lava=smoothstep(.07,.0,abs(fbm(p*2.4+vec2(7.,2.)+lv*.4)-.5))*smoothstep(1.05,.25,r); c+=vec3(.42,.085,.014)*lava*(.10+.10*fbm(p*7.-lv*2.));
  float st=hash21(floor(gl_FragCoord.xy/2.)); c+=vec3(.5,.6,.9)*step(.9988,st)*.20*smoothstep(.3,.9,r); o=vec4(c,1.); }`,
  },

  walnut: {
    id: 'walnut',
    index: 1,
    name: 'Walnut Oni',
    mark: 'oni',
    relief: 0.55,
    mirror: 0.55,
    post: { glow: 0.16, threshold: 0.8, exposure: 1.04, vignette: 0.32, contrast: 0.3 },
    light: {
      key: [-0.52, 0.74, 0.42], keyCol: [1.78, 1.56, 1.26], sky: [0.36, 0.33, 0.33], ground: [0.17, 0.1, 0.06],
      rim: [0.7, 0.4, -0.58], rimCol: [1.05, 0.72, 0.42], fog: [0.02, 0.0105, 0.0062, 0.96], fogY: [-0.35, -2.3],
    },
    telegraph: { casing: [0.012, 0.005, 0.003], home: [0.95, 0.93, 0.8], glow: 0.35 },
    bumper: { body: [0.72, 0.44, 0.15], metal: 0.95, rough: 0.28, ring: [1.0, 0.86, 0.6] },
    foe: { body: [0.05, 0.012, 0.012], body2: [0.13, 0.024, 0.02], rough: 0.24, metal: 0, mark: [0.86, 0.7, 0.46], tip: [0.5, 0.03, 0.025] },
    ambient: { kind: 'petal', count: 26 },
    css: { ink: '#fff4e2', soft: '#d3b795', panel: 'rgba(34,18,10,.74)', line: 'rgba(240,196,140,.24)', accent: '#ffce73', foe: '#ff4a55' },
    surf: `${WOOD}
void surf(vec2 p,out vec3 alb,out float rough,out float h,out float mask){
  vec3 t=tiles(p); float g; alb=walnut(p.yx*vec2(1.,1.)+vec2(.0,0.)+floor(t.z*3.)*.9,g)*(.84+.30*t.z); rough=.34-.08*g; h=.5+.0010*g; mask=0.;
  float ln=smoothstep(.0050,.0030,t.x),gr=smoothstep(.0085,.0050,t.x); alb*=1.-.40*gr; alb=mix(alb,vec3(.016,.0075,.0042),ln*.92); h-=.0014*gr; rough=mix(rough,.20,ln);
  float st=smoothstep(.0165,.0145,t.y),sr=smoothstep(.0225,.0205,t.y); alb=mix(alb,vec3(.78,.50,.18),sr); mask=max(mask,sr*(1.-st)); alb=mix(alb,vec3(.018,.009,.006),st); }`,
    dress: `${POINTS}
const vec3 ICE_A=vec3(.055,.185,.250),ICE_B=vec3(.62,.80,.86);
void dress(vec2 p,Top t,vec3 V,float ed,float band,float sh,float ao,float ice,float px,out vec3 c,out float refl){
  vec3 N=t.N; vec3 alb=mix(t.alb,t.alb*vec3(.42,.34,.32),band*(1.-ice)); float fr=.04+.96*pw(1.-sat(V.y),5.);
  c=alb*(uKeyCol*sat(dot(N,uKeyDir))*mix(.20,1.,sh)*1.12+hemi(N)*ao*1.3);
  c+=(envMap(reflect(-V,normalize(mix(N,vec3(0.,1.,0.),.6))),.20)*fr*.55+uKeyCol*ggx(vec3(0.,1.,0.),V,uKeyDir,.34)*.012)*sh*ao;
  float sw=.5+.5*sin((p.x*1.1-p.y*.8)*2.3+.4),brass=max(t.mask,1.-smoothstep(.0042,.0042+px*1.5,abs(ed-.125))); c=mix(c,vec3(.80,.50,.18)*(uKeyCol*(.16+.42*sw*sw)+hemi(N))*mix(.4,1.,sh)*ao,brass*(1.-ice));
  c+=pool(vW,alb,N,V,t.rough,.08)*ao; c*=mix(.84,1.07,smoothstep(1.25,.2,length(p-vec2(-.15,-.1))));
  refl=.10+fr*.4+ice*.16; }`,
    flank: `${WOOD}
vec3 flank(vec3 P,vec3 N,vec3 V,vec4 T){ float g; vec3 alb=walnut(vec2(P.x*1.3+P.z*1.3+T.z*3.,P.y*2.+T.z),g)*mix(.95,.38,T.x); float ring=abs(fract(length(vec2(P.x+P.z,P.y*1.6)-T.z)*16.)-.5); alb*=.82+.3*ring;
  alb*=mix(.22,1.,smoothstep(-.002,-.016,P.y)); vec3 c=surface(P,alb,0.,.52,normalize(N+(vec3(g,vnoise(P.xy*40.),g)-.5)*.16),V,mix(1.,.4,T.x),1.,.15); return c; }`,
    back: `
out vec4 o; uniform vec2 uRes,uHorizon; uniform float uTime;
void main(){
  vec2 p=(gl_FragCoord.xy-.5*uRes)/uRes.y; float a=uTime*.12; vec2 lv=vec2(cos(a),sin(a))*.04; float r=length((p-uHorizon*.6)*vec2(.62,.92));
  vec3 c=mix(vec3(.085,.046,.026),vec3(.0120,.0078,.0072),smoothstep(.05,1.05,r)); float m=fbm(p*vec2(1.6,2.6)+lv+5.); m=mix(m,fbm(p*3.7-lv+m*1.4),.5); c+=vec3(.085,.044,.021)*pw(m,2.2)*smoothstep(1.3,.2,r)*1.7;
  for(int i=0;i<11;i++){ float fi=float(i); vec2 q=vec2(hash21(vec2(fi,1.))*2.6-1.3,hash21(vec2(fi,2.))*1.1-.5); q.x+=sign(q.x)*.42; float R=.035+.06*hash21(vec2(fi,3.)),d=length(p-q-lv*(.3+hash21(vec2(fi,4.))*.6)); float disc=smoothstep(R,R*.86,d)*(.55+.45*smoothstep(R*.4,R,d)); c+=mix(vec3(.40,.17,.050),vec3(.42,.05,.030),step(.7,hash21(vec2(fi,6.))))*disc*(.12+.12*hash21(vec2(fi,5.)))*(.85+.15*sin(a*4.+fi)); }
  o=vec4(c,1.); }`,
  },

  frost: {
    id: 'frost',
    index: 2,
    name: 'Frost Shards',
    mark: 'ice',
    relief: 0.45,
    mirror: 0.8,
    post: { glow: 0.13, threshold: 0.88, exposure: 0.98, vignette: 0.26, contrast: 0.3 },
    light: {
      key: [-0.5, 0.76, 0.42], keyCol: [1.5, 1.52, 1.56], sky: [0.4, 0.52, 0.68], ground: [0.13, 0.19, 0.3],
      rim: [0.72, 0.38, -0.58], rimCol: [0.5, 0.95, 1.15], fog: [0.055, 0.12, 0.19, 0.96], fogY: [-0.3, -2.0],
    },
    telegraph: { casing: [0.004, 0.018, 0.04], home: [0.003, 0.045, 0.16], glow: 0.25 },
    bumper: { body: [0.03, 0.055, 0.11], metal: 0.35, rough: 0.24, ring: [0.95, 1.1, 1.2] },
    foe: { body: [0.012, 0.024, 0.055], body2: [0.03, 0.065, 0.13], rough: 0.3, metal: 0, mark: [0.55, 0.85, 1.0], tip: [0.95, 1.1, 1.2] },
    ambient: { kind: 'snow', count: 70 },
    css: { ink: '#f3fbff', soft: '#bcd8ea', panel: 'rgba(10,34,54,.70)', line: 'rgba(190,232,255,.28)', accent: '#7fe9ff', foe: '#ff3b5c' },
    surf: `
void surf(vec2 p,out vec3 alb,out float rough,out float h,out float mask){
  vec3 t=tiles(p); float d=fbm(p*2.2+fbm(p*1.7+4.)*1.6),n=fbm(p*9.); alb=mix(vec3(.055,.190,.320),vec3(.200,.420,.560),smoothstep(.25,.80,d)*.8+.2*n)*(.90+.18*t.z); h=.5+.0012*n; rough=.16+.22*smoothstep(.35,.8,d); mask=0.;
  vec4 c=voronoi(p*3.4+1.9+vec2(vnoise(p*5.),vnoise(p*5.+7.))*.6); float cr=smoothstep(.019,.0,c.z)*smoothstep(.35,.75,vnoise(p*2.7+3.)); vec4 c2=voronoi(p*8.3+2.); float cr2=smoothstep(.030,.0,c2.z)*smoothstep(.55,.85,vnoise(p*3.9)); alb=mix(alb,vec3(.80,.92,.97),max(cr*.55,cr2*.35)); h-=.0010*cr;
  for(int i=0;i<3;i++){ float s=60.+40.*float(i); vec2 g=floor(p*s*.3); float b=hash21(g+float(i)*7.),rr=length(fract(p*s*.3)-.5); alb+=vec3(.16,.18,.18)*step(.93,b)*smoothstep(.30,.10,rr)*.7; }
  float ln=smoothstep(.0050,.0026,t.x),st=smoothstep(.0195,.0165,t.y); alb=mix(alb,vec3(.88,.96,1.),max(ln*.70,st)); h-=.0014*ln; rough=mix(rough,.5,max(ln,st)); mask=max(ln*.3,st*.5); }`,
    dress: `${POINTS}
const vec3 ICE_A=vec3(.360,.640,.780),ICE_B=vec3(.95,1.,1.);
void dress(vec2 p,Top t,vec3 V,float ed,float band,float sh,float ao,float ice,float px,out vec3 c,out float refl){
  vec3 N=t.N; float fr=.04+.96*pw(1.-sat(dot(N,V)),5.); vec3 snow=vec3(.66,.76,.84)*(.88+.2*vnoise(p*70.)); vec3 alb=mix(t.alb,mix(t.alb*.75,snow,.62),band*(1.-ice));
  c=alb*(uKeyCol*sat(dot(N,uKeyDir))*mix(vec3(.24,.32,.44),vec3(1.),sh)*.62+hemi(N)*ao*.72);
  c+=vec3(.010,.060,.100)*(1.-band)*(.6+.8*t.h-.4)*ao; c+=envMap(reflect(-V,N),t.rough)*(fr*.30+.010)*mix(.35,1.,sh)*ao*(1.-band*.7)+uKeyCol*ggx(N,V,uKeyDir,t.rough+.10)*.022*sh;
  c+=pool(vW,alb,N,V,t.rough,.05)*ao; c+=vec3(1.,.34,.05)*(1.-smoothstep(.0030,.0030+px*1.5,abs(ed-.125)))*.55;
  refl=(.17+fr*.5)*(1.-band*.75)+ice*.20; }`,
    flank: `
vec3 flank(vec3 P,vec3 N,vec3 V,vec4 T){ float n=fbm(vec2(P.x*6.+P.z*6.,P.y*3.)+T.z*9.),s=vnoise(vec2((P.x+P.z)*52.+T.z*50.,P.y*5.)); vec3 alb=mix(vec3(.42,.64,.76),vec3(.055,.190,.330),smoothstep(-.02,.75,T.x+.35*n-.1)); alb=mix(alb,vec3(.80,.90,.95),smoothstep(.62,.9,s)*.45*(1.-T.x));
  vec3 c=surface(P,alb,0.,.20,normalize(N+(vec3(n,s,vnoise(P.zy*30.))-.5)*.22),V,1.,1.,.45)*.86; float rim=pw(1.-sat(dot(N,V)),2.); c+=vec3(.06,.30,.42)*(rim*.6+.25*(1.-T.x)); c+=vec3(.70,.80,.86)*smoothstep(-.035,-.004,P.y)*.35; return c; }`,
    back: `
out vec4 o; uniform vec2 uRes,uHorizon; uniform float uTime;
void main(){
  vec2 p=(gl_FragCoord.xy-.5*uRes)/uRes.y; float a=uTime*.05; vec2 lv=vec2(a*.35,sin(a)*.1); float r=length((p-uHorizon)*vec2(.66,1.));
  vec3 c=mix(vec3(.105,.215,.310),vec3(.022,.058,.105),smoothstep(.05,1.05,r)); float m=fbm(p*1.9+lv+3.); m=mix(m,fbm(p*3.9+lv*1.8+m*1.5),.5); c=mix(c,vec3(.300,.460,.570),pw(sat(m*1.25),2.6)*smoothstep(1.35,.25,r)*.75);
  float au=fbm(vec2(p.x*1.5+lv.x*2.,p.y*.35+9.)); float band=smoothstep(.12,.0,abs(p.y-.34-.22*(au-.5)))*smoothstep(.35,.75,fbm(vec2(p.x*3.+lv.x*3.,2.))); c+=vec3(.020,.230,.200)*band*.7+vec3(.09,.03,.20)*smoothstep(.16,.0,abs(p.y-.45-.2*(au-.5)))*.5;
  o=vec4(c,1.); }`,
  },
};

export const THEME_IDS = Object.keys(THEMES);

/** Constant across every theme: this is what makes an enemy an enemy. */
export const SIDE_COLORS = {
  player: [0.06, 0.92, 0.98],
  foe: [1.35, 0.035, 0.11],
  foeEye: [1.7, 0.42, 0.1],
  aim: [1.25, 0.98, 0.5],
  rebound: [1.35, 0.3, 0.34],
};
