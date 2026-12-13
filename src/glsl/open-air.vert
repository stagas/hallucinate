#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 paint;
layout(location = 2) in float fixture;
layout(location = 3) in float marker;
uniform mat4 viewProjection;
uniform vec4 stageFrame;
uniform float time;
uniform bool steady;
out vec3 p;
flat out vec3 tint;
flat out vec3 light;
flat out int kind;
#include "./strobe.glsl"

void main() {
  vec2 world = stageFrame.xy + mat2(stageFrame.z, -stageFrame.w, stageFrame.w, stageFrame.z) * position.xz;
  gl_Position = viewProjection * vec4(world.x, position.y, world.y, 1.);
  p = position;
  kind = int(marker);
  tint = paint;
  vec4 lamp = clubFixtureLight(fixture, time, steady);
  light = lamp.rgb * lamp.a;
}
