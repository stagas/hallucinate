// World XZ and the current intensity of the fire.
uniform vec3 fireLamp;
vec3 fireLight(vec3 local, vec3 normal) {
  vec3 ray = vec3(0.,1.15,0.) - local;
  float d2 = dot(ray,ray);
  float hit = max(0.,dot(normal,ray)*inversesqrt(d2+.001));
  return fireLamp.z * vec3(1.,.405,.101) * (1.-smoothstep(15.,42.,d2)) * (.34+1.62*hit)/(1.+.135*d2);
}
