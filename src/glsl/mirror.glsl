// Berghain mirror ball in hall coordinates. The fourth component is the radius.
uniform vec4 mirror;
vec3 clubMirrorFacet(vec3 direction, out vec2 tile) {
  const float pi = 3.14159265;
  float spin = steady ? 0.0 : time * (2.0 * pi / 12.0);
  vec2 uv = vec2((atan(direction.z, direction.x) - spin) / (2.0 * pi), acos(clamp(direction.y, -1.0, 1.0)) / pi);
  vec2 grid = uv * vec2(36.0, 18.0);
  tile = fract(grid);
  vec2 angles = (floor(grid) + 0.5) * vec2(2.0 * pi / 36.0, pi / 18.0) + vec2(spin, 0.0);
  return vec3(cos(angles.x) * sin(angles.y), cos(angles.y), sin(angles.x) * sin(angles.y));
}
vec3 clubMirrorSource() {
  return normalize(vec3(-0.45, 0.32, -1.0));
}
vec3 clubMirrorColor(vec3 point, vec3 eye) {
  vec3 radial = normalize(point - mirror.xyz);
  vec2 tile;
  vec3 facet = clubMirrorFacet(radial, tile);
  vec3 view = normalize(eye - point);
  float glint = pow(max(0.0, dot(reflect(-clubMirrorSource(), facet), view)), 150.0);
  vec3 fill = normalize(vec3(0.48, 0.24, 1.0));
  float fillGlint = pow(max(0.0, dot(reflect(-fill, facet), view)), 95.0);
  float seams = smoothstep(0.025, 0.085, min(min(tile.x, 1.0 - tile.x), min(tile.y, 1.0 - tile.y)));
  float steel = 0.10 + 0.31 * max(0.0, dot(facet, clubMirrorSource())) + 0.16 * max(0.0, dot(facet, fill));
  return (vec3(0.72, 0.83, 1.0) * steel + vec3(glint * 2.6 + fillGlint * 1.6)) * mix(0.22, 1.0, seams);
}
float clubMirrorReflection(vec3 local) {
  vec3 delta = local - mirror.xyz;
  float range = length(delta);
  if (range < 1.2) return 0.0;
  vec3 outgoing = delta / range;
  vec3 source = clubMirrorSource();
  vec2 tile;
  vec3 facet = clubMirrorFacet(normalize(source + outgoing + vec3(0.00001)), tile);
  vec3 fromTile = normalize(delta - facet * mirror.w);
  vec3 error = reflect(-source, facet) - fromTile;
  float width = 0.018 + 0.13 / range;
  float spot = 1.0 - smoothstep(width * 0.22, width, length(error));
  return spot * smoothstep(0.08, 0.32, dot(source, facet)) * (0.75 / (1.0 + range * 0.025));
}
