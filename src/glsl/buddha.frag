#version 300 es
precision highp float;
in vec2 uv;
in vec3 light;
uniform sampler2D surface;
out vec4 pixel;

void main() {
  pixel = vec4(texture(surface, uv).rgb * light, 1.);
}
