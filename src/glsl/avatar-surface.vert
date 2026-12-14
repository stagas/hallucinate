#version 300 es
precision highp float;
invariant gl_Position;

layout(location = 0) in vec3 position;
layout(location = 1) in vec3 colorOrBoxShade;
layout(location = 2) in vec3 glowOrBoxStart;
layout(location = 3) in vec3 materialOrBoxEnd;
layout(location = 4) in vec3 uvOrBoxSide;
layout(location = 5) in vec3 heightOrBoxUp;
layout(location = 6) in vec3 boxColor;
layout(location = 7) in float boxGlow;
layout(location = 8) in float boxMaterial;


uniform mat4 viewProjection;
uniform vec3 worldEye;
uniform vec3 dancerOffset;
uniform highp int avatarSurfaceMode;
out vec3 baseColor;
out vec2 patternUv;
out float floorHeight;
out vec3 worldPosition;
out vec3 normalPosition;
flat out float light;
flat out float material;

#include "./garment-position.glsl"

void main() {
  vec3 point = position;
  if (avatarSurfaceMode == 1) {
    normalPosition = (materialOrBoxEnd - glowOrBoxStart) * position.z + uvOrBoxSide * position.x + heightOrBoxUp * position.y;
    point = glowOrBoxStart + normalPosition;
    baseColor = boxColor * colorOrBoxShade.x;
    light = boxGlow;
    material = boxMaterial;
    patternUv = vec2(0.0);
    floorHeight = 0.0;
  } else {
    baseColor = colorOrBoxShade;
    light = glowOrBoxStart.x;
    material = materialOrBoxEnd.x;
    patternUv = uvOrBoxSide.xy;
    floorHeight = heightOrBoxUp.x;
    // A single-component CPU attribute leaves y at zero. Positive IDs
    // identify garment sections and negative IDs address loose vertices.
    int id = int(heightOrBoxUp.y);
    if (id > 0) point = garmentPosition(point, id, floorHeight);
    else if (id < 0) {
      vec4 live = garmentTexel(-1 - id);
      point = live.xyz;
      if (live.w > 0.) {
        vec4 paint = garmentTexel(int(live.w)), surface = garmentTexel(int(live.w) + 1);
        baseColor = paint.rgb;
        light = paint.w;
        material = surface.x;
        patternUv = surface.yz;
        floorHeight = surface.w;
      }
    }
    point += dancerOffset;
    normalPosition = avatarSurfaceMode >= 2 ? point : point - worldEye;
  }
  worldPosition = point;
  gl_Position = viewProjection * vec4(point, 1.0);
}
