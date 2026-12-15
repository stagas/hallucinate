#version 300 es
precision highp float;
layout(location=0) in vec4 root;
layout(location=1) in vec4 shape;
layout(location=2) in vec2 origin;
layout(location=3) in vec3 coast;
uniform vec3 eye;
uniform vec2 right;
uniform mat4 viewProjection;
uniform float reach;
uniform float patchSize;
uniform vec3 feet;
out vec3 color;
#include "./grass.glsl"

void main() {
  // Offset the pattern within each patch without sliding it as the eye moves.
  vec2 shift = mat2(.381,.232,-.146,.312) * origin;
  vec2 p = origin + patchSize * fract(root.xy + shift);
  float d = distance(eye, vec3(p.x,0.,p.y));
  float shore = coast.z + dot(coast.xy,p-origin-patchSize*.5);
  // All three corners share a root. Skip only fully collapsed blades.
  if (d >= reach || shore >= 0.) {
    gl_Position = vec4(2.,2.,2.,1.);
    return;
  }
  float fade = 1. - smoothstep(reach * (.54 + .23*root.w), reach, d);
  vec4 light = grassLight(p);
  vec2 growth = textureLod(meadow, p * turfScale, 0.).gb;
  vec2 wind = grassWind(p);
  fade *= 1. - smoothstep(-2.4, 0., shore);
  float size = fade * light.a * (.67 + .68*growth.x);
  float tip = 1. - abs(shape.w);
  vec2 away = p - feet.xz;
  float press = (1. - smoothstep(.014,.24,dot(away,away))) * (1. - smoothstep(.11,.54,feet.y));
  float height = root.z * size * tip * (1. - .82 * press);
  vec2 sway = vec2(.14 + wind.y*1.14, .08 + wind.x*.7 + wind.y*.42);
  sway += away * (4. * press);
  vec2 offset = right * (shape.w * shape.z) + tip * (shape.xy + root.z*sway);
  // Trampled blades lie flatter but still cover the turf.
  vec2 point = p + size * (2. - light.a) * offset;
  gl_Position = viewProjection * vec4(point.x, height, point.y, 1.);
  vec3 tint = grassColor(light.rgb, growth, wind.y);
  vec3 sun = mix(vec3(.015,.083,.061), vec3(.164,.134,.012), root.w);
  sun *= .7 + growth.y*.62 + wind.y;
  vec3 blade = tint * (.44 + tip * (.91 + root.w*.62)) + tip * skylight(sun);
  // Lose contrast before tips become subpixel, especially at grazing angles.
  color = mix(blade, tint, smoothstep(6.,15.,d));
}
