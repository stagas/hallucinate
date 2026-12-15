vec3 studioColor(vec3 color, vec3 normal) {
  float key = max(0.0, dot(normal, normalize(vec3(-0.5, 0.8, 0.9))));
  float rim = max(0.0, dot(normal, normalize(vec3(0.65, 0.35, -0.9))));
  return color * (0.61 + 0.52 * key + 0.26 * rim) + vec3(0.024, 0.028, 0.033) * (key + rim);
}

uniform bool inStudio;
uniform float time;
uniform bool steady;
uniform bool exteriorVisible;
uniform vec4 stageFrame;
uniform vec4 kioskFrame;
uniform vec4 washroomFrame;
uniform float treeScale;
uniform float stageTime;
#include "./atmosphere.glsl"
#include "./tree-lights.glsl"
#include "./firelight.glsl"
uniform vec3 eye;
vec3 dancerColor(vec3 color, vec3 normal, vec3 world) {
  if (inStudio) return studioColor(color, normal);
  vec3 dir = eye - world;
  float d = length(dir);
  float edge = 1. - abs(dot(normal, dir / d));
  float red = max(0., dot(normal, vec3(-.75,.65,.36)));
  float outside = exteriorVisible ? smoothstep(-.4,.6,max(world.z,max(abs(world.x)-18.93,-world.z-76.5))) : 0.;
  // Only fragments in the doorway blend the two lighting models.
  vec3 club = vec3(0.);
  if (outside < 1.) {
    float blue = max(0., dot(normal, vec3(.87,.41,-.32)));
    float sweep = steady ? .5 : .5 + .5 * sin(world.z * .37 - time * 1.62 + world.x * .27);
    float ambient = mix(.76,.35,smoothstep(3.,16.,d));
    vec3 lights = vec3(.22,.38,1.) * blue * (.6 + sweep) + vec3(1.,.12,.32) * red * (1.6 - sweep);
    club = color * (vec3(ambient) + lights) + lights * (.06 + .24 * edge * edge) + vec3(.035,.008,.072);
    if (outside == 0.) return club;
  }
  // Keep faces and outfit colors legible between the pools of stage light.
  float luma = dot(color, vec3(.21,.72,.07));
  vec3 vivid = max(vec3(0.), color + .18 * (color - luma));
  vec3 outdoor = vivid * (vec3(.85,.81,.88) + .16 * normal.y);
  float moon = max(0., dot(normal, moonDirection));
  vec3 warm = night ? vec3(.96,.16,.46) : vec3(1.,.43,.22);
  vec3 cool = night ? vec3(.12,.59,1.) : vec3(.38,.57,.97);
  outdoor += (warm * red + cool * moon) * (.095 + .32 * color + .4 * edge * edge);
  if (night) outdoor *= .85;
  vec2 delta = world.xz - stageFrame.xy;
  if (dot(delta,delta) < 1600.) {
    vec2 local = mat2(stageFrame.z, stageFrame.w, -stageFrame.w, stageFrame.z) * delta;
    float weight = (1. - smoothstep(23.,39.,length(delta))) * smoothstep(-3.,2.,local.y);
    float hit = max(0.,dot(normal,vec3(-stageFrame.w,.5,-stageFrame.z)));
    vec4 lamp = clubFixtureLight(1. + mod(floor(local.x * .21 + local.y * .32),3.),stageTime,steady);
    vec3 shine = lamp.rgb * lamp.a;
    outdoor = mix(outdoor, outdoor * .72 + shine * (.18 + .62 * hit + .26 * edge * edge),weight);
  }
  vec2 bar = mat2(kioskFrame.z, kioskFrame.w, -kioskFrame.w, kioskFrame.z) * (world.xz-kioskFrame.xy);
  if(abs(bar.x)<13. && abs(bar.y)<8.) {
    float amber = .22+.46*max(0.,normal.y-.42*dot(normal.xz,vec2(kioskFrame.z,-kioskFrame.w)));
    vec3 fill = vec3(1.,.51,.18)*amber;
    float wash = 1.-smoothstep(3.,6.,length(bar+vec2(0.,2.)));
    fill += wash * mix(vec3(.32,.08,.8),vec3(.95,.04,.14),.5+.47*sin(bar.x))*(.21-.21*normal.y);
    outdoor += (color+.16)*fill;
  }
  mat2 room = mat2(washroomFrame.z, washroomFrame.w, -washroomFrame.w, washroomFrame.z);
  vec2 wc = room * (world.xz-washroomFrame.xy);
  if(abs(wc.x)<5.3 && abs(wc.y)<5.4) {
    vec2 n = room * normal.xz;
    float halo = .26+.28*edge*edge;
    vec3 fill = vec3(.12,.79,.74)*max(0.,n.x+.38*normal.y)*halo;
    fill += vec3(.72,.12,.28)*max(0.,n.y+.3*normal.y)*halo;
    outdoor += (color+.21)*fill;
  }
  vec2 hearth = world.xz - fireLamp.xy;
  if (dot(hearth,hearth) < 42.) {
    vec3 fill = fireLight(vec3(hearth.x,world.y,hearth.y),normal);
    outdoor += (.61*color + .155 + .14*edge*edge) * fill - .12*fill.r*outdoor;
  }
  vec2 root = world.xz-treeOrigin;
  if (dot(root,root)<144.*treeScale*treeScale) {
    vec3 fill = vec3(0.);
    for (int i=0; i<4; i++) {
      vec2 offset = uplights[i]-root;
      vec3 dir = vec3(offset.x,-world.y,offset.y)/treeScale;
      float strength = (.14+.74*max(0.,dot(normal,normalize(dir)))) / (1.+.26*dot(dir,dir));
      fill += strength * uplightColor(i);
    }
    outdoor += (fill * (.28+color) - outdoor*.19) * (1.-smoothstep(7.,12.,length(root)/treeScale));
  }
  return mix(club,outdoor + vec3(.07,.08,.105)*edge*edge,outside);
}
