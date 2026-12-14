#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 texcoord;
uniform mat4 viewProjection;
uniform vec4 frame;
uniform float height;
out vec2 uv;
out vec3 light;

void main() {
  vec3 p = position * height;
  vec2 world = frame.xy + mat2(frame.z, -frame.w, frame.w, frame.z) * p.xz;
  gl_Position = viewProjection * vec4(world.x, p.y, world.y, 1.);
  uv = texcoord;

  // Warm light from the lawn, cool fill from the evening sky.
  vec3 lamp = vec3(-.5, .15, 1.55) - position * 2.9;
  float uplight = max(dot(normal, normalize(lamp)), 0.) / (1. + .17 * dot(lamp, lamp));
  float sky = .5 + .5 * normal.y;
  float rim = max(dot(normal, vec3(.79, .35, -.5)), 0.);
  light = vec3(.25, .21, .29) + vec3(.37, .44, .68) * sky
        + vec3(1.46, 1.02, .54) * uplight + vec3(.39, .16, .55) * rim;
  light *= .46 + .54 * smoothstep(0., .22, position.y * 2.9);
}
