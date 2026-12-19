#version 300 es
precision highp float;
precision highp int;
in vec3 p;
flat in vec4 surface;
flat in int kind;
uniform sampler2D title;
uniform sampler2D menu;
uniform float menuSize;
uniform bool playing;
uniform float posterHeight;
uniform vec3 eye;
uniform vec3 screen;
uniform float time;
uniform bool steady;
out vec4 pixel;
#include "./strobe.glsl"
#include "./mirror.glsl"
#include "./marquee.glsl"

void main() {
  vec3 n = normalize(cross(dFdx(p), dFdy(p)));
  vec3 e = eye - p;
  float dist = length(e);
  float sweep = steady ? 0. : sin(p.z * .37 - time * 1.62 + p.x * .27);
  vec3 light = mix(vec3(.84,.08,.28), vec3(.11,.23,1.), sweep * .45 + .5);
  vec3 tint = surface.rgb;
  if (kind == 5) {
    vec2 cell = vec2(mod(tint.z,6.),floor(tint.z/6.));
    vec2 uv = .5 + (tint.xy - p.xy) / menuSize;
    vec4 icon = texture(menu,(cell + uv)/vec2(6.,4.));
    if (icon.a < .375) discard;
    // Let the red strip catch the base of each drink.
    pixel = vec4(mix(icon.rgb, clubRed, .23 * smoothstep(.70, .94, uv.y)), 1.);
    return;
  }
  if (kind == 2) {
    // Let the projected YouTube iframe show through the stage, keeping
    // scene depth for avatars, smoke and lights in front of it.
    if (playing) { pixel = vec4(0.); return; }
    vec2 uv = vec2(p.x / (screen.x * 2.) + .5, (screen.z - p.y) / (screen.z - screen.y));
    pixel = posterHeight > 0. ? texture(title, vec2(uv.x, .5 + (uv.y - .5) * posterHeight)) : marquee(uv, 16. / 9., steady ? 0. : time);
    return;
  }
  float faced = .42 + .36 * abs(n.y) + .29 * abs(n.x);
  float edge = smoothstep(13.,19., abs(p.x));
  vec3 color = tint * (vec3(.10,.09,.19) + light * .51) * faced;
  vec3 haze = vec3(.12,.053,.18);
  if (kind == 1) {
    vec2 tile = abs(fract(p.xz * .46) - .5);
    float seam = smoothstep(.485, .497, max(tile.x,tile.y));
    float wet = .58 + .28 * sin(p.x * 3. + .53 * cos(p.z * 8.)) + .14 * sin(47. * p.z);
    float band = abs(sin(p.x * .46 + .25 * cos(time + p.z * .2)));
    color += light * (.08 + .22 * wet * band * band);
    color += vec3(.4,.014,.028) * (edge + smoothstep(63.,68., -p.z));
    // Darken the floor all the way to the back wall, keeping the spots bright.
    const float floorGain = .44;
    haze *= floorGain;
    color *= floorGain * (1. - .32 * seam) * (1. - .42 * abs(e.y) / dist);
  } else if (kind == 3) {
    pixel = vec4(clubMirrorColor(p, eye), 1.);
    return;
  } else if (kind == 4) {
    color = light * 3.;
  } else {
    float red = 1. / (1. + 1.5 * abs(p.y-3.) + abs(mod(-p.z-1.9,7.2)-3.6));
    color += clubRed * edge * red * .86;
    color += tint * surface.a * (1.7 + .25 * sweep);
  }
  color += vec3(.88,.94,1.) * clubMirrorReflection(p);
  pixel = vec4(mix(color, haze, smoothstep(18.,84.,dist)*.64), 1.);
}
