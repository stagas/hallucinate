float fabricBand(float phase, float halfWidth) {
  float footprint = max(fwidth(phase), 0.001);
  float distanceToLine = abs(fract(phase + 0.5) - 0.5);
  float coverage = 1.0 - smoothstep(halfWidth - footprint * 0.5, halfWidth + footprint * 0.5, distanceToLine);
  return mix(coverage, 2.0 * halfWidth, smoothstep(0.35, 0.85, footprint));
}
vec3 fabricColor(vec3 cloth, float weave, vec2 uv) {
  if (weave == CITY_CONST_AVATAR_FLOWERS) {
    vec2 repeatUv = uv * vec2(3.0, 3.5);
    vec2 footprint = fwidth(repeatUv);
    float aa = max(0.005, 0.5 * max(footprint.x, footprint.y));
    repeatUv.x += 0.5 * mod(floor(repeatUv.y), 2.0);
    vec2 petal = fract(repeatUv) - 0.5;
    float radius = length(petal);
    float edge = 1.0;
    // Rotate the sample by a fifth of a turn for each oval petal.
    for (int i = 0; i < 5; i++) {
      edge = min(edge, length((petal - vec2(0.0, 0.15)) * vec2(1.5, 1.0)) - 0.15);
      petal = mat2(0.309017, 0.951057, -0.951057, 0.309017) * petal;
    }
    float distant = smoothstep(0.12, 0.45, aa);
    float petals = mix(1.0 - smoothstep(-aa, aa, edge), 0.20, distant);
    float pollen = mix(1.0 - smoothstep(0.075 - aa, 0.075 + aa, radius), 0.018, distant);
    float lightness = dot(cloth, vec3(0.213, 0.715, 0.072));
    vec3 blossom = mix(vec3(0.99, 0.86, 0.78), vec3(0.53, 0.19, 0.32), smoothstep(0.54, 0.90, lightness));
    return mix(mix(cloth, blossom, petals), vec3(0.94, 0.61, 0.18), pollen);
  }
  if (weave == CITY_CONST_AVATAR_WOVEN) {
    vec2 p = uv * vec2(4.0, 3.0);
    float diamond = max(fabricBand(p.x + p.y * 2.0, 0.07), fabricBand(p.x - p.y * 2.0, 0.07));
    float border = fabricBand(p.y, 0.18);
    vec3 brocade = mix(cloth, vec3(0.84, 0.71, 0.56), diamond * 0.87);
    vec3 braid = mix(vec3(0.18, 0.29, 0.37), vec3(0.72, 0.42, 0.32), fabricBand(p.y * 8.0, 0.20));
    return mix(brocade, braid, border);
  }
  if (weave == CITY_CONST_AVATAR_SCALLOP) {
    vec2 p = uv * vec2(3.0, 4.0);
    float row = floor(p.y);
    vec2 fan = vec2(fract(p.x + 0.5 * mod(row, 2.0)) - 0.5, fract(p.y) * 0.6);
    float arc = fabricBand(length(fan) * 6.0, 0.12);
    vec3 fanColor = mix(vec3(0.70, 0.19, 0.34), vec3(0.40, 0.57, 0.35), mod(row, 2.0));
    return mix(mix(cloth, fanColor, 0.64), vec3(0.96, 0.80, 0.55), arc * 0.9);
  }
  float amount;
  if (weave == 1.0) {
    amount = fabricBand(uv.y * 6.0, 0.14);
  } else if (weave == 2.0) {
    amount = max(fabricBand(uv.x * 4.0, 0.055), fabricBand(uv.y * 4.0, 0.055));
  } else {
    float warp = fabricBand(uv.x * 3.0, 0.25);
    float weft = fabricBand(uv.y * 3.0, 0.25);
    amount = warp + weft - 2.0 * warp * weft;
  }
  float lightness = dot(cloth, vec3(0.213, 0.715, 0.072));
  vec3 yarn = mix(vec3(0.86, 0.82, 0.71), vec3(0.085, 0.105, 0.145), smoothstep(0.32, 0.65, lightness));
  return mix(cloth, yarn, amount * (weave == 3.0 ? 0.56 : 0.80));
}

vec3 avatarFabricColor(vec3 color, float printCode, vec2 uv) {
  float weave = floor(printCode / CITY_CONST_AVATAR_LOGOS);
  return weave > 0.0 ? fabricColor(color, weave, uv) : color;
}
