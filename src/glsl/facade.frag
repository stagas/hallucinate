#version 300 es
precision highp float;
precision highp int;
in vec3 p;
in vec2 uv;
flat in int kind;
flat in vec3 tint;
flat in vec3 primary;
flat in vec3 secondary;
flat in vec2 swing;
uniform vec3 eye;
uniform float entrance;
uniform vec3 windowSize;
uniform sampler2D haze;
out vec4 pixel;

float grain(vec2 q) {
  vec3 a = fract(q.xyx * vec3(.1031,.103,.0973));
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}

vec3 glass(vec3 n, vec3 v) {
  // Diffused beams widen and lean toward the landing points on the dance floor.
  float drop = 1. - uv.y;
  vec2 x = (uv.x - swing * (.22 * drop)) / (.35 + drop);
  vec2 beam = exp(-x*x * 1.25) * exp(-drop * 1.55);
  vec3 light = primary * (.43 + 1.5 * beam.x) + secondary * (.43 + 1.5 * beam.y);
  float smoke = texture(haze, vec2(p.x + p.z, p.y) * .094).r;
  light *= (.57 + .72 * smoke) * (.68 + .32 * uv.y);
  light *= 1. - .36 * uv.x * uv.x;

  // Brushed steel mullions and five rows of smoked panes.
  vec2 pane = uv * vec2(1., 5.);
  vec2 edge = abs(fract(pane + .5) - .5);
  vec2 aa = max(fwidth(pane) * .5, vec2(.0001));
  vec2 clear = smoothstep(vec2(.037,.016) - aa, vec2(.037,.016) + aa, edge);
  float angle = 1. - abs(dot(n, v));
  vec3 sky = mix(vec3(.12,.15,.23), vec3(.43,.42,.55), angle*angle);
  vec3 reflection = sky * (.35 + .35 * drop + .11 * smoke);
  return mix(vec3(.027,.032,.047) + light * .07, reflection + light, clear.x * clear.y);
}

void main() {
  vec3 n = normalize(cross(dFdx(p), dFdy(p)));
  vec3 color;
  if (kind == 0 || kind == 3) {
    vec2 wall = vec2(p.x + p.z, p.y);
    float px = max(length(dFdx(p)), length(dFdy(p)));
    float grainScale = 1. / (1. + 20. * px);
    float stone = .93 + .1 * grain(floor(wall * vec2(1.2,.26))) + .24 * (grain(floor(wall * 80.)) - .5) * grainScale;
    vec3 sky = vec3(.55,.604,.76) * (.85 + .32 * n.y);
    vec3 sun = vec3(.32,.19,.12) * max(dot(n, normalize(vec3(-.84,.24,.43))), 0.);
    color = tint * stone * (sky + sun) * (.56 + .44 * smoothstep(0., 2., p.y));
    vec3 toLamp = p - vec3(entrance,3.4,.48);
    color += vec3(.42,.36,.25) * exp(-.17 * dot(toLamp,toLamp));
    if (kind == 3) {
      vec2 gap = max(abs(uv - vec2(0., .5)) - vec2(1., .5), 0.) * windowSize.xz;
      float spill = max(0., 1. - length(gap) / .95);
      color += (primary + secondary) * (.08 + .09 * uv.y) * spill * spill * stone;
    }
  } else if (kind == 1) {
    color = glass(n, normalize(eye - p));
  } else {
    color = vec3(.035,.04,.055) + (primary + secondary) * (.18 + .18 * uv.y);
  }
  pixel = vec4(mix(color, vec3(.55,.51,.58), smoothstep(58.,400.,length(eye-p))), 1.);
}
