#version 300 es
precision highp float;
in vec3 light;
in float brightness;
out vec4 pixel;

void main() {
  vec2 p = abs(gl_PointCoord * 2. - 1.);
  float r2 = dot(p,p);
  float core = exp2(-r2 * (4. + 41. * brightness * brightness));
  float glow = brightness * .27 * exp2(-5. * r2);
  // Only the brightest stars resolve into four fine rays.
  float rays = smoothstep(.65, 1., brightness) * max(0., 1. - 11. * min(p.x, p.y) - r2);
  pixel = vec4(light * (core + glow + .35 * rays), 0.);
}
