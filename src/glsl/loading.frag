#version 300 es
precision highp float;
in vec2 screen;
uniform sampler2D title;
uniform float time;
uniform float aspect;
out vec4 pixel;
#include "./marquee.glsl"

void main() {
  vec2 uv = .5 + screen * vec2(.5, -.5);
  vec2 q = (uv - .5) * vec2(aspect, 1.);
  vec2 lettering = q / min(vec2(aspect, aspect * 9./16.), vec2(16./9., 1.));
  pixel = partyMarquee(uv, q, clamp(.5 + lettering, 0., 1.));
}
