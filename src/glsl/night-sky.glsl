uniform vec3 galacticPole;

vec3 nightSky(vec3 ray, float moonDistance, float moonDisc) {
  float low = 1. - smoothstep(0., .44, ray.y);
  vec3 sky = mix(vec3(.015,.021,.078), vec3(.065,.074,.21), low);
  sky = mix(sky, nightHaze(ray), low * low * low);

  // Stereographic coordinates keep the dust lanes continuous across the zenith.
  float latitude = dot(ray, galacticPole);
  if (abs(latitude) < .31) {
    vec2 uv = ray.xz / (1. + ray.y);
    float cloud = textureLod(cloudTile, uv * vec2(2.4,1.2), 0.).r - .57;
    float wisp = textureLod(cloudTile, uv * vec2(7.,4.) + .3 * cloud, 0.).r - .57;
    float dust = textureLod(cloudTile, uv * vec2(28.,15.) + .23 * wisp, 0.).r - .57;
    float lane = latitude + .16 * cloud + .061 * wisp + .025 * dust;
    float glow = (1. - smoothstep(.0,.29,abs(latitude))) * smoothstep(.015,.22,ray.y);
    float density = .58 + 1.7 * cloud + 1.2 * wisp + .78 * dust;
    float veil = 1. - smoothstep(.0, .135, abs(lane));
    float rift = smoothstep(.0,.047,abs(lane + .013));
    vec3 tint = mix(vec3(.065,.22,.46),vec3(.39,.085,.33),smoothstep(-.25,.25,cloud - .32 * ray.x));
    sky += tint * glow * max(.08, density) * (.22 + veil * (.28 + .56 * rift));
  }

  // A soft blue aureole and a warm, textured lunar disc.
  float d2 = moonDistance * moonDistance;
  sky += vec3(.105,.26,.49) / (1. + 165. * d2) + vec3(.53,.69,.88) / (1. + 1900. * d2);
  if (moonDisc > 0.) {
    float maria = textureLod(cloudTile, ray.xy * vec2(18.,9.), 0.).r;
    vec3 lunar = vec3(1.,.98,.85) * (.94 + .60 * (maria - .48) - 155. * d2);
    sky = mix(sky, lunar, moonDisc);
  }
  return sky;
}
