#version 300 es
precision highp float;
precision highp int;

layout(location = 0) in vec4 attribute0;
layout(location = 1) in vec4 attribute1;
layout(location = 2) in vec4 attribute2;
layout(location = 3) in vec3 attribute3;
layout(location = 4) in vec4 attribute4;
layout(location = 5) in vec4 attribute5;
layout(location = 6) in vec3 attribute6;

uniform highp int effectMode;
uniform mat4 viewProjection;
uniform float time;
uniform bool steady;
uniform vec3 cameraRight;
uniform vec3 cameraUp;
uniform float beamFloor;
uniform vec3 beamEye;
// Each mode uses the components it writes, with a separate flat channel for instance data.
out vec4 effectData;
out vec3 effectVector;
flat out vec4 effectFlat;
flat out float planeDistance;
#include "./strobe.glsl"

void berghainBeams() {
  vec4 local = attribute0, paint = attribute1;
  vec3 instanceTop = attribute2.xyz, instanceHit = attribute3;
  vec3 instanceBeamRadius = attribute4.xyz, instanceMeta = attribute6;
  float pool = step(0.5, local.w);
  vec3 beamTop = instanceTop + vec3(local.x * instanceBeamRadius.x, 0.0, local.y * instanceBeamRadius.x);
  vec3 beamBottom = instanceHit + vec3(local.x * instanceBeamRadius.y, 0.0, local.y * instanceBeamRadius.z);
  vec3 beamPosition = mix(beamTop, beamBottom, local.z);
  vec3 poolPosition = instanceHit + vec3(local.x * instanceBeamRadius.y, 0.025, local.y * instanceBeamRadius.z);
  vec3 position = mix(beamPosition, poolPosition, pool);
  float poolStrength = (instanceMeta.x < 0.0 || effectMode == 2) ? 1.0 - smoothstep(0.03, 0.25, instanceHit.y - beamFloor) : 1.0;
  float poolGlow = instanceMeta.x < 0.0 ? instanceMeta.y * 0.48 : 0.48;
  float glow = mix(instanceMeta.y, poolGlow * poolStrength, pool) * paint.z;
  gl_Position = viewProjection * vec4(position, 1.0);
  // Fixture color and intensity are uniform over a beam.
  float strobeId = instanceMeta.x;
  vec4 light = clubFixtureLight(strobeId, time, steady);
  vec3 color = light.rgb;
  float strobe = light.a;
  bool laser = strobeId < 0.0;
  if (laser) {
    color = strobeId == -4.0 ? vec3(0.05, 1.0, 0.17) : clubFixtureColor(-strobeId);
    strobe = 0.86 + 0.14 * sin(time * 6.0);
  }
  // These factors are constant over the entire cone or floor pool. A dark
  // strobe and a pool suspended in the sky contribute zero to both blend channels.
  if (strobe == 0.0 || (pool > 0.5 && poolStrength == 0.0)) {
    gl_Position = vec4(2.,2.,2.,1.);
    return;
  }
  if (paint.w < 0.5 && laser) strobe *= 0.55;
  // The numerator of |dot(N, eye - position)| is constant over a triangle.
  // Each pair shares a diagonal, but has distinct top and bottom tangents.
  if (!laser && pool < 0.5) {
    vec2 a = attribute5.xy, b = attribute5.zw;
    vec2 edge = (b-a) * (gl_VertexID % 6 < 3 ? instanceBeamRadius.xx : instanceBeamRadius.yz);
    vec3 start = instanceTop + vec3(a.x, 0., a.y) * instanceBeamRadius.x;
    vec3 end = instanceHit + vec3(b.x * instanceBeamRadius.y, 0., b.y * instanceBeamRadius.z);
    vec3 normal = normalize(cross(vec3(edge.x, 0., edge.y), end-start));
    planeDistance = abs(dot(normal, beamEye-start));
  }
  effectData = vec4(paint.xy, glow * instanceMeta.z * strobe, paint.w);
  effectVector = position;
  effectFlat = vec4(strobeId, color);
}

void berghainSmoke() {
  vec3 center = attribute0.xyz, offset = attribute1.xyz;
  float seed = attribute3.x;
  vec2 pattern = attribute4.xy;
  // Keep the large transparent billboards away from the near plane.
  vec3 delta = center - beamEye;
  float fadeIn = smoothstep(25., 81., dot(delta,delta));
  if (fadeIn == 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }
  float cycle = fract(time * 0.018 + seed * 0.137 + center.y * 0.19);
  float fade = smoothstep(0.0, 0.18, cycle) * (1.0 - smoothstep(0.78, 1.0, cycle));
  vec2 drift = vec2(sin(seed * 2.41), cos(seed * 3.17));
  vec3 place = center;

  place.y += pow(cycle, 1.45) * 5.2;
  place.x += drift.x * (cycle - 0.5) * 1.45 + sin(time * 0.11 + seed * 6.1) * 0.22;
  place.z += drift.y * (cycle - 0.5) * 1.9 + cos(time * 0.09 + seed * 4.7) * 0.28;

  vec3 position = place + cameraRight * offset.x + cameraUp * offset.y;

  gl_Position = viewProjection * vec4(position, 1.0);
  effectData = vec4(pattern + vec2(seed * 0.071 + time * 0.012, time * 0.026), pattern);
  effectVector = vec3(offset.z * fade * fadeIn, 0.0, 0.0);
  effectFlat = vec4(seed, 0.0, 0.0, 0.0);
}
void main() { if (effectMode != 1) berghainBeams(); else berghainSmoke(); }
