#version 300 es
precision highp float;
uniform bool foam;
in vec2 uv;
flat in float seed;
flat in vec3 tint;
out vec4 color;

float lens(vec2 p, float radius) {
  return radius * radius - dot(p, p);
}

void main() {
  float d = dot(uv, uv);
  if (d > 1.) discard;
  if (foam) {
    // A clump of suds with a cool shadow under the little satellite beads.
    float side = seed < .5 ? -1. : 1.;
    vec2 p = vec2(uv.x * side, uv.y);
    float cap = .53 - d;
    float a = lens(p - vec2(.52, .23), .39);
    float b = lens(p + vec2(.42, .38), .36);
    float c = lens(p - vec2(-.26, .63), .24);
    float h = max(max(cap, a), max(b, c));
    if (h < 0.) discard;
    float light = clamp(.36 + .58 * sqrt(h) + .4 * p.y - .16 * uv.x, 0., 1.);
    vec3 pearl = mix(vec3(.42, .48, .73), vec3(.94, .98, 1.), light);
    float beads = max(max(a, b), c);
    pearl += .085 * smoothstep(.0, .08, beads) + .04 * seed;
    color = vec4(pearl, 1.);
  } else {
    float z = sqrt(max(0., 1. - d));
    float edge = 1. - z;
    vec3 film = .52 + .48 * cos(7. * z + 2. * uv.y + uv.x + 6.28 * seed + vec3(0., 2.0944, 4.1888));
    float rim = smoothstep(.59, .95, d);
    float shine = smoothstep(.74, .94, dot(uv, vec2(-.56, .83)) + .15 * z);
    float glint = smoothstep(-.018, .008, lens(uv - vec2(-.38, .52), .13));
    float bounce = smoothstep(.51, .85, dot(uv, vec2(.5, -.8))) * (1. - rim);
    vec3 rgb = mix(tint, film, .76) + .16 * edge + vec3(.12, .34, .48) * bounce;
    float band = (1. - smoothstep(.015, .105, abs(d - .56))) * smoothstep(.15, .68, -uv.y);
    float reflection = max(max(shine, glint), .68 * band);
    color = vec4(mix(rgb, vec3(1.), reflection), min(1., .29 + .23 * edge + .44 * rim + .43 * bounce + .91 * reflection));
  }
}
