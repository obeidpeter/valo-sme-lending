// Shaders. Diffuse light comes from the baked map. Highlights and glass are worked out per pixel with a few cheap terms.
const common = `
precision highp float;
uniform sampler2D uNoise;
varying vec3 vP;varying vec3 vN;
const vec3 KEY=vec3(-.137,.713,.687);
// Bright soft boxes seen in reflections
vec3 sky(vec3 r,float soft){
  float k=max(dot(r,KEY),0.),b=max(dot(r,normalize(vec3(.75,.35,.45))),0.),s=max(dot(r,normalize(vec3(-.86,.3,.3))),0.);
  return vec3(1.,.97,.9)*pow(k,mix(180.,10.,soft))*mix(6.,1.1,soft)+vec3(.5,.75,.62)*pow(b,mix(40.,6.,soft))*.9+vec3(.5,.8,.65)*pow(s,mix(40.,6.,soft))*.7+mix(vec3(.01,.05,.03),vec3(.05,.09,.075),smoothstep(-.3,.8,r.y));
}
vec3 film(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
vec3 show(vec3 c){c=film(c);return mix(c*12.92,1.055*pow(max(c,vec3(.0031308)),vec3(1./2.4))-.055,step(.0031308,c));}
float edge(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float dither(){return (fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;}
`
export const solidVertex = `
attribute vec3 color;attribute vec4 aux;attribute vec2 own;
varying vec3 vP;varying vec3 vN;varying vec3 vC;varying vec2 vL;varying vec4 vA;varying vec2 vO;
void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=mat3(modelMatrix)*normal;vC=color;vL=uv;vA=aux;vO=own;gl_Position=projectionMatrix*viewMatrix*w;}
`
export const solidFragment =
  common +
  `
uniform sampler2D uLight;uniform sampler2D uPicture;uniform float uLit;uniform vec3 uTint;uniform vec4 uTile;uniform vec2 uEdge;
varying vec3 vC;varying vec2 vL;varying vec4 vA;varying vec2 vO;
void main(){
  vec3 toEye=cameraPosition-vP,V=normalize(toEye),N=normalize(vN);
#ifdef MIRROR
  // Keep only what is seen through the top of this tile.
  float t=(uEdge.x-vP.y)/toEye.y;vec2 hit=(vP+toEye*t).xz-uTile.xy;
  if(vP.y>uEdge.x||edge(hit,uTile.zw,uEdge.y)>-.03)discard;
  float depth=uEdge.x-vP.y;
#endif
  vec3 l=texture2D(uLight,vL).rgb;l*=l*5.;
  vec3 a=vC*uTint;float kind=floor(vA.z+.5),F0=.04,soft=.75,gloss=.35;vec2 q=vA.xy;
  vec4 n=texture2D(uNoise,q*.42),m=texture2D(uNoise,q*1.9+.3);
  if(kind==1.){a*=.74+.30*n.r+.22*n.g;a*=.96+.08*m.a;gloss=.25;soft=.9;}
  else if(kind==2.){a*=.90+.10*n.g+.05*m.a+.05*n.b;gloss=.22;soft=.85;}
  else if(kind==3.){float f=texture2D(uNoise,q*vec2(.55,1.4)).b;a*=.55+.75*f+.15*m.a;gloss=.5;soft=.7;}
  else if(kind==4.){a*=.88+.12*n.g+.12*m.a;gloss=.18;soft=.95;}
  else if(kind==5.){float v=abs(vO.x-.5);a*=.62+.5*smoothstep(.0,.9,vO.y)+.2*n.r+.55*smoothstep(.05,.0,v)-.18*smoothstep(.3,.5,v);gloss=1.;soft=.55;}
  else if(kind==6.){a*=.94+.12*n.r;gloss=1.4;soft=.35;}
  else if(kind==7.){F0=.2;gloss=1.1;soft=.5;}
  else if(kind==8.){a*=.97+.05*m.a;gloss=.25;soft=.9;}
  else {a*=.95+.08*n.r;gloss=.6;soft=.7;}
#ifdef PICTURE
  a=texture2D(uPicture,vec2(vO.x,vO.y)).rgb;a=mix(a/12.92,pow((a+.055)/1.055,vec3(2.4)),step(.04045,a));
#endif
  float open=dot(l,vec3(.3,.5,.2));open=open/(open+.45);
  float nv=max(dot(N,V),0.),fr=F0+(1.-F0)*pow(1.-nv,5.)*(1.-soft*.75);
  vec3 c=a*l*1.18+sky(reflect(-V,N),soft)*fr*gloss*open*1.6;
  if(kind==9.)c=vec3(1.,.74,.42)*3.;
  c*=uLit;
#ifdef MIRROR
  float keep=exp(-depth*1.15)*.62;
  gl_FragColor=vec4(mix(vec3(.004,.03,.016),show(c*.8),keep),1.);
#else
  gl_FragColor=vec4(show(c)+dither(),1.);
#endif
}
`
export const glassVertex = `
attribute vec4 aux;
varying vec3 vP;varying vec3 vN;varying vec4 vA;varying vec3 vO;varying vec2 vU;
void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vO=position;vN=normal;vA=aux;vU=uv;gl_Position=projectionMatrix*viewMatrix*w;}
`
export const glassFragment =
  common +
  `
uniform float uGlow;uniform vec4 uSize;uniform float uSeed;uniform float uRound;
varying vec4 vA;varying vec3 vO;varying vec2 vU;
void main(){
  vec3 V=normalize(cameraPosition-vP),N=normalize(vN);
#ifdef INNER
  N=-N;
#endif
  vec3 T=normalize(vec3(-N.z,0.,N.x)+1e-5);
  float s=vA.x,y=vA.y,rim=vA.z,corner=vA.w;
  // Light inside the slab shifts as the camera moves, which reads as refraction.
  float shift=dot(V,T);
  vec2 q=vec2((s+shift*.55)/uRound*1.,uSeed*.13);
  float wide=texture2D(uNoise,q*vec2(3.,1.)+vec2(.0,y*.02)).g,thin=texture2D(uNoise,q*vec2(5.,1.)+vec2(.37,.21+y*.012)).r,fine=texture2D(uNoise,vec2((s-shift*.4)*.23+uSeed,.6+y*.01)).b;
  float pool=smoothstep(.52,.78,wide),band=smoothstep(.40,.66,thin);
  float low=exp(-y*3.2),high=exp(-(1.-y)*5.5);
  float g=.35+1.1*uGlow;
  vec3 c=vec3(.001,.014,.006)+vec3(.008,.135,.034)*(.12+1.05*band*(.45+.55*fine))*(.26+low*.95+high*.5)*g;
  c+=vec3(.055,.66,.16)*pool*(.14+low*.95+high*.35)*g*.85;
  c+=vec3(.045,.55,.14)*corner*(.10+low*.65+high*.22)*g*(.4+band*.8);
  c+=vec3(.55,1.,.42)*pow(pool*band,2.)*low*.9*g;
  // Bright spots near the foot, and the lower edge seen through the glass
  float hot=pow(smoothstep(.47,.80,texture2D(uNoise,q*vec2(4.,1.)+vec2(.61,.43)).g),2.)*(.5+.5*fine);
  c+=vec3(.30,1.,.34)*hot*exp(-pow((y-.2)/.24,2.))*.62*g;
  c+=vec3(.10,.75,.24)*(exp(-pow((y-.115)/.018,2.))*.30+exp(-pow((y-.90)/.012,2.))*.12)*(.25+band+pool)*g;
  float fr=.04+.96*pow(1.-max(dot(N,V),0.),5.);
  vec3 R=reflect(-V,N);
  c+=sky(R,.35)*fr*.8+vec3(.7,1.,.8)*pow(max(dot(R,KEY),0.),24.)*.25;
  // Polished edges carry most of the light.
  float r2=smoothstep(.25,.9,rim);
  c=mix(c,vec3(.13,.60,.22)*(.18+.7*band+1.7*pool+.8*corner)*(.4+.95*g)*.85+vec3(.5,.8,.55)*.07,r2);
#ifdef INNER
  c*=.42;
  gl_FragColor=vec4(show(c),1.);
#else
  gl_FragColor=vec4(show(c)+dither(),.965);
#endif
}
`
export const topFragment =
  common +
  `
uniform sampler2D uLight;uniform float uGlow;uniform vec4 uSize;uniform vec4 uChart;uniform float uSeed;
varying vec4 vA;varying vec3 vO;varying vec2 vU;
void main(){
  float e=edge(vO.xz,uSize.xy,uSize.w);
#ifdef POOL
  // Light that the slab throws on the dark floor below
  float d=max(e+.35,0.),n=texture2D(uNoise,vO.xz*.045+uSeed).g;
  float f=exp(-d*1.55)*(.35+.9*n)*(.25+.95*uGlow)*smoothstep(uSize.x*1.55,uSize.x*.4,d);
  gl_FragColor=vec4(vec3(.02,.42,.13)*f*.6+dither(),1.);
#else
  if(e>-.034)discard;
  vec3 V=normalize(cameraPosition-vP);
  vec3 l=texture2D(uLight,uChart.xy+vU*uChart.zw).rgb;l*=l*5.;
  float lum=dot(l,vec3(.3,.5,.2)),g=.35+1.1*uGlow;
  float n=texture2D(uNoise,vO.xz*.11+uSeed).g;
  vec3 c=vec3(.004,.030,.013)*(.2+lum*.9);
  c+=vec3(.007,.12,.032)*exp(e*3.6)*g*(.25+1.1*n);
  c+=vec3(.10,.55,.20)*smoothstep(.018,.0,abs(e+.12))*.3*g*(.15+1.2*n);
  vec3 R=reflect(-V,vec3(0.,1.,0.));float fr=.04+.96*pow(1.-max(V.y,0.),5.);
  c+=sky(R,.6)*fr*(.25+.75*min(1.,lum));
  c+=vec3(.35,.6,.45)*pow(max(dot(R,normalize(vec3(-.2,.55,-.8))),0.),9.)*.05;
  gl_FragColor=vec4(show(c)+dither(),.56);
#endif
}
`
export const lineVertex = `
attribute vec3 dir;attribute vec3 side;uniform float uPixel;
varying vec3 vS;varying float vW;varying float vPix;
void main(){
  vec4 p=viewMatrix*modelMatrix*vec4(position,1.);vS=side;vPix=uPixel*-p.z;
  if(side.z<0.){vW=-side.z;p.xy+=side.xy*vW;p.z+=.3;}
  else{vW=side.z;vec3 d=mat3(viewMatrix)*dir;vec2 n=normalize(vec2(-d.y,d.x)+1e-6);p.xy+=n*side.x*vW;}
  gl_Position=projectionMatrix*p;
}
`
export const lineFragment = `
precision highp float;
uniform float uGlow;uniform vec3 uColor;uniform float uDash;
varying vec3 vS;varying float vW;varying float vPix;
void main(){
  if(uGlow<.01)discard;
  vec3 c;
  if(vS.z<0.){float d=length(vS.xy);if(d>1.)discard;float k=1.-d;c=uColor*(pow(k,3.)*.75)+vec3(1.,1.,.88)*smoothstep(.24,.14,d)*1.1;c*=.35+.75*min(uGlow,1.3);}
  else{
    float d=abs(vS.x)*vW,w=max(.0085,vPix*.75);
    float core=exp(-d*d/(w*w)),halo=pow(1.-abs(vS.x),2.5);
    c=mix(uColor,vec3(.95,1.,.8),.35)*core*(.22+.78*uGlow)+uColor*halo*.2*uGlow;
    if(uDash>0.)c*=step(.4,fract(vS.y*uDash));
  }
  gl_FragColor=vec4(c,1.);
}
`
export const backVertex = `varying vec2 vU;void main(){vU=position.xy*.5+.5;gl_Position=vec4(position.xy,1.,1.);}`
export const backFragment = `
precision highp float;varying vec2 vU;
void main(){
  vec2 p=vU-vec2(.5,.46);float d=length(p*vec2(1.,.95));
  vec3 c=mix(vec3(.010,.105,.082),vec3(.0,.036,.028),smoothstep(.0,.78,d));
  float n=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;
  gl_FragColor=vec4(c+n,1.);
}
`
