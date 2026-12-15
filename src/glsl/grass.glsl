#include "atmosphere.glsl"
uniform highp sampler2D meadow;
uniform highp sampler2D yardLight;
uniform float windTime;
uniform vec2 yardScale;
const float turfScale = .104;

// Shared by the blade roots and the distant surface. Large patches of
// colour stay put while a separate wind field travels across them.
vec4 grassLight(vec2 p) {
  return textureLod(yardLight, .5 + p * yardScale, 0.);
}

vec2 grassWind(vec2 p) {
  vec2 uv = vec2(p.x + .46*p.y, p.y - .46*p.x);
  return textureLod(meadow, uv * .047 - windTime * vec2(.052,.009), 0.).ba - .5;
}

vec3 grassColor(vec3 light, vec2 growth, float gust) {
  vec2 tone = growth - .5;
  return skylight(light * (1. + .46*tone.x + .39*tone.y + .43*gust)
       + vec3(.052,.026,-.036) * tone.y);
}
