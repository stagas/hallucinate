// Courtyard-local materials. The tile joints fade below pixel size.
// Mirror highlights depend on the viewing direction, with no second camera.
vec3 washroomSurface(vec3 n,vec3 v){
  vec3 q=abs(n);
  vec2 face=q.y>.6?p.xz:(q.x>.65?p.zy:p.xy);
  vec3 ray=reflect(-v,n);
  if(kind==21){
    float stripe=abs(fract(ray.z*.88+ray.y*.47+.37)-.5);
    float bright=smoothstep(.35,.38,stripe)-smoothstep(.415,.435,stripe);
    return vec3(.14,.26,.34)+vec3(.16,.29,.26)*(.5+.5*ray.y)
      +vec3(.28,.42,.42)*bright+vec3(.31,.09,.16)*smoothstep(.1,.42,-ray.y);
  }
  vec3 c=tint;
  if(kind==19){
    vec2 grid=face*(q.y>.6?vec2(2.):vec2(2.5,5.));
    if(q.y<.6)grid.x+=floor(grid.y)*.5;
    vec2 aa=max(fwidth(grid),vec2(.001));
    vec2 edges=abs(fract(grid)-.5);
    vec2 seam=smoothstep(.478-aa*.5,.485+aa*.5,edges)*(1.-smoothstep(.07,.24,aa));
    float fleck=texture(grain,face*1.52).r;
    float variation=fract(dot(floor(grid),vec2(.413,.237)));
    c*=(.81+.16*variation+.21*fleck)*(1.-.52*max(seam.x,seam.y));
    if(q.y>.6){
      float stall=abs(fract(p.x/2.15)-.5);
      vec2 d=vec2(stall*2.15,p.z+3.375);
      c*=.42+.58*smoothstep(.18,.73,length(d));
      c*=.53+.47*smoothstep(.0,.48,abs(p.z+.75)+max(0.,.9-stall*2.15));
      float streak=abs(fract((p.x+.38*ray.x)/2.4)-.5);
      c+=vec3(.09,.22,.21)*(1.-smoothstep(.0,.2,streak))*(.25+.75*fleck);
      c+=vec3(.0,.21,.18)*max(0.,1.-abs(p.z-4.1)*.52)*max(0.,1.-abs(p.x)*.47);
    }
  }else if(kind==22){
    float u=face.x*8.;
    float groove=smoothstep(.31,.48,abs(fract(u)-.5));
    c*=1.-.63*groove*(1.-smoothstep(.2,.8,fwidth(u)));
    c*=.89+.19*texture(grain,face*vec2(2.,.13)).r;
  }
  float rough=kind==20?1.:.54;
  float sheen=pow(max(0.,dot(ray,vec3(.36,.8,.48))),24.);
  float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
  vec3 light=vec3(.63,.68,.77)+vec3(.34,.30,.24)*n.y+.16*n.x;
  vec3 band=vec3(.02,.53,.44)*max(0.,1.-abs(p.y-2.7)*1.6);
  band+=vec3(.59,.03,.19)*max(0.,1.-abs(p.z+.75)*.59)*smoothstep(.4,2.7,p.y);
  band+=vec3(.03,.46,.39)*smoothstep(3.2,5.1,p.x)*max(0.,1.-abs(p.z-1.6)*.33);
  band+=vec3(.44,.02,.17)*smoothstep(3.95,4.55,p.z)*smoothstep(1.9,2.4,abs(p.x));
  vec3 color=c*light+(c+.12)*band+rough*(.41*sheen+.09*rim);
  if(q.y<.6)color*=.46+.54*smoothstep(0.,.72,p.y);
  return color;
}
