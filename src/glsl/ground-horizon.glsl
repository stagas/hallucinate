#include "./tree-lights.glsl"
uniform vec3 groundEye;
uniform vec3 sunDirection;
uniform vec3 moonDirection;
uniform vec2 footprint;
uniform float entrance;
const vec2 seasonWeather = vec2(0.);
#include "sky-colors.glsl"
float grit(vec2 p) {
  vec3 v = fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
  v += dot(v,v.yzx + 33.33);
  return fract((v.x+v.y)*v.z);
}
vec3 groundHorizon(vec3 ray, vec3 haze) {
  float distance = max(.08,groundEye.y) / max(-ray.y, .0001);
  vec2 p = groundEye.xz + ray.xz * distance;
  vec2 pixelSize = max(fwidth(p),vec2(.0001));
  float footprintSize = max(pixelSize.x,pixelSize.y);
  if (ray.y>=0.) return haze;
  vec2 gap = abs(p + vec2(0.,footprint.y))-footprint;
  float wall = length(max(vec2(0.),gap));
  // Flat concrete with fine aggregate and widely spaced expansion joints.
  vec2 tile = p / 3.;
  vec2 joint = abs(fract(tile+.5)-.5)*3.;
  vec2 line = 1.-smoothstep(vec2(.003),.003+pixelSize, joint);
  float seams = max(line.x,line.y) * (.009/(.009+footprintSize));
  float stone = .94+.11*grit(floor(tile)) + .15*(grit(floor(p*81.))-.5)/(1.+22.*footprintSize);
  vec3 ground = vec3(.245,.251,.295)*stone*(1.-seams*.46);
  ground *= .54+.46*smoothstep(.0,1.8,wall);
  float lamp = dot(p-vec2(entrance,.75),p-vec2(entrance,.75));
  ground += vec3(.31,.245,.18)*exp(-.095*lamp);
  vec2 root = p-treeOrigin;
  if(dot(root,root)<256.) {
    ground *= .33+.67*smoothstep(1.,13.,length(root));
    for(int i=0;i<4;i++) {
      vec2 d = root - uplights[i];
      float r2 = dot(d,d);
      ground += uplightColor(i) * (.49*exp(-1.6*r2)+.19*exp(-.09*r2)) * stone;
    }
  }
  return mix(ground,haze,smoothstep(85.,560.,distance));
}
