uniform sampler2D avatarArtwork;
bool avatarFace(float material) {
  return material <= CITY_CONST_AVATAR_FACE && material >= CITY_CONST_AVATAR_HEAD_SIDE;
}
bool avatarLogo(float material) {
  return material <= CITY_CONST_AVATAR_LOGO && material > CITY_CONST_AVATAR_LOGO_LIMIT;
}
vec3 avatarPrintedColor(vec3 color, float material, vec2 uv, float detail) {
  // Speech uses the front face's detail channel while retaining its hair shading.
  float speechFrame = 0.0;
  if (avatarFace(material) && detail > CITY_CONST_AVATAR_SPEECH_THRESHOLD.0) {
    float stepSize = CITY_CONST_AVATAR_SPEECH_STEP.0;
    speechFrame = floor((detail + stepSize * 0.5) / stepSize);
    detail -= speechFrame * stepSize;
  }
  // Four-sided garment sections carry a bevel shade in their face-local coordinates.
  if (detail <= -7.0) {
    detail = -8.0 - detail;
    float edge = smoothstep(0.35, 0.48, abs(uv.x - 0.5));
    color *= 1.0 - 0.13 * edge;
  }
  bool face = avatarFace(material);
  if (face && detail == CITY_CONST_AVATAR_BALD) {
    // Fade the painted crown ring into the skin, like the chin shading.
    color *= 1.0 - 0.16 * smoothstep(0.875, 1.0, uv.y);
    detail = 0.0;
  }
  if (face || material == CITY_CONST_AVATAR_SKIN) {
    if (detail > 0.0) {
      // The integer selects a cut and head plane. The remainder is the posed height / width.
      float key = floor(detail * 0.25) - 1.0;
      float cut = floor(key * 0.25);
      vec2 p = vec2(uv.x, 1.0 + (uv.y - 1.0) * mod(detail, 4.0));
      vec2 corner = vec2(CITY_CONST_AVATAR_TILE_FLOAT + mod(cut, 2.0) * CITY_CONST_AVATAR_SHADOW_SIZE, floor(cut * 0.5) * CITY_CONST_AVATAR_SHADOW_SIZE);
      vec2 texel = corner + clamp(p * CITY_CONST_AVATAR_SHADOW_SIZE, 0.5, CITY_CONST_AVATAR_SHADOW_LAST_TEXEL);
      vec4 mask = texture(avatarArtwork, texel / vec2(textureSize(avatarArtwork, 0)));
      float plane = mod(key, 4.0);
      float shadow = plane < 2.0 ? (plane == 0.0 ? mask.r : mask.g) : (plane == 2.0 ? mask.b : mask.a);
      color *= vec3(1.0) - shadow * vec3(0.18, 0.24, 0.28);
    } else if (detail < 0.0) {
      // Mirrored hand UVs put the same angular thumb shadow on both inner palms.
      vec2 p = vec2(0.382 - uv.x, (0.960 - uv.y) * 4.0);
      float along = clamp((p.y + 0.16) / 0.43, 0.0, 1.0);
      float curve = 0.10 * along * (1.0 - along);
      float edge = max(max(0.08 - p.x, -0.16 - p.y), p.x + 0.48 * p.y - 0.21 + curve);
      float aa = max(fwidth(edge), 0.001);
      float thumb = 1.0 - smoothstep(-aa * 0.5, aa * 0.5, edge);
      color *= vec3(1.0) - thumb * vec3(0.17, 0.22, 0.25);
    }
  }
  if (!face && !avatarLogo(material)) return color;
  if (!face) {
    float printCode = CITY_CONST_AVATAR_LOGO_ORIGIN - material;
    color = avatarFabricColor(color, printCode, uv);
    float logo = mod(printCode, CITY_CONST_AVATAR_LOGOS);
    if (logo == 0.0) return color;
    material = CITY_CONST_AVATAR_LOGO_ORIGIN - logo;
  }
  bool headSide = material == CITY_CONST_AVATAR_HEAD_SIDE;
  if (headSide && uv.y >= CITY_CONST_AVATAR_CHIN) return color;
  float layer = headSide ? 0.0 : face ? CITY_CONST_AVATAR_FACE - material
    : CITY_CONST_AVATAR_LOGO_LAYER_ORIGIN - material;
  bool chestPrint = material <= CITY_CONST_AVATAR_CHEST_LABEL && material >= CITY_CONST_AVATAR_CHEST_STAR;
  vec2 center = chestPrint ? vec2(0.77, material == CITY_CONST_AVATAR_CHEST_LABEL ? 0.61 : 0.70) : vec2(0.5, 0.68);
  vec2 size = chestPrint ? vec2(0.22, 0.16) : vec2(0.48, 0.34);
  vec2 printUv = face ? uv : (uv - center) / size + 0.5;
  if (headSide) printUv.x = 0.125;
  bool speaking = face && !headSide && speechFrame > 0.0;
  float tileX = speaking ? CITY_CONST_AVATAR_SPEECH_COLUMN.0 : 0.0;
  float sampleX = tileX + clamp(printUv.x * CITY_CONST_AVATAR_TILE.0, 0.5, CITY_CONST_AVATAR_TILE_LAST_TEXEL);
  vec4 ink = texture(avatarArtwork, vec2(sampleX / CITY_CONST_AVATAR_WIDTH.0,
    (layer + clamp(printUv.y, 0.5 / CITY_CONST_AVATAR_TILE_FLOAT, 1.0 - 0.5 / CITY_CONST_AVATAR_TILE_FLOAT)) / CITY_CONST_AVATAR_ROWS));
  if (face) {
    if (uv.y < CITY_CONST_AVATAR_CHIN) return color * (1.0 - ink.a);
    float contrast = smoothstep(0.09, 0.28, dot(color, vec3(0.2126, 0.7152, 0.0722)));
    ink.rgb = mix(vec3(0.61, 0.39, 0.32), ink.rgb, contrast);
    if (speaking) {
      float mouth = (speechFrame - 1.0) * (4.0 / CITY_CONST_AVATAR_SPEECH_MOUTH_STEPS.0);
      // The upper lip sits below the mustache. The face surface lets the hair mesh occlude it naturally.
      float halfHeight = 0.008 + mouth * 0.010;
      float curve = 0.0;
      if (layer == CITY_CONST_AVATAR_FROWN.0) curve = -0.022;
      if (layer == CITY_CONST_AVATAR_SMILEY.0 || layer == CITY_CONST_AVATAR_LAUGH.0) curve = 0.027;
      if (layer == CITY_CONST_AVATAR_RELAXED.0 || layer == CITY_CONST_AVATAR_FRECKLES.0) curve = 0.014;
      vec2 shape = (uv - vec2(0.5, 0.36 - halfHeight)) / vec2(0.113 - mouth * 0.007, halfHeight);
      float rise = curve * shape.x * shape.x;
      if (layer == CITY_CONST_AVATAR_RAISED_BROW.0 || layer == CITY_CONST_AVATAR_BEAUTY.0) rise = 0.015 * shape.x;
      shape.y -= rise / halfHeight;
      float edge = length(shape);
      float aa = clamp(fwidth(edge) * 0.5, 0.01, 0.3);
      float open = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, edge);
      vec3 mouthColor = mix(vec3(0.61, 0.39, 0.32), vec3(0.15, 0.10, 0.14), contrast);
      return mix(mix(color, ink.rgb, ink.a), mouthColor, open);
    }
  }
  return mix(color, ink.rgb, ink.a);
}
