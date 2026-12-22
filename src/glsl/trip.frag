#version 300 es
precision highp float;
in vec2 screen;
uniform sampler2D scene;
uniform sampler2D history;
uniform int kind;
uniform float age;
uniform float strength;
uniform float delta;
out vec4 pixel;

vec3 exposure(vec2 uv, vec2 p, vec2 scale, vec3 color, float edge) {
  // Let highlights curl outwards. Drift and decay are per second so a high
  // refresh rate doesn't shorten the trails or speed up the spiral.
  vec2 flow = p * .36 + vec2(-p.y, p.x) * (.24 * sin(age * .62 + dot(p, p)));
  vec2 drift = flow * scale * (.25 + .75 * edge);
  vec3 past = texture(history, uv - drift * delta).rgb;
  past = mix(past, past.gbr, min(1., delta * 2.4));
  float decay = exp(-delta * (3.2 + 11. * (1. - edge)) / max(.01, strength));
  vec3 rose = texture(scene, uv - drift * .12).rgb * vec3(1., .18, .65);
  vec3 mint = texture(scene, uv - drift * .25).rgb * vec3(.12, 1., .94);
  vec3 echo = max(max(rose, mint) - color, 0.) * edge * .62;
  return max(color + strength * echo, min(past * decay, color + strength));
}

vec3 liquid(vec2 uv, vec2 p, vec2 scale, float edge) {
  vec2 waves = sin(p.yx * 6. + vec2(.72, -.83) * age + sin(p * 4. - age * .43));
  waves += .45 * sin(p * 13. - p.yx * 5. + age * .91 + waves);
  vec2 drift = waves * scale * edge * .034 * strength;
  vec3 glass = texture(scene, uv + drift).rgb;
  glass.r = texture(scene, uv + drift * 1.28).r;
  glass.b = texture(scene, uv + drift * .72).b;
  return glass + vec3(.035, .10, .12) * edge * pow(.5 + .5 * sin(waves.x + waves.y + age * .52), 4.);
}

vec3 opal(vec2 uv, vec2 p, vec2 scale, vec3 color, float edge) {
  // Thin bands follow the light on surfaces, like oil on water.
  const vec3 luma = vec3(.299, .587, .114);
  vec2 offset = vec2(cos(age * .4), sin(age * .4)) * scale * .009;
  vec3 left = texture(scene, uv - offset).rgb, right = texture(scene, uv + offset).rgb;
  float light = dot(.6 * color + .2 * (left + right), luma);
  float phase = light * 13. + age * .65 + sin(p.x * 3. - age * .39) + cos(p.y * 3. + age * .57);
  vec3 tint = .5 + .5 * cos(phase + vec3(0., 2.094, 4.189));
  float rim = abs(dot(right - left, luma));
  return color + (.3 + .7 * edge) * ((tint - .45) * (.18 + .57 * light) + rim * tint * .55);
}

vec3 petals(vec2 p, vec2 scale, vec3 color, float edge) {
  const float sector = 1.047198;
  float radius = length(p);
  float angle = atan(p.y, p.x + 1e-6) + .13 * sin(age * .38 + radius * 2.);
  float fold = abs(mod(angle, sector) - sector * .5) + age * .12;
  vec2 petal = vec2(cos(fold), sin(fold)) * radius * (.86 + .07 * sin(age * .79));
  vec2 sampleUv = 1. - abs(mod(.5 + petal * scale, 2.) - 1.);
  vec3 reflection = texture(scene, sampleUv).rgb;
  return mix(color, reflection, .57 * edge) + .14 * edge * max(reflection - color, 0.);
}

void main() {
  vec2 uv = screen * .5 + .5;
  vec2 size = vec2(textureSize(scene, 0));
  vec2 scale = .5 * min(size.x, size.y) / size;
  vec2 p = (uv - .5) / scale;
  float edge = smoothstep(.16, 1.06, length(screen));
  vec4 source = texture(scene, uv);
  vec3 color;
  if (kind == 0) color = exposure(uv, p, scale, source.rgb, edge);
  else if (kind == 1) color = liquid(uv, p, scale, edge);
  else if (kind == 2) color = opal(uv, p, scale, source.rgb, edge);
  else color = petals(p, scale, source.rgb, edge);
  // The actual video plays behind transparent portions of the WebGL canvas.
  float amount = kind == 0 ? 1. : strength;
  pixel = vec4(mix(source.rgb, color, amount * source.a), source.a);
}
