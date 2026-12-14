#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 position;
layout(location=1) in vec3 weights;
layout(location=2) in vec4 detail;
uniform mat4 viewProjection;
uniform vec3 swingPivot;
uniform vec2 swingForward;
uniform vec2 swingRotation;
out vec3 color;
out vec2 uv;
out float height;
flat out int kind;
#include "./tree-lights.glsl"

void main() {
  kind = int(detail.w);
  uv = detail.xy;
  if (kind >= 7) {
    vec2 r = detail.z > .5 ? swingRotation : vec2(1.,0.);
    vec2 yz = mat2(r.x,-r.y,r.y,r.x) * position.yz;
    vec3 point = swingPivot;
    point.xz += position.x * vec2(swingForward.y,-swingForward.x) + yz.y * swingForward;
    point.y += yz.x;
    height = point.y;
    color = weights;
    gl_Position = viewProjection * vec4(point,1.);
    return;
  }
  height = position.y;
  vec3 world = position + vec3(treeOrigin.x,0.,treeOrigin.y);
  gl_Position = viewProjection * vec4(world,1.);
  if(kind >= 2) {
    color = kind == 2 ? vec3(.047,.05,.07) : .42 + 1.65 * uplightColor(kind-3);
    return;
  }
  bool leaf = kind == 1;
  vec3 lit = leaf ? vec3(.027,.059,.068) : vec3(.059,.047,.065);
  color = lit * detail.z + uplightColor(0) * weights.x + uplightColor(1) * weights.y + uplightColor(2) * weights.z;
}
