#version 300 es
precision highp float;
in vec2 screen;
out vec4 pixel;
#include "./city-sky-color.glsl"
void main() { drawSky(); }
