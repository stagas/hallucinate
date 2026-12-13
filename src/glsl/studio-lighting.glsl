vec3 studioColor(vec3 color, vec3 normal) {
  float key = max(0.0, dot(normal, normalize(vec3(-0.5, 0.8, 0.9))));
  float rim = max(0.0, dot(normal, normalize(vec3(0.65, 0.35, -0.9))));
  return color * (0.61 + 0.52 * key + 0.26 * rim) + vec3(0.024, 0.028, 0.033) * (key + rim);
}

uniform bool inStudio;
uniform float time;
uniform bool steady;
uniform bool exteriorVisible;
uniform vec3 eye;
vec3 dancerColor(vec3 color, vec3 normal, vec3 world) {
  if (inStudio) return studioColor(color, normal);
  vec3 dir = eye - world;
  float d = length(dir);
  float edge = 1. - abs(dot(normal, dir / d));
  float blue = max(0., dot(normal, vec3(.87,.41,-.32)));
  float red = max(0., dot(normal, vec3(-.75,.65,.36)));
  float sweep = steady ? .5 : .5 + .5 * sin(world.z * .37 - time * 1.62 + world.x * .27);
  float ambient = mix(.76,.35,smoothstep(3.,16.,d));
  vec3 lights = vec3(.22,.38,1.) * blue * (.6 + sweep) + vec3(1.,.12,.32) * red * (1.6 - sweep);
  vec3 club = color * (vec3(ambient) + lights) + lights * (.06 + .24 * edge * edge) + vec3(.035,.008,.072);
  if (!exteriorVisible) return club;
  float outside = smoothstep(-.4,.6,max(world.z,max(abs(world.x)-18.93,-world.z-76.5)));
  vec3 outdoor = color * (vec3(.59,.64,.78) + vec3(.45,.27,.15)*red + .13*normal.y);
  return mix(club,outdoor + vec3(.07,.08,.105)*edge*edge,outside);
}
