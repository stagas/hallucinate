#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 paint;
layout(location = 2) in float center;
layout(location = 3) in float marker;
layout(location = 4) in vec2 lightIds;
layout(location = 5) in float blendWeight;

uniform mat4 viewProjection;
uniform vec3 fixtures[60];
uniform float time;
uniform bool steady;
uniform vec3 windowSize;
out vec3 p;
out vec2 uv;
flat out int kind;
flat out vec3 tint;
flat out vec3 primary;
flat out vec3 secondary;
flat out vec2 swing;
#include "./strobe.glsl"

vec3 windowLight(float id, bool endWall, out float offset) {
  vec3 fixture = steady ? vec3(0., 0., 1.) : fixtures[int(id) - 1];
  vec4 light = clubFixtureLight(id, time, steady);
  offset = endWall ? fixture.x : fixture.y;
  return light.rgb * (light.a * fixture.z);
}

void main() {
  p = position;
  gl_Position = viewProjection * vec4(position, 1.);
  kind = int(abs(marker));
  tint = paint;
  if (kind == 0) return;

  bool endWall = marker > 0.;
  uv = vec2(((endWall ? p.x : p.z) - center) / windowSize.x, (p.y - windowSize.y) / windowSize.z);
  primary = windowLight(lightIds.x, endWall, swing.x) * (1. - blendWeight);
  secondary = windowLight(lightIds.y, endWall, swing.y) * blendWeight;
}
