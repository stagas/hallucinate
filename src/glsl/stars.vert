#version 300 es
precision highp float;
layout(location=0) in vec4 star;
layout(location=1) in vec3 tint;
uniform mat4 viewProjection;
uniform float time;
uniform float pixelRatio;
out vec3 light;
out float brightness;
#include "./atmosphere.glsl"

void main() {
  // Project a direction so walking never moves the stars relative to the moon.
  vec4 clip = viewProjection * vec4(star.xyz, 0.);
  gl_Position = vec4(clip.xy, 0., clip.w);
  brightness = star.w;
  float pulse = sin(float(gl_VertexID) * 2.4 + time * (1.1 + 1.7 * star.y));
  float fade = smoothstep(.035, .12, distance(star.xyz, moonDirection));
  light = tint * fade * (.57 + .85 * brightness) * (1. + .16 * pulse);
  gl_PointSize = (3. + 3. * brightness + 12. * brightness * brightness * brightness) * pixelRatio;
}
