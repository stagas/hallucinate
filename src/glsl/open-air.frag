#version 300 es
precision highp float;
precision highp int;
in vec3 p;
flat in vec3 tint;
flat in vec3 light;
flat in int kind;
uniform sampler2D title;
uniform bool playing;
uniform float posterHeight;
uniform float time;
uniform bool steady;
uniform vec3 screen;
out vec4 pixel;
#include "./atmosphere.glsl"
#include "./marquee.glsl"

void main() {
  if (kind == 1) {
    vec2 uv = vec2(.5 + p.x / (screen.x * 2.), (screen.z - p.y) / (screen.z - screen.y));
    pixel = playing ? vec4(0.) : posterHeight > 0. ? texture(title, vec2(uv.x, .5 + (uv.y - .5) * posterHeight)) : marquee(uv, 16. / 9., steady ? 0. : time);
    return;
  }
  if (kind == 7) {
    float r = length((p.xy - tint.xy) / tint.z);
    pixel = vec4(light, .7 * exp(-6. * r) * (1.-smoothstep(.72, 1., r)));
    return;
  }
  vec3 color;
  if (kind == 3) {
    color = .09 + 1.4 * light;
  } else if (kind == 4) {
    vec2 dots = cos(p.xy * 125.);
    color = vec3(.061,.067,.088) * (.8 + .17 * dots.x * dots.y / (1. + 25. * fwidth(p.x)));
  } else if (kind == 5) {
    float r = length((p.xy - tint.xy) / tint.z);
    color = mix(.04 + 2. * light + .56 * length(light),vec3(.025), smoothstep(.55,.82,r));
  } else if (kind == 6) {
    float pulse = steady ? .65 : .64 + .36 * sin(p.y * 1.6 - time * 3. + p.x);
    color = .04 + light * pulse * (1.4 - .54 * step(.84,fract(p.y * 4.)));
  } else {
    vec3 n = normalize(cross(dFdx(p),dFdy(p)));
    color = skylight(tint) * (.52 + .41 * max(n.y,0.) + .27 * abs(n.x));
    color += vec3(.025,.02,.055) + vec3(.07,.012,.06) * max(0., n.y);
  }
  pixel = vec4(color,1.);
}
