uniform highp sampler3D rockNoise;

vec3 rockSurface(vec3 n){
  // Break up the bedding planes at several scales in stone-local space.
  vec3 q=p+vec3(.16,-.28,.05)*p.z;
  vec4 a=texture(rockNoise,q*.063)-.5;
  vec4 b=texture(rockNoise,q.zxy*.21+.032*a.xyz)-.5;
  vec4 c=texture(rockNoise,q.yzx*.76+.027*b.yzw)-.5;
  vec4 d=texture(rockNoise,q*3.1)-.5;
  vec4 field=a+.57*b+.31*c+.17*d;
  float seam=dot(p,vec3(.26,1.,-.37))+.18*field.y;
  float crack=abs(seam-.83);
  float split=abs(dot(p,vec3(.79,-.35,.28))+.13*field.z+.14);
  float fault=min(crack,split+.07*smoothstep(-.1,.2,field.w));
  float width=max(.007,fwidth(fault));
  float fissure=1.-smoothstep(.002,.006+width,fault);
  float quartz=1.-smoothstep(.004,.023+width,abs(seam-1.28+.07*field.x));
  vec3 stone=mix(tint,vec3(.50,.46,.39),smoothstep(-.42,.42,field.x));
  stone+=.14*b.w+.24*c.x+.24*d.y;
  stone+=vec3(.21,.20,.16)*quartz*smoothstep(-.31,.1,field.w);
  float lichen=smoothstep(.22,.38,field.w+.15*d.w-.48*p.y+.4);
  stone=mix(stone,vec3(.23,.30,.13)+.29*c.z+.26*d.z,.84*lichen);
  stone*=1.-.53*fissure-.18*(1.-smoothstep(0.,.068,fault));

  vec3 sky=vec3(.47,.51,.63)+vec3(.32,.33,.36)*n.y;
  vec3 key=vec3(.48,.35,.29)*max(0.,dot(n,vec3(-.72,.52,-.46)));
  return stone*(sky+key)*(.5+.5*smoothstep(0.,.5,p.y));
}
