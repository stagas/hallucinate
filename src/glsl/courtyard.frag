#version 300 es
precision highp float;
precision highp int;
in vec3 p;
in vec2 uv;
flat in vec3 tint;
flat in int kind;
uniform sampler2D grain;
uniform sampler2D menu;
uniform sampler2D cards;
uniform float menuSize;
uniform vec3 origin;
uniform vec2 rotation;
uniform vec3 eye;
uniform bool steady;
uniform float time;
uniform float elapsed;
out vec4 pixel;
#include "./atmosphere.glsl"
#include "./firelight.glsl"

float grainAt(vec2 q){
  float warp=texture(grain,q*vec2(.041,.14)).r;
  q.y+=.36*warp;
  return .54+.41*texture(grain,q*vec2(.053,.62)).r+.27*texture(grain,q*vec2(.14,2.1)).r;
}
vec3 carpet(){
  vec2 q=abs(p.xz);
  float edge=max(q.x,q.y);
  float along=min(q.x,q.y);
  vec3 gold=vec3(.87,.53,.27);
  float d=abs(fract(along*2.7)-.5)+abs(edge-2.71)*2.7;
  float lines=min(abs(edge-2.39),abs(edge-3.03));
  float diamonds=abs(fract((q.x+q.y)*2.)-.5)+abs(fract((q.x-q.y)*2.)-.5);
  float medallion=abs(q.x+q.y-1.6);
  vec3 c=mix(tint*.55,vec3(.16,.054,.083),.46);
  c+=gold*(.18*(1.-smoothstep(.06,.13,medallion))+.14*step(.81,diamonds));
  if(edge>2.47&&edge<2.96)c=mix(.29*tint,gold*.59,1.-smoothstep(.08,.14,abs(d-.41)));
  c=mix(c,gold*.8,1.-smoothstep(.018,.04,lines));
  float shade=smoothstep(.86,1.82,edge);
  return c*(1.5-.68*shade)*(.84+.23*texture(grain,p.xz*4.2).r);
}
// Density rises through a tapered plume. Sample the existing seamless
// smoke texture along different axes so the flame curls around the wood.
vec4 flameVolume(vec3 point) {
  float h=point.y-.58;
  vec2 q=point.xz;
  if(h<0. || h>1.5 || dot(q,q)>.76) return vec4(0.);
  float t=time*(steady ? .21 : .88);
  float lift=.31*h-.41*t;
  float gust=texture(grain,vec2(.31*h-.23*t,.12*t)).r-.56;
  q-=h*vec2(.09+.46*gust,.24*gust);
  vec2 flow=vec2(q.x+.34*q.y,lift);
  float bend=texture(grain,flow*1.08).r-.56;
  float a=texture(grain,vec2(q.y-.46*q.x+.71*bend,lift*.86)+.36).r-.56;
  float b=texture(grain,vec2(1.62*q.x+.85*q.y+.62*a,lift*1.74+.13*bend)).r-.56;
  float r=length(q+vec2(a,bend)*(.24+.27*h));
  float field=.71-r-.53*h+(.37+.64*h)*(a+.8*bend+.58*b);
  float fuel=(1.-smoothstep(.77,1.45,h))*(1.-smoothstep(.65,.86,r));
  float density=smoothstep(-.075,.18,field)*fuel;
  float heat=smoothstep(-.07,.42,field+.1-.14*h);
  vec3 emission=mix(vec3(.82,.092,.008),vec3(1.,.66,.125),heat);
  return vec4(emission,tint.x*density*(.28+.5*heat));
}

#include "./washroom.glsl"
#include "./rock.glsl"

void main(){
  if(kind==27){
    vec4 printColor=texture(cards,uv);
    if(printColor.a<.5)discard;
    vec2 side=eye.xz-origin.xz;
    bool front=dot(side,vec2(rotation.x,-rotation.y))<p.x;
    vec3 paper=front ? printColor.rgb : vec3(.79,.73,.60);
    pixel=vec4(paper*vec3(1.,.96,.89)*(.84+.05*p.y),1.);
    return;
  }
  if(kind==23||kind==24){
    float ripple=kind==23 ? sin(uv.y*35.+elapsed*24.+cos(uv.x)) : sin(uv.y*15.+3.*uv.x-elapsed*10.);
    pixel=vec4(mix(vec3(.28,.55,.64),vec3(.84,.98,1.),smoothstep(.22,1.,ripple)),1.);
    return;
  }
  if(kind==17){
    pixel=flameVolume(p);
    return;
  }
  if(kind==18){
    pixel=vec4(tint,1.-smoothstep(.09,1.,dot(uv,uv)));
    return;
  }
  if(kind==12){
    float r=length(uv);
    pixel=vec4(tint,.51*exp(-4.2*r)*(1.-smoothstep(.56,1.,r)));
    return;
  }
  if(kind==7){
    vec2 cell=vec2(mod(tint.z,6.),floor(tint.z/6.));
    pixel=texture(menu,(cell+.5+(tint.xy-p.xy)/menuSize)/vec2(6.,4.));
    return;
  }
  if(kind==6){
    pixel=vec4(tint*1.35+.14,1.);
    return;
  }
  vec3 n=normalize(cross(dFdx(p),dFdy(p)));
  vec3 view=eye-origin;
  view.xz=mat2(rotation.x,rotation.y,-rotation.y,rotation.x)*view.xz;
  vec3 v=normalize(view-p);
  if(kind==26){
    pixel=vec4(skylight(rockSurface(n)),1.);
    return;
  }
  if(kind>=19){
    pixel=vec4(washroomSurface(n,v),1.);
    return;
  }
  vec3 q=abs(n);
  float gloss=max(0.,dot(reflect(-v,n),normalize(vec3(.18,.79,-.56))));
  if(kind>=13){
    float pulse=fireLamp.z;
    float noise=texture(grain,p.xz*1.04+p.y*.63).r;
    vec3 c;
    if(kind==13){
      // A cool sky reflection on the spun steel and a hot glint along the rolled lip.
      vec3 mirror=reflect(-v,n);
      float rim=pow(1.-abs(dot(n,v)),3.);
      float hot=smoothstep(.56,.76,p.y)*(.24+.76*max(n.y,0.));
      float streak=pow(max(0.,dot(mirror,vec3(.37,.45,-.81))),19.);
      c=tint*(.48+.38*noise + .37*mirror.y) + vec3(.24,.26,.4)*(.38*rim + streak);
      c+=vec3(1.,.33,.047)*hot*pulse*(.54+.64*rim+.42*noise);
    }else if(kind==14){
      float d=length(p.xz);
      float pool=smoothstep(.49,1.3,d)*(1.-.82*smoothstep(1.21,2.64,d));
      c=tint*(.72+.41*noise)*(.65+.35*n.y)*(vec3(.44,.44,.55)+vec3(2.42,1.01,.22)*pool*pulse);
    }else if(kind==15){
      float charred=texture(grain,uv*vec2(1.59,4.3)+p.y*.28).r;
      float split=abs(charred+.17*noise-.65);
      float fissure=(1.-smoothstep(.004,.043,split))*smoothstep(.4,.69,noise);
      float core=1.-smoothstep(.24,.91,length(p.xz));
      c=tint*(.24+.84*noise+.29*n.y)+vec3(1.,.224,.022)*pulse*(.74*fissure+.27*core);
    }else{
      float ember=texture(grain,p.xz*2.85).r;
      c=tint*(.12+smoothstep(.38,.79,ember)*.96+.12*n.y)*pulse;
    }
    pixel=vec4(c,1.);
    return;
  }
  vec3 c=tint;
  if(kind==1||kind==2||kind==10){
    vec2 r=q.y>.6?p.xz:(q.x>.65?p.zy:p.xy);
    if(kind==2){
      vec2 t=r*vec2(.51,4.6);
      t.x+=floor(t.y)*.357;
      vec2 cracks=abs(fract(t)-.5);
      float seam=smoothstep(.472,.5,max(cracks.x,cracks.y));
      r.y+=.39*floor(t.y);
      c*=.81+.16*sin(dot(floor(t),vec2(51.,17.)))-.26*seam;
    }
    c*=grainAt(r);
    c+=vec3(.36,.14,.035)*pow(gloss,21.);
    if(kind==10){
      // Candlelight stays on the tabletop as the camera orbits.
      vec2 d=p.xz*vec2(1.,1.38);
      c+=vec3(.32,.132,.034)*max(n.y,0.)/(1.+12.*dot(d,d));
    }
  }else if(kind==8){
    pixel=vec4(carpet(),1.);
    return;
  }else if(kind==9){
    // Satin parquet with alternating grain direction and pools of colored light.
    vec2 r=mat2(.707,.707,-.707,.707)*p.xz;
    vec2 tile=r*1.46;
    bool odd=mod(floor(tile.x)+floor(tile.y),2.)>0.;
    vec2 gap=abs(fract(tile)-.5);
    float seam=smoothstep(.472,.5,max(gap.x,gap.y));
    vec2 a=p.xz-vec2(0.,-9.6);
    float beat=steady?0.:sin(time*.88);
    vec3 wash=mix(vec3(.16,.092,.65),vec3(.85,.063,.17),.5+.46*sin(.74*a.x+.5*a.y+beat));
    c=(vec3(.31,.17,.13)+wash*.58)*grainAt(odd?r.yx:r.xy)*(1.-.4*seam);
    c+=vec3(.85,.45,.16)*(1.-smoothstep(.012,.034,abs(length(a)-3.69)));
  }else if(kind==3||kind==4||kind==11){
    float fleck=texture(grain,(p.xy+p.zy)*5.).r;
    c*=.86+.25*fleck;
    if(kind==4){
      vec2 r=vec2(uv.x*3.1,uv.y*4.6);
      vec2 d=abs(fract(vec2(r.x+r.y,r.x-r.y))-.5);
      float fold=max(d.x,d.y);
      c*=1.16-.46*smoothstep(.22,.50,fold);
      c=mix(c,vec3(.94,.59,.22),smoothstep(.378,.441,min(d.x,d.y)));
    }
    if(kind==11) c*=.55+.67*pow(abs(sin(uv.x*18.)),.61);
    c+=vec3(.35,.25,.19)*pow(gloss,19.)+.11*pow(1.-abs(dot(v,n)),3.);
  }else if(kind==5){
    c*=.92+.19*cos(n.y*13.+n.z*4.);
    c+=.57*pow(gloss,9.);
  }
  float shade=.56+.24*abs(n.x)+.31*n.y+.09*abs(n.z);
  vec3 light=vec3(1.,.88,.89)*shade;
  if(kind!=9) light=skylight(light);
  float ambient=.57+.43*smoothstep(0.,.39,p.y);
  if(kind==9||kind==2)ambient=1.;
  bool fireside=distance(origin.xz,fireLamp.xy)<.1;
  if(!fireside&&(kind==3||kind==4||kind==11)) {
    float candle=max(0.,dot(n,normalize(vec3(0.,.77,0.)-p)));
    light+=vec3(.39,.21,.08)*candle;
  }
  c*=light*ambient;
  if(fireside){
    vec3 warm=fireLight(p,n);
    c+=warm*(c+.136);
    if(kind==5) c*=.77;
    c+=vec3(.16,.057,.007)*pow(max(0.,dot(reflect(-v,n),normalize(vec3(0.,1.16,0.)-p))),7.);
  }
  c+=vec3(.022,.016,.045);
  pixel=vec4(c,1.);
}
