#version 300 es
precision highp float;
precision highp int;
in vec3 p;
in vec2 uv;
flat in vec3 tint;
flat in int kind;
uniform sampler2D grain;
uniform sampler2D menu;
uniform float menuSize;
uniform vec3 origin;
uniform vec2 rotation;
uniform vec3 eye;
uniform bool steady;
uniform float time;
out vec4 pixel;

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
void main(){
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
  vec3 q=abs(n);
  float gloss=max(0.,dot(reflect(-v,n),normalize(vec3(.18,.79,-.56))));
  vec3 c=tint;
  if(kind==1||kind==2){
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
    if(kind==11) c*=.67+.55*pow(abs(sin(uv.x*18.)),.45);
    c+=vec3(.35,.25,.19)*pow(gloss,19.)+.11*pow(1.-abs(dot(v,n)),3.);
  }else if(kind==5){
    c*=.92+.19*cos(n.y*13.+n.z*4.);
    c+=.57*pow(gloss,9.);
  }
  float shade=.56+.24*abs(n.x)+.31*n.y+.09*abs(n.z);
  vec3 light=vec3(1.,.88,.89)*shade;
  float ambient=.57+.43*smoothstep(0.,.39,p.y);
  if(kind==9||kind==2)ambient=1.;
  if(kind==3||kind==4||kind==11) {
    float candle=max(0.,dot(n,normalize(vec3(0.,.77,0.)-p)));
    light+=vec3(.39,.21,.08)*candle;
  }
  c*=light*ambient;
  c+=vec3(.022,.016,.045);
  pixel=vec4(c,1.);
}
