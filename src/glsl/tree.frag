#version 300 es
precision highp float;
precision highp int;
uniform sampler2D foliage;
uniform sampler2D bark;
in vec3 color;
in vec2 uv;
in float height;
flat in int kind;
out vec4 pixel;

void main() {
  if(height < 0.) discard;
  vec3 c = color;
  if(kind == 1){
    vec4 leaf = texture(foliage,uv);
    if(leaf.a < .34) discard;
    c *= leaf.r / leaf.a;
  } else if(kind == 8) {
    float twist = cos(18.84956*(uv.x+uv.y*8.));
    c *= .86+.17*twist;
  } else if(kind == 9) {
    vec2 p = uv * vec2(.65,7.);
    p.y += .18*texture(bark,p*.22).r;
    c *= .68+.47*texture(bark,p).r;
  } else if (kind == 0) {
    vec2 p = uv * vec2(1.23,.175);
    float warp = texture(bark,p*vec2(.17,.61)).r;
    p.x += .39*warp + .105*texture(bark,uv*vec2(.31,.41)).r;
    float ridge = texture(bark,p).r;
    float cracks = texture(bark,p*vec2(4.5,2.1)).r;
    float fine = texture(bark,uv*vec2(4.7,1.4)).r;
    c *= (.22 + .86*smoothstep(.43,.88,ridge)) * (.34+.73*smoothstep(.38,.75,cracks)) * (.49+.89*fine);
    c *= .38+.62*smoothstep(0.,.78,height);
  }
  pixel = vec4(c,1.);
}
