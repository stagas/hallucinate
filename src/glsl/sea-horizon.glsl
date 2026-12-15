vec3 nightHaze(vec3 ray) {
  float facing = dot(ray.xz, sunDirection.xz);
  vec3 glow = facing > 0. ? vec3(.24,.018,.094) : vec3(.0,.13,.12);
  return vec3(.118,.108,.27) + glow * facing * facing;
}

// Meet the same strip of haze on both sides of the camera's far plane.
vec3 seaHorizon(vec3 ray) {
  if (night) return nightHaze(ray) * .74;
  float dusk = max(0., dot(ray, sunDirection));
  return vec3(.425,.42,.56) + vec3(.32,.08,.02)*dusk*dusk;
}
