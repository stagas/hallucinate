#version 300 es
precision highp float;

in vec3 shade;
in vec3 worldPosition;
in vec3 fiberNormal;
out vec4 pixel;
#include "./studio-lighting.glsl"
void main() {
  pixel = vec4(dancerColor(shade, normalize(fiberNormal), worldPosition), 1.0);
}
