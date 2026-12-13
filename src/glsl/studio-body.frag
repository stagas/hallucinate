#version 300 es
precision highp float;

in vec3 baseColor;
in vec2 patternUv;
in float floorHeight;
in vec3 worldPosition;
flat in float light;
flat in float material;
out vec4 pixel;
#include "./avatar-artwork.glsl"
#include "./studio-lighting.glsl"
void main() {
  vec3 normal = normalize(cross(dFdx(worldPosition), dFdy(worldPosition)));
  vec3 color = avatarPrintedColor(baseColor, material, patternUv, floorHeight);
  pixel = vec4(material == CITY_CONST_AVATAR_JETPACK ? color * (1.0 + light * 2.2) : dancerColor(color, normal, worldPosition), 1.0);
}
