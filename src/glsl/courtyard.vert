#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 position;
layout(location=1) in vec3 paint;
layout(location=2) in float radius;
layout(location=3) in float marker;
layout(location=4) in vec2 coords;
uniform mat4 viewProjection;
uniform vec3 origin;
uniform vec2 rotation;
uniform vec3 right;
uniform vec3 up;
out vec3 p;
out vec2 uv;
flat out vec3 tint;
flat out int kind;
void main(){
  kind=int(marker);
  p=position;
  uv=coords;
  tint=paint;
  vec3 world=position;
  world.xz=mat2(rotation.x,-rotation.y,rotation.y,rotation.x)*position.xz;
  world+=origin;
  if (kind==12) world+=radius*(coords.x*right+coords.y*up);
  gl_Position=viewProjection*vec4(world,1.);
}
