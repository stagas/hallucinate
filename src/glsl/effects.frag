#version 300 es
precision highp float;
uniform highp int effectMode;
uniform float time;
uniform sampler2D effectTexture;
uniform vec3 beamEye;
in vec4 effectData;
in vec3 effectVector;
flat in vec4 effectFlat;
out vec4 pixel;
float smokeDensity(vec2 uv, float strobeId) {
  vec2 drift = vec2(strobeId * 0.173, time * 0.0018);
  float cloud = texture(effectTexture, uv * vec2(1.0, 1.75) + drift).r;
  float detail = texture(effectTexture, uv * vec2(2.7, 4.8) + drift * 0.37 + vec2(0.31, 0.17)).r;
  float smoke = smoothstep(0.28, 0.74, cloud * 0.78 + detail * 0.22);
  float body = smoothstep(0.03, 0.18, uv.y) * (1.0 - smoothstep(0.94, 1.0, uv.y));

  return (0.26 + smoke * 0.9) * body;
}

void berghainBeams() {
  vec2 patternUv = effectData.xy;
  float light = effectData.z, hazeAmount = effectData.w, strobeId = effectFlat.x;
  vec3 beamWorldPosition = effectVector;
  bool laser = strobeId < 0.0;
  vec3 color = effectFlat.yzw;
  float density = 1.0;

  if (hazeAmount > 0.5) {
    float smoke = smokeDensity(patternUv, strobeId);
    if (laser) {
      density = 0.62 + 0.38 * smoke;
    } else {
      vec3 beamNormal = normalize(cross(dFdx(beamWorldPosition), dFdy(beamWorldPosition)));
      float incidence = abs(dot(beamNormal, normalize(beamEye - beamWorldPosition)));
      density = smoke * smoothstep(0.0, 0.42, incidence);
    }
  }

  if (effectMode == 2) {
    // Let sky beams and laser fans disperse in the air beyond the crowd.
    if (laser || beamWorldPosition.y > 16.) density *= 1. - smoothstep(.5, 1., patternUv.y);
    if (!laser && color.g > .9) light *= .64;
  }

  vec3 emission = color * light * 2.2 * density;
  float alpha = clamp(light * density, 0.0, 1.0);

  pixel = vec4(color + emission, alpha);
}

void berghainSmoke() {
  vec2 patternUv = effectData.xy, localUv = effectData.zw;
  vec2 local = localUv - .5;
  float edge = 1. - smoothstep(.026, .235, dot(local,local));
  float cloud = texture(effectTexture, patternUv).r;
  float alpha = effectVector.x * (.17 + smoothstep(.2,.8,cloud)) * edge;
  pixel = vec4(.58,.55,.5,alpha);
}
void main() { if (effectMode != 1) berghainBeams(); else berghainSmoke(); }
