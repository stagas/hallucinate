#version 300 es
precision highp float;
layout(location=0) in vec4 point;
uniform mat4 viewProjection;
out vec3 world;
out float offshore;

void main() {
  world = point.xyz;
  offshore = point.w;
  gl_Position = viewProjection * vec4(world, 1.);
}
