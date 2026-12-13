#version 300 es
precision highp float;
precision highp int;
in vec3 p;
flat in vec3 tint;
flat in vec3 light;
flat in int kind;
uniform sampler2D title;
uniform bool playing;
uniform float time;
uniform bool steady;
uniform vec3 screen;
out vec4 pixel;
#include "./marquee.glsl"
#include "./strobe.glsl"

void main() {
  if (kind == 1) {
    vec2 uv = vec2(.5 + p.x / (screen.x * 2.), (screen.z - p.y) / (screen.z - screen.y));
    pixel = playing ? vec4(0.) : partyMarquee(uv, (uv - .5) * vec2(1.778, 1.), uv);
    return;
  }
  if (kind == 7) {
    float r = length((p.xy - tint.xy) / tint.z);
    pixel = vec4(light, .7 * exp(-6. * r) * (1.-smoothstep(.72, 1., r)));
    return;
  }
  vec3 n = normalize(cross(dFdx(p),dFdy(p)));
  vec3 color = tint * (.52 + .41 * max(n.y,0.) + .27 * abs(n.x));
  if (kind == 2) {
    // Flush tiled dance floor and broad pools of reflected light.
    vec2 tile = abs(fract(p.xz * .5) - .5);
    float joint = smoothstep(.485, .5, max(tile.x,tile.y));
    float sweep = steady ? 0. : sin(time * 1.12) * 5.;
    vec2 gap = vec2(p.x - sweep,p.z - 10.);
    vec4 left = clubFixtureLight(2.,time,steady), right = clubFixtureLight(3.,time,steady);
    vec3 wash = mix(left.rgb * left.a, right.rgb * right.a, smoothstep(-10.,10.,gap.x));
    float pool = exp(-.005 * dot(gap,gap));
    color = (vec3(.113,.114,.154) + wash * (.06 + .36 * pool)) * (1. - .24 * joint);
    float radius = length(p.xz - vec2(0.,15.));
    float band = abs(radius - 15.8);
    color += (.035 + wash * .38) * (1. - smoothstep(.03,.04 + fwidth(radius),band));
  } else if (kind == 3) {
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
    color += vec3(.025,.02,.055) + vec3(.07,.012,.06) * max(0., n.y);
  }
  pixel = vec4(color,1.);
}
