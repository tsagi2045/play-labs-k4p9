/**
 * shaders.js — shared GLSL ES 3.00 chunks and the theme-independent programs (board, ground telegraphs, sprites).
 *
 * Safety: raw pow() only inside pw() (base clamped to >= 0); smoothstep is replaced by a version that is defined for
 * any edge order. Portable as Godot `.gdshaderinc` files.
 */

export const MAX_LIGHTS = 6;
export const MAX_RINGS = 14;

export const GLSL_COMMON = `
#define PI 3.14159265
#define TAU 6.28318531
#define sat(x) clamp(x,0.,1.)
float sq(float x){ return x*x; }
float pw(float x,float e){ return pow(max(x,0.),e); }
vec3 ldrFit(vec3 c){ c=max(c,0.); float m=max(c.r,max(c.g,c.b)); if(m<=.72) return c; float k=.72+.28*(1.-exp(-(m-.72)/.72)); return c*(k/m); }
float ramp(float a,float b,float x){ float t=clamp((x-a)/(b-a),0.,1.); return t*t*(3.-2.*t); }
#define smoothstep ramp
float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 hash22(vec2 p){ float n=hash21(p); return vec2(n,hash21(p+n*17.7+3.1)); }
float hash31(vec3 p){ p=fract(p*vec3(.1031,.1130,.0973)+.13); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=.5; } return s; }
float vnoise3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 e=vec2(0.,1.);
  return mix(mix(mix(hash31(i),hash31(i+e.yxx),f.x),mix(hash31(i+e.xyx),hash31(i+e.yyx),f.x),f.y),mix(mix(hash31(i+e.xxy),hash31(i+e.yxy),f.x),mix(hash31(i+e.xyy),hash31(i+e.yyy),f.x),f.y),f.z); }
/* xy = vector to nearest cell, z = border distance, w = cell id */
vec4 voronoi(vec2 x){ vec2 n=floor(x),f=fract(x),mg=vec2(0.),mr=vec2(0.); float md=8.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 r=g+hash22(n+g)-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mg=g; } }
  float b=8.; for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ vec2 g=mg+vec2(i,j); vec2 r=g+hash22(n+g)-f; if(dot(mr-r,mr-r)>1e-5) b=min(b,dot(.5*(mr+r),normalize(r-mr))); }
  return vec4(mr,b,hash21(n+mg)); }
mat2 rot2(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
float sdSegment(vec2 p,vec2 a,vec2 b){ vec2 pa=p-a,ba=b-a; return length(pa-ba*sat(dot(pa,ba)/max(dot(ba,ba),1e-6))); }
float sdArrow(vec2 p,vec2 o,vec2 d,float l,float w){ vec2 q=p-o; q=vec2(dot(q,d),abs(dot(q,vec2(-d.y,d.x)))); float h=w*1.35,b=l-h;
  float shaft=max(max(-q.x,q.x-b-.004),q.y-w*mix(.20,.40,sat(q.x/b))); float head=max(b-q.x,dot(q-vec2(l,0.),normalize(vec2(w,h)))); return min(shaft,head); }
/* cool -> amber -> incandescent: pull strength is colour and tension, never a number or a distance */
vec3 heatRamp(float k){ vec3 c=mix(vec3(.10,.55,1.),vec3(1.,.46,.06),smoothstep(.10,.55,k)); return mix(c,vec3(1.,.20,.05),smoothstep(.62,1.,k)); }

/* --- the arena, exactly as the physics sees it ------------------------------------------------- */
uniform float uRound,uHalf,uPit;
float edgeD(vec2 p){ vec2 a=abs(p); float d=uRound>.5?uHalf-length(p):uHalf-max(a.x,a.y);
  if(uPit>0.&&uPit<uHalf){ vec2 q=vec2(uPit)-a; d=min(d,(q.x>0.&&q.y>0.)?length(q):max(q.x,q.y)); } return d; }
/* x = distance to the nearest tile seam, y = star-point distance, z = tile id */
vec3 tiles(vec2 p){
  if(uRound>.5){ float r=length(p),k=clamp(floor((1.-r)*8.),0.,7.); float n[8]=float[8](48.,42.,36.,30.,24.,18.,12.,1.); float c=n[int(k)],a=atan(p.y,p.x)/TAU*c-(mod(k,2.)*.5);
    float d=abs(fract(r*8.+.5)-.5)/8.; if(c>1.5) d=min(d,abs(fract(a+.5)-.5)/c*TAU*r); if(r<.01) d=.05;
    float s=9.; for(int i=0;i<8;i++){ float t=float(i)/8.*TAU; s=min(s,length(p-.5*vec2(cos(t),sin(t)))); } return vec3(d,min(s,r),hash21(vec2(floor(a),k))); }
  vec2 g=p*8.,f=abs(fract(g+.5)-.5)/8.,s=abs(p); float st=min(min(length(p),length(s-.5)),min(length(vec2(s.x-.5,p.y)),length(vec2(p.x,s.y-.5))));
  return vec3(min(f.x,f.y),st,hash21(floor(g)+vec2(3.7,9.1))); }
`;

/** Light rig + physically flavoured shading shared by board, props and discs. */
export const GLSL_LIGHT = `
uniform vec3 uCam,uKeyDir,uKeyCol,uSky,uGnd,uRimDir,uRimCol;
uniform vec4 uFog,uFogY;
uniform vec4 uLightPos[${MAX_LIGHTS}]; /* xyz + falloff */
uniform vec3 uLightCol[${MAX_LIGHTS}];
/* Procedural studio: sky gradient, square softbox at the key, thin kicker at the rim. */
vec3 envMap(vec3 d,float rough){
  vec3 c=mix(uGnd,uSky,smoothstep(-.55,.75,d.y)); float s=.03+rough*.30;
  vec3 kx=normalize(cross(uKeyDir,vec3(0.,1.,0.))),ky=cross(kx,uKeyDir); float f=dot(d,uKeyDir); vec2 q=vec2(dot(d,kx),dot(d,ky))/max(f,.05);
  float box=smoothstep(.40+s*2.,.40-s,max(abs(q.x),abs(q.y)*1.25))*step(0.,f); float bars=mix(1.,smoothstep(.0,.05+s,abs(q.x))*smoothstep(.0,.05+s,abs(q.y+.05)),sat(1.-rough*4.));
  c+=uKeyCol*box*bars*mix(1.7,.5,sat(rough*2.));
  c+=uRimCol*1.3*smoothstep(.90-s,.96+s*.12,dot(d,uRimDir));
  float b=(d.y-.12)*4.5; c+=uSky*.7*exp(-b*b);
  return c; }
float ggx(vec3 N,vec3 V,vec3 L,float a){ vec3 H=normalize(V+L); float n=sat(dot(N,H)),a2=a*a*a*a,d=n*n*(a2-1.)+1.; return min(a2/(PI*d*d)*.25,9.); }
vec3 abyss(vec3 c,float y){ return mix(c,uFog.rgb,smoothstep(uFogY.x,uFogY.y,y)*uFog.a); }
vec3 hemi(vec3 N){ return mix(uGnd,uSky,N.y*.5+.5); }
vec3 surface(vec3 P,vec3 alb,float metal,float rough,vec3 N,vec3 V,float ao,float sh,float wrap){
  float nl=dot(N,uKeyDir),NV=sat(dot(N,V)); float dif=sat((nl+wrap)/(1.+wrap)); vec3 F0=mix(vec3(.045),alb,metal),F=F0+(max(vec3(1.-rough),F0)-F0)*pw(1.-NV,5.);
  vec3 body=alb*(1.-metal); vec3 c=body*(uKeyCol*dif*sh+hemi(N)*ao*1.35);
  c+=F*(envMap(reflect(-V,N),rough)*ao*mix(.35,1.,sh)+uKeyCol*ggx(N,V,uKeyDir,rough+.06)*sh*.9);
  c+=uRimCol*(body+F0*.6)*pw(1.-NV,2.6)*(.35+.65*sat(dot(N,uRimDir)+.35))*ao*1.5;
  for(int i=0;i<${MAX_LIGHTS};i++){ vec3 lc=uLightCol[i]; if(max(lc.r,max(lc.g,lc.b))<.002) continue; vec3 L=uLightPos[i].xyz-P; float d2=dot(L,L),att=1./(1.+d2*uLightPos[i].w); L/=sqrt(max(d2,1e-5));
    c+=lc*att*(body*sat(dot(N,L)*.7+.3)+F0*min(ggx(N,V,L,rough+.16),2.)*.5)*ao; }
  return c; }
`;

/** What the ground must know about the pieces standing on it. */
const GLSL_PIECES = `
uniform int uDiscN;
uniform vec4 uDiscs[16];  /* x, z, radius, lift */
uniform vec4 uDiscK[16];  /* presence, body height, side (0 player, 1 foe), glow */
uniform vec4 uPosts[4];   /* x, z, radius, presence */
uniform vec4 uIce[3];     /* x, z, radius, on */
uniform vec3 uTeamA,uTeamB;
/* Soft shadow thrown along the key light: a capsule between each foot and its projected top. */
float castShadow(vec2 p,float soft){ vec2 dir=-uKeyDir.xz/uKeyDir.y; float s=1.;
  for(int i=0;i<uDiscN;i++){ vec4 d=uDiscs[i],k=uDiscK[i]; if(k.x<=0.) continue; vec2 a=d.xy+dir*max(d.w,0.),b=a+dir*k.y*.85; if(length(p-a)>d.z*3.2+k.y) continue; float h=length(p-a)*.5,q=sdSegment(p,a,b)-d.z*.90; s*=1.-k.x*(1.-smoothstep(-soft*.6,soft*(.6+h*3.),q)); }
  for(int i=0;i<4;i++){ vec4 d=uPosts[i]; if(d.w<=0.) continue; vec2 b=d.xy+dir*.10; float q=sdSegment(p,d.xy,b)-d.z*.9; s*=1.-d.w*(1.-smoothstep(-soft*.5,soft*1.2,q)); }
  return s; }
float footAO(vec2 p,float reach){ float s=1.;
  for(int i=0;i<uDiscN;i++){ vec4 d=uDiscs[i]; float w=uDiscK[i].x*(1.-sat(d.w*14.)); if(w<=0.) continue; float q=max(length(p-d.xy)-d.z*.86,0.)/reach; if(q>3.) continue; s*=1.-w*.80*exp(-q*q*2.4-q*1.1); }
  for(int i=0;i<4;i++){ vec4 d=uPosts[i]; if(d.w<=0.) continue; float q=max(length(p-d.xy)-d.z*.95,0.)/reach; s*=1.-d.w*.7*exp(-q*q*2.6-q*1.2); }
  return s; }
/* Rim light spilling on the board: side identity even in the corner of the eye. */
vec3 spill(vec2 p){ vec3 c=vec3(0.);
  for(int i=0;i<uDiscN;i++){ vec4 d=uDiscs[i],k=uDiscK[i]; if(k.x<=0.) continue; float q=max(length(p-d.xy)-d.z*1.0,0.)/(d.z*.55); if(q>4.) continue; c+=mix(uTeamA,uTeamB,k.z)*k.x*(.26+1.15*k.w)*exp(-q*q*.9-q*.9); }
  return c; }
`;

export const VS_FULL = 'layout(location=0) in vec3 aPos; void main(){ gl_Position=vec4(aPos.xy,0.,1.); }';

/** Board columns: each ring can loosen (sudden-death telegraph) and fall tile by tile. */
export const VS_BOARD = `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNormal; layout(location=2) in vec3 aLocal; layout(location=3) in vec4 aColor;
uniform mat4 uVP; uniform float uLoose,uFall,uTime,uRumble;
out vec3 vW,vN; out vec2 vP; out vec4 vT; /* root, ring, random, fallen */
mat3 turn(vec3 k,float a){ float c=cos(a),s=sin(a),t=1.-c; return mat3(c+k.x*k.x*t,k.y*k.x*t+k.z*s,k.z*k.x*t-k.y*s,k.x*k.y*t-k.z*s,c+k.y*k.y*t,k.z*k.y*t+k.x*s,k.x*k.z*t+k.y*s,k.y*k.z*t-k.x*s,c+k.z*k.z*t); }
void main(){
  float r=aLocal.z,r2=aColor.z; vec3 c=vec3(aLocal.x,-.09,aLocal.y); float t=max(0.,uFall-r*.42-r2*.10);
  vec3 ax=normalize(vec3(cos(r*43.),.3*(r2-.5),sin(r*43.))); float s=r2>.5?1.:-1.;
  float a=s*uLoose*(.018+.040*r)+uRumble*.018*sin(uTime*52.+r*71.)+s*t*(1.1+2.4*r2);
  mat3 m=turn(ax,a); vec3 w=c+m*(aPos-c); w.y-=uLoose*.010*r2+4.2*t*t; w.xz+=normalize(c.xz+vec2(1e-4))*t*.30;
  vW=w; vN=m*aNormal; vP=aPos.xz; vT=vec4(aColor.x,aColor.y,r,t); gl_Position=uVP*vec4(w,1.); }`;

/** `chunk` is the theme's dress(); reads the baked surface and adds everything that moves. */
export const boardTop = (chunk) => `${GLSL_COMMON}${GLSL_LIGHT}${GLSL_PIECES}
in vec3 vW,vN; in vec2 vP; in vec4 vT; out vec4 o;
uniform sampler2D uAlb,uNrm; uniform float uRelief,uTime,uLoose,uMirrorK,uDanger;
struct Top{ vec3 alb; float rough; vec3 N; float mask; float h; };
Top readTop(vec2 p){ vec2 uv=p*.5+.5; vec4 a=texture(uAlb,uv),n=texture(uNrm,uv); Top t; t.alb=a.rgb*a.rgb; t.rough=a.a; vec2 g=(n.xy*2.-1.)*uRelief; t.N=normalize(vec3(-g.x,1.,-g.y)); t.mask=n.z; t.h=n.w; return t; }
/* x = distance to the nearest fissure, y = shard shade */
vec2 fissures(vec2 p){ vec2 w=p+.020*vec2(vnoise(p*23.),vnoise(p*23.+9.)); vec4 a=voronoi(w*11.+3.7),b=voronoi(w*27.+8.1); return vec2(min(a.z/11.,b.z/27.+.004+.010*step(.45,a.w)),a.w); }
${chunk}
void main(){
  vec2 p=vP; vec3 V=normalize(uCam-vW); Top t=readTop(p); float ed=edgeD(p); float px=max(fwidth(p.x),fwidth(p.y));
  float standing=1.-sat(vT.w*8.); float band=(1.-smoothstep(.125-px,.125+px,ed))*standing;
  float ice=0.; for(int i=0;i<3;i++) if(uIce[i].w>0.) ice=max(ice,uIce[i].w*(1.-smoothstep(-px,px,length(p-uIce[i].xy)-uIce[i].z)));
  if(ice>0.){ vec4 c1=voronoi(p*9.+vec2(vnoise(p*7.),vnoise(p*7.+4.))*.9); float fr=smoothstep(.030,.0,c1.z)*.42*smoothstep(.2,.7,vnoise(p*5.+2.))+fbm(p*9.)*.34; float rimI=0.; for(int i=0;i<3;i++) if(uIce[i].w>0.) rimI=max(rimI,1.-smoothstep(.004,.004+px*1.5,abs(length(p-uIce[i].xy)-uIce[i].z+.006)));
    vec3 frost=mix(ICE_A,ICE_B,sat(fr+rimI)); t.alb=mix(t.alb,frost,ice*.80); t.rough=mix(t.rough,.07,ice); t.N=normalize(mix(t.N,vec3(0.,1.,0.)+.05*vec3(vnoise(p*30.)-.5,0.,vnoise(p*30.+5.)-.5),ice)); t.mask=mix(t.mask,rimI*1.3+fr*.35,ice); }
  float sh=mix(1.,castShadow(p,.020),standing),ao=mix(1.,footAO(p,.050),standing);
  vec3 c; float refl; dress(p,t,V,ed,band,sh,ao,ice,px,c,refl);
  c+=spill(p)*t.alb*standing*3.2+spill(p)*.035*standing;
  if(uLoose>0.){ vec2 k=fissures(p); float grow=mix(.55,1.,uLoose),w=.0010+.0030*uLoose*vnoise(p*9.+2.); float ck=(1.-smoothstep(w,w+px*1.4,k.x))*step(vnoise(p*6.5+1.3),grow+.12);
    float beat=.72+.28*sin(uTime*(uLoose>.8?9.:4.5)); c*=1.-.50*uLoose*k.y; c=mix(c,vec3(.012,.004,.002),ck*.85*(1.-.5*beat*uLoose)); c+=(vec3(1.25,.50,.10)*ck*.95+vec3(1.,.24,.03)*exp(-k.x*90.)*.20)*uLoose*beat; refl*=1.-.6*uLoose; }
  float lip=1.-smoothstep(.0035,.0035+px*1.5,abs(ed-.007)); c+=vec3(1.,.38,.10)*lip*standing*(.10+.55*uDanger);
  c=mix(c,abyss(c,vW.y),1.-standing);
  o=vec4(ldrFit(c),1.-sat(refl*uMirrorK*standing)); }`;

export const boardSide = (chunk) => `${GLSL_COMMON}${GLSL_LIGHT}
in vec3 vW,vN; in vec2 vP; in vec4 vT; out vec4 o; uniform float uTime,uLoose;
${chunk}
void main(){ vec3 N=normalize(vN),V=normalize(uCam-vW); if(dot(N,V)<0.) N=-N; vec3 c=flank(vW,N,V,vT);
  if(uLoose>0.){ float g=voronoi(vec2(vP.x*9.+vP.y*9.,vW.y*13.)+vT.z*7.).z; c+=vec3(1.2,.42,.08)*smoothstep(.05,.0,g)*uLoose*.5; }
  o=vec4(ldrFit(abyss(c,vW.y)),1.); }`;

/** Ground telegraphs on a plane just above the board: home zone, hint ring, pulses, waves, the two short aim arrows. */
export const VS_FIELD = 'layout(location=0) in vec3 aPos; uniform mat4 uVP; out vec2 vP; void main(){ vP=aPos.xz*1.02; gl_Position=uVP*vec4(vP.x,.0035,vP.y,1.); }';
export const FS_FIELD = `${GLSL_COMMON}
in vec2 vP; out vec4 o; uniform float uTime,uGlowK;
uniform vec4 uRing[${MAX_RINGS}];  /* x, z, radius, half width */
uniform vec4 uRingC[${MAX_RINGS}]; /* rgb, alpha */
uniform vec4 uRingS[${MAX_RINGS}]; /* dash count (0 = solid), spin, inner fill, glow */
uniform vec4 uStub,uStubL,uReb,uRebL; /* origin + dir | length, half width, alpha, - */
uniform vec4 uHome,uHomeK;            /* x half, top, bottom, round limit | alpha, warn, -, - */
uniform vec3 uCase,uAimC,uHitC,uHomeC; uniform vec4 uSpot; /* placement ghost: x, z, r, state (0 off, 1 ok, 2 blocked) */
uniform vec4 uReach;                  /* x, z, longest possible slide of this disc (never this shot's pull), alpha */
vec4 A=vec4(0.); float PX;
float ln(float d,float w){ return 1.-smoothstep(w-PX,w+PX,abs(d)); }
float fill(float d){ return 1.-smoothstep(-PX,PX,d); }
void ov(vec3 c,float a){ a=sat(a); A.rgb=A.rgb*(1.-a)+c*a; A.a=A.a*(1.-a)+a; }
void lit(vec3 c){ A.rgb+=c*uGlowK; }
void main(){
  vec2 p=vP; PX=clamp(max(length(dFdx(p)),length(dFdy(p))),1e-4,.05); float ed=edgeD(p),on=smoothstep(-PX,PX,ed);
  if(uHomeK.x>0.){ vec2 c=vec2(0.,(uHome.y+uHome.z)*.5),h=vec2(uHome.x,(uHome.z-uHome.y)*.5); vec2 q=abs(p-c)-h+.05; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.05; if(uRound>.5) d=max(d,length(p)-uHome.w);
    float dash=smoothstep(.30,.36,abs(fract((p.x+p.y)*11.)-.5)*2.); ov(uHomeC,fill(d)*(.075+.045*smoothstep(uHome.z,uHome.y,p.y))*uHomeK.x*on); ov(uHomeC,ln(d,.0034)*(.35+.55*dash)*uHomeK.x*on);
    float hatch=smoothstep(.75,.80,abs(fract((p.x-p.y)*14.)-.5)*2.); ov(uHomeC,fill(d)*hatch*.05*uHomeK.x*on); }
  if(uSpot.w>0.){ float d=length(p-uSpot.xy)-uSpot.z; vec3 c=uSpot.w<1.5?uHomeC:vec3(1.,.12,.10); ov(c,fill(d)*.30); ov(c,ln(d+.004,.0045)); }
  for(int i=0;i<${MAX_RINGS};i++){ vec4 r=uRing[i],c=uRingC[i],s=uRingS[i]; if(c.a<=.002) continue; vec2 q=p-r.xy; float l=length(q),d=l-r.z; float k=1.;
    if(s.x>0.) k=smoothstep(-.12,.12,cos(atan(q.y,q.x)*s.x+s.y)+.25);
    ov(c.rgb,ln(d,r.w)*c.a*k*on); if(s.z>0.) ov(c.rgb,fill(d)*s.z*c.a*smoothstep(r.z*.35,r.z,l)*on); if(s.w>0.) lit(c.rgb*exp(-abs(d)*38.)*s.w*c.a*k*on); }
  if(uReach.w>0.){ /* outline of everywhere this disc could possibly get to: one circle, cut off where the board ends */
    vec2 q=p-uReach.xy; float l=length(q),d=max(l-uReach.z,-ed+.004),rim=step(l-uReach.z,-ed+.004);
    float dash=smoothstep(-.10,.10,sin(rim>.5?(p.x-p.y)*62.:atan(q.y,q.x)*max(6.,floor(uReach.z*66.)))+.35);
    ov(uHomeC,fill(d)*.05*uReach.w); ov(uCase,ln(d+.004,.0068)*dash*.5*uReach.w); ov(uHomeC,ln(d+.004,.0036)*dash*.9*uReach.w); }
  if(uStubL.z>0.){ float a=sdArrow(p,uStub.xy,uStub.zw,uStubL.x,uStubL.y); ov(uCase,fill(a-.0105)*uStubL.z*.85*on); ov(uAimC,fill(a)*uStubL.z*on); lit(uAimC*exp(-max(a,0.)*70.)*.10*uStubL.z*on); }
  if(uRebL.z>0.){ float b=sdArrow(p,uReb.xy,uReb.zw,uRebL.x,uRebL.y); ov(uCase,fill(b-.0105)*uRebL.z*.85); ov(uHitC,fill(b)*uRebL.z); lit(uHitC*exp(-max(b,0.)*70.)*.10*uRebL.z); }
  o=vec4(ldrFit(A.rgb),A.a); }`;

/** Sprites: aLocal = (u, v, kind); colour is premultiplied by its alpha here. */
export const SPRITE = { spark: 0, glow: 1, smoke: 2, snow: 3, petal: 4, ribbon: 5, shard: 6, star: 7 };
export const VS_SPRITE = 'layout(location=0) in vec3 aPos; layout(location=2) in vec3 aLocal; layout(location=3) in vec4 aColor; uniform mat4 uVP; out vec3 vL; out vec4 vC; void main(){ vL=aLocal; vC=aColor; gl_Position=uVP*vec4(aPos,1.); }';
export const FS_SPRITE = `
in vec3 vL; in vec4 vC; out vec4 o;
float s(float a,float b,float x){ float t=clamp((x-a)/(b-a),0.,1.); return t*t*(3.-2.*t); }
void main(){ vec2 q=vL.xy; float r=length(q),a=0.,add=1.; int k=int(vL.z+.5);
  if(k==0) a=s(1.,.1,abs(q.x))*s(-1.,.9,q.y);
  else if(k==1){ a=s(1.,0.,r); a*=a; }
  else if(k==2){ a=s(1.,.15,r)*.8; add=.0; }
  else if(k==3){ a=s(1.,.35,r); add=.25; }
  else if(k==4){ vec2 p=q; p.x=abs(p.x)+.18*p.y*p.y; a=s(.62,.5,length(p*vec2(1.25,.72)))*step(-.1,.92-p.y+p.x*.8); add=0.; }
  else if(k==5){ a=s(1.,.25,abs(q.x)); add=.55; }
  else if(k==6){ a=s(.12,.0,max(abs(q.x)*1.3+q.y*.5-.45,-q.y-.8)); add=.1; }
  else { float d=abs(q.x*q.y)*9.+r*.8; a=s(1.,.1,d); }
  a*=vC.a; if(a<.002) discard; o=vec4(vC.rgb*a,a*(1.-add)); }`;
