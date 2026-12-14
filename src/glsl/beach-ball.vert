#version 300 es
precision highp float;
layout(location=0) in vec4 point;
uniform mat4 viewProjection;
uniform vec4 centres[3], spins[3];
uniform float radius;
uniform vec3 eye;
out vec3 normal, toEye;
out vec2 panel;
flat out int style;

void main() {
  vec4 centre = centres[gl_InstanceID], spin = spins[gl_InstanceID];
  normal = point.xyz + 2. * cross(spin.yzw, cross(spin.yzw, point.xyz) + spin.x * point.xyz);
  vec3 world = centre.xyz + normal * radius;
  toEye = eye - world;
  panel = vec2(point.w, point.y);
  style = int(centre.w);
  gl_Position = viewProjection * vec4(world, 1.);
}
