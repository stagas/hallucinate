#version 300 es
precision highp float;
in vec3 normal, toEye;
in vec2 panel;
flat in int style;
out vec4 pixel;
#include "./atmosphere.glsl"

const vec3 pink = vec3(.98, .045, .43);
const vec3 aqua = vec3(.025, .76, .97);
const vec3 lime = vec3(.71, .95, .08);

void main() {
  vec3 n = normalize(normal), view = normalize(toEye);
  float u = fract(panel.x);
  float edge = min(u, 1. - u);
  float cap = abs(panel.y);
  float aa = clamp(fwidth(panel.x), .001, .5);
  float capAA = clamp(fwidth(cap), .0002, .02);
  vec3 vinyl = style == 0 ? pink : style == 1 ? aqua : lime;
  // Shallow welds catch light as the solid vinyl rolls.
  float seam = (1. - smoothstep(.003, .014 + aa * .45, edge)) * (1. - smoothstep(.96, .965, cap));
  seam = max(seam, 1. - smoothstep(.001, .004 + capAA, abs(cap - .961)));
  vinyl *= 1. - .09 * seam;
  // Cool skylight, warm sunset rim and a tight vinyl reflection.
  vec3 light = normalize(vec3(-.48, .82, -.34));
  vec3 halfDir = normalize(view + light);
  float gloss = max(0., dot(n, halfDir));
  float rim = pow(1. - clamp(dot(n, view), 0., 1.), 3.);
  vec3 color = skylight(vinyl) * (.73 + .24 * dot(n, light) + .13 * n.y);
  color += mix(vec3(.04,.025,.065), vec3(.11,.12,.17), n.y * .5 + .5);
  color += (.12 * pow(gloss, 16.) + .65 * pow(gloss, 120.)) * (1. - .45 * seam);
  color += rim * mix(vec3(.09,.15,.21), vec3(.21,.10,.12), .5 - .5 * n.x);
  color *= .55 + .45 * smoothstep(-1., -.47, n.y);
  pixel = vec4(color, 1.);
}
