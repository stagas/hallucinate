#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 position;
layout(location=1) in vec3 paint;
layout(location=2) in float radius;
layout(location=3) in float marker;
layout(location=4) in vec2 coords;
layout(location=5) in float level;
uniform mat4 viewProjection;
uniform float time;
uniform vec3 stallState[4];
uniform float elapsed;
uniform bool steady;
uniform vec3 origin;
uniform vec2 rotation;
uniform vec3 right;
uniform vec3 up;
out vec3 p;
out vec2 uv;
flat out vec3 tint;
flat out int kind;
#include "./strobe.glsl"
void main(){
  kind=int(marker);
  p=position;
  uv=coords;
  tint=paint;
  if(level<0.){
    vec2 turn=stallState[int(-level)-1].xy;
    p.xz=coords+mat2(turn.x,turn.y,-turn.y,turn.x)*(p.xz-coords);
  }
  if(kind==25){
    if(stallState[int(level)].z>.5)tint=vec3(.95,.015,.04);
    kind=6;
    gl_Position=viewProjection*vec4(origin+p,1.);
    return;
  }
  if(kind==24)p.y+=.006*uv.y*sin(uv.x*3.-elapsed*10.);
  if((kind==6 || kind==12) && level>0.){
    tint=clubFixtureColor(level)*(kind==12 ? 1.65 : 1.);
  }
  if(kind==17){
    // Rotate the sampling planes with the camera, keeping the fire field in world space.
    p+=1.09*(radius*(coords.x*right+coords.y*up)+level*cross(right,up));
    gl_Position=viewProjection*vec4(origin+p,1.);
    return;
  }
  float sparkSize=0.;
  if(kind==18){
    float age=fract(time*paint.y+paint.x);
    float phase=paint.x*37.;
    p.y+=paint.z*age;
    p.xz+=age*(vec2(.36,.03)+.24*vec2(sin(phase+age*7.),cos(phase-age*5.)));
    float fade=smoothstep(0.,.16,age)*(1.-smoothstep(.52,1.,age));
    tint=vec3(1.7,.45+.6*(1.-age),.072)*fade;
    sparkSize=steady ? 0. : radius*fade;
  }
  vec3 world=p;
  world.xz=mat2(rotation.x,-rotation.y,rotation.y,rotation.x)*p.xz;
  world+=origin;
  if(kind==12) world+=radius*(coords.x*right+coords.y*up);
  if(kind==18) world+=sparkSize*(uv.x*right+1.85*uv.y*up);
  gl_Position=viewProjection*vec4(world,1.);
}
