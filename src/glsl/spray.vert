#version 300 es
precision highp float;
layout(location=0) in vec4 launch;
layout(location=1) in vec4 velocity;
layout(location=2) in vec4 variation;
uniform mat4 viewProjection;
uniform vec2 projection;
uniform float time;
uniform bool foam;
out vec2 uv;
flat out float seed;
flat out vec3 tint;

void main() {
  float t = time - launch.w;
  float life = variation.x - t;
  if (life <= 0.) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  seed = variation.y;
  vec3 p = launch.xyz;
  float r = velocity.w;
  tint = vec3(1.);
  if (foam) {
    float floorY = variation.z + r;
    float vy = velocity.y;
    float land = (vy + sqrt(vy * vy + 19. * max(0., p.y - floorY))) / 9.5;
    float air = min(t, land);
    float slide = (1. - exp(-7. * (t - air))) / 7.;
    p.xz += velocity.xz * min(air + slide, variation.w);
    p.y += air * (vy - 4.75 * air);
    r *= min(1., life / 1.6);
    p.y = max(floorY, p.y) + (r - velocity.w);
    r *= 1.26 * (.18 + .82 * smoothstep(0., .12, t));
  } else {
    float phase = seed * 6.2831853;
    float a = phase + t * (1.25 + 1.45 * fract(seed * 19.));
    p.xz += velocity.xz * (variation.w * (1. - exp(-t / variation.w)));
    p.xz += .19 * (vec2(cos(a), sin(a)) - vec2(cos(phase), sin(phase)));
    p.y += t * (velocity.y + .016 * t);
    r *= (.28 + .72 * smoothstep(0., .14, t)) * smoothstep(0., .085, life);
    tint = .68 + .32 * cos(phase + t * .9 + vec3(0., 2.0944, 4.1888));
  }
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  gl_Position = viewProjection * vec4(p, 1.);
  // Fade out of the near field before a passing bubble fills the screen.
  gl_Position.xy += uv * projection * r * smoothstep(.12, .55, gl_Position.w);
}
