// Meet the same strip of haze on both sides of the camera's far plane.
vec3 seaHorizon(vec3 ray) {
  float dusk = max(0., dot(ray, sunDirection));
  return vec3(.425,.42,.56) + vec3(.32,.08,.02)*dusk*dusk;
}
