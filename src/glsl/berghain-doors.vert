#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 color;
uniform mat4 viewProjection;
uniform vec3 hinge;
uniform vec2 hallRight;
uniform vec2 swing;
out vec3 shade;
void main() {
  vec2 local = mat2(swing.x, swing.y, -swing.y, swing.x) * position.xz;
  vec2 world = mat2(hallRight.x, hallRight.y, -hallRight.y, hallRight.x) * local;
  gl_Position = viewProjection * vec4(hinge + vec3(world.x, position.y, world.y), 1.0);
  gl_PointSize = clamp(420.0 / max(gl_Position.w, 1.0), 7.0, 36.0);
  shade = color;
}
