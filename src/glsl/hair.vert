#version 300 es
precision highp float;

layout(location = 0) in vec3 localPosition;
layout(location = 1) in vec3 instanceCenter;
layout(location = 2) in vec3 instanceSide;
layout(location = 3) in vec3 instanceUp;
layout(location = 4) in vec3 instanceForward;
layout(location = 5) in vec3 instanceColor;
layout(location = 6) in vec4 localShading;
layout(location = 7) in vec3 instanceTipColor;

uniform mat4 viewProjection;

flat out vec3 shade;
flat out vec3 fiberNormal;
out vec3 worldPosition;


void main() {
  vec3 position = instanceCenter
    + instanceSide * localPosition.x
    + instanceUp * localPosition.y
    + instanceForward * localPosition.z;
  gl_Position = viewProjection * vec4(position, 1.0);
  worldPosition = position;
  vec3 dye = localShading.w < 0.0 ? instanceTipColor : instanceColor;
  shade = dye * abs(localShading.w);
  fiberNormal = instanceSide * localShading.x + instanceUp * localShading.y + instanceForward * localShading.z;
}
