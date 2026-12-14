uniform highp sampler2D cloudTile;
uniform vec2 cloudDrift;
float cloudShape(vec3 ray) {
  vec2 plane = ray.xz / max(ray.y, 0.04) + cloudDrift;
  float shape = textureLod(cloudTile, plane * (8.0 / 16.0), 0.).r;
  float detail = textureLod(cloudTile, plane * (17.0 / 16.0) + 19.0 / 32.0, 0.).r;
  return shape + detail * 0.2 - 0.69;
}
float cloudDensity(vec3 ray, float shape) {
  float cover = seasonWeather.x;
  float body = smoothstep(-0.018, 0.16, shape + mix(0.0, 0.39, cover));
  float band = smoothstep(0.0, mix(0.368, 0.11, cover), ray.y);
  float ceiling = mix(1.0 - smoothstep(0.905, 0.996, ray.y), 1.0, cover);
  return body * body * band * ceiling;
}
