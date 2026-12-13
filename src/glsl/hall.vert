#version 300 es
precision highp float;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 paint;
layout(location = 2) in float glow;
layout(location = 3) in float marker;
uniform mat4 viewProjection;
out vec3 p;
flat out vec4 surface;
flat out int kind;
void main(){
  surface = vec4(paint, glow);
  kind = int(marker);
  p = position;
  gl_Position = viewProjection * vec4(position, 1.);
}
