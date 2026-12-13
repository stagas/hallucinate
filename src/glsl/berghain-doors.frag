#version 300 es
precision mediump float;
in vec3 shade;
uniform float light;
uniform float glow;
out vec4 pixel;
void main() {
  if (glow > 0.0) {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float halo = 0.40 * pow(max(0.0, 1.0 - r), 2.0);
    float core = 1.0 - smoothstep(0.08, 0.36, r);
    pixel = vec4(shade, min(1.0, core + halo) * glow);
  } else pixel = vec4(shade * light, 1.0);
}
