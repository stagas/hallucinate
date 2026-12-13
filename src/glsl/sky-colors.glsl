uniform vec3 skyHorizon;
uniform vec3 skyZenith;
uniform vec3 skyGlow;
vec3 skyGradient(vec3 ray) {
  float height = max(0.0, ray.y);
  float towardSun = max(0.0, dot(ray, sunDirection));
  float glow = towardSun * towardSun * (1.0 - smoothstep(0.0, 0.55, height));
  return mix(skyHorizon, skyZenith, smoothstep(-0.06, 0.9, height)) + skyGlow * glow;
}

vec3 cityHorizonGlow(float elevation, float night) {
  // City light scatters in a low layer around the horizon.
  float band = smoothstep(-0.085, -0.018, elevation) * (1.0 - smoothstep(-0.005, 0.09, elevation));
  vec3 color = mix(vec3(0.19, 0.067, 0.012), vec3(0.13, 0.063, 0.025), smoothstep(-0.03, 0.06, elevation));
  return color * band * smoothstep(0.14, 0.85, night);
}
