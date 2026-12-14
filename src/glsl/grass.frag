#version 300 es
precision mediump float;
in vec3 color;
out vec4 pixel;
void main() {
  pixel = vec4(color,1.);
}
