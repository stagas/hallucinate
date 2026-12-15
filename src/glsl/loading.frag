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
  pixel = marquee(uv, aspect, time);
}
