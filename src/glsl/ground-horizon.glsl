#include "./grass.glsl"
uniform vec3 groundEye;
uniform vec3 sunDirection;
uniform vec3 moonDirection;
const vec2 seasonWeather = vec2(0.);
#include "sky-colors.glsl"

vec3 groundHorizon(vec3 ray, vec3 haze) {
  float distance = max(.08,groundEye.y) / max(-ray.y, .0001);
  vec2 p = groundEye.xz + ray.xz * distance;
  vec2 dx = dFdx(p), dy = dFdy(p);
  if (ray.y >= 0. || distance > 560.) return haze;
  vec4 light = grassLight(p);
  vec2 wind = grassWind(p);
  vec2 pressed = p - wind.y * vec2(.09,.04);
  vec3 turf = textureGrad(meadow, pressed*turfScale, dx*turfScale, dy*turfScale).rgb;
  vec2 patchUV = mat2(.021,-.014,.014,.021) * p;
  vec2 broad = textureLod(meadow, patchUV, 0.).gb;
  vec3 grass = grassColor(light.rgb, turf.gb + (broad - .5)*.78, wind.y);
  grass *= (.58 + .95 * turf.r);
  return mix(grass,haze,smoothstep(85.,560.,distance));
}
