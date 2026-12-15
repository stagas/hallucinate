#version 300 es
precision highp float;
in vec3 world;
out vec4 pixel;
uniform vec3 eye;
in float offshore;
uniform float beachWidth;
uniform int wakeCount;
uniform vec4 wakes[3]; // centre XZ, contact radius and strength
uniform vec3 swimmer; // XZ and strength
uniform vec3 sunDirection;
#include "./grass.glsl"
#include "./sea-horizon.glsl"

vec3 lawn(vec2 p, vec2 dx, vec2 dy) {
  vec4 light = grassLight(p);
  vec2 wind = grassWind(p);
  vec2 pressed = p - wind.y * vec2(.09,.04);
  vec3 turf = textureGrad(meadow, pressed*turfScale, dx*turfScale, dy*turfScale).rgb;
  vec2 patchUV = mat2(.021,-.014,.014,.021) * p;
  vec2 broad = textureLod(meadow, patchUV, 0.).gb;
  vec3 grass = grassColor(light.rgb, turf.gb + (broad - .5)*.78, wind.y);
  return grass * (.58 + .95 * turf.r);
}

// The meadow tile also has continuous noise at three different scales.
// Sample with gradients so fine ripples recede into the distance cleanly.
vec3 coast(vec2 p, vec3 ray, float dist, vec2 dx, vec2 dy) {
  float t = windTime;
  vec3 sand = vec3(0.);
  if (offshore < 1.) {
    vec4 grain = textureGrad(meadow, p*.27, dx*.27, dy*.27);
    vec3 dune = textureGrad(meadow, p*.046, dx*.046, dy*.046).gba;
    float beds = sin(offshore*11. + dune.g*7. + grain.g*2.) * (1.-smoothstep(8.,30.,dist));
    float tone = .80 + .24*dune.r + .11*grain.g + .22*(grain.r-.44) + .032*beds;
    sand = mix(vec3(.74,.58,.48), vec3(.55,.45,.50), dune.b) * tone;
    if (night) sand *= vec3(.33,.41,.69);
    float grass = 1.-smoothstep(-2.2,1.3, offshore+beachWidth + (dune.r-.5)*3. + (grain.g-.5)*1.6);
    if (grass > 0.) sand = mix(sand, lawn(p,dx,dy), grass);
    float wet = smoothstep(-3.,-.5,offshore + .85*dune.g + .3*grain.g);
    sand = mix(sand, sand*vec3(.62,.67,.83) + vec3(.02,.04,.08), wet);
    if (offshore < -1.3) return sand;
  }

  // Two crossing trains of ripples, stretched along different wind axes.
  mat2 swell = mat2(.042,.013,-.012,.084);
  mat2 chop = mat2(.081,-.04,.05,.18);
  vec3 a = textureGrad(meadow, swell*p + t*vec2(.014,-.028), swell*dx, swell*dy).gba - .5;
  vec3 b = textureGrad(meadow, chop*p + t*vec2(-.026,.041), chop*dx, chop*dy).gba - .5;
  mat2 fine = mat2(.24,-.31,.16,.51);
  vec2 capillary = textureGrad(meadow, fine*p + a.yz*.037 + t*vec2(.055,-.095), fine*dx, fine*dy).gb - .5;
  float crest = sin(dot(p,vec2(16.2,12.4)) + a.x*9. + b.x*4. - t*3.5) * (1. - smoothstep(5.,18.,dist));
  vec2 waves = a.xy + b.yz*.65 + capillary*.57 + vec2(.07,.04)*crest;
  float glint = a.x*.65 + b.x*.69 + a.z*.39 + capillary.x*.83 + crest*.052;
  float ripple = 0.;
  if (swimmer.z > 0.) {
    float r = length(p - swimmer.xy) + .13*b.x + .072*capillary.x;
    ripple = (1.-smoothstep(.2,1.55,r)) * sin(r*17.-t*6.) * swimmer.z;
  }
  for (int i = 0; i < wakeCount; ++i) {
    vec4 wake = wakes[i];
    vec2 delta = p - wake.xy;
    float d2 = dot(delta, delta);
    if (d2 > 6.25) continue;
    float d = sqrt(d2);
    float edge = d - wake.z + .08*b.x + .04*capillary.x;
    float ring = sin(edge*17. - t*6.) * (1.-smoothstep(.15,1.55,edge)) * wake.w;
    ripple += ring;
    waves += delta * (.16 * ring / max(.1,d));
    glint += .34 * wake.w * (1. - smoothstep(.0,.11,abs(edge)));
  }
  glint += .19*ripple;
  float depth = smoothstep(-.8, 12., offshore + waves.y*1.6);
  vec3 water = mix(vec3(.055,.54,.58),vec3(.028,.13,.255),depth);
  water += vec3(.05,.15,.17)*(glint+a.z*.5);
  vec3 normal = normalize(vec3(waves.x*.27, 1., waves.y*.42 + ripple*.05));
  vec3 bounce = reflect(ray,normal);
  float low = 1.-smoothstep(.0,.68, max(0.,bounce.y));
  float dusk = max(0.,dot(bounce,sunDirection));
  vec3 sky = mix(vec3(.105,.16,.34),vec3(.46,.43,.60),low);
  if (night) {
    water *= vec3(.38,.47,.65);
    sky = mix(vec3(.015,.021,.078), nightHaze(bounce), low);
  } else sky += vec3(.55,.19,.085) * dusk*dusk * low;
  float fresnel = 1.-smoothstep(.0,.82, max(0.,-dot(ray,normal)));
  water = mix(water,sky,.12+.59*fresnel);
  float moon = max(0.,dot(bounce,moonDirection));
  water += vec3(.83,.88,1.) * (pow(moon,160.)*.38 + pow(moon,1600.)*.83);
  if (night) {
    // At grazing angles ripple crests carry moonlight all the way to the horizon.
    float across = dot(bounce.xz, vec2(moonDirection.z,-moonDirection.x));
    float glitter = smoothstep(.08,.52,glint + .18 * capillary.y);
    water += vec3(.47,.67,1.) * glitter * smoothstep(.83,.96,moon) / (1. + 320. * across * across);
  } else water += vec3(1.,.51,.35)*pow(dusk,90.)*smoothstep(.08,.50,glint);
  water += skylight(vec3(.25,.55,.63))*smoothstep(.39,.66,glint);
  water += vec3(.29,.55,.65)*smoothstep(.76,.97,ripple + capillary.x*.44);
  water += vec3(.052,.105,.13)*(crest*.34 + capillary.y);

  if (offshore < 6.) {
    float wave = offshore + .36*sin(t*1.65 + a.z*3.) + .8*a.y + .46*b.x + .17*capillary.x;
    float edge = 1.-smoothstep(.025,.19,abs(wave));
    float foam = (1.-smoothstep(.0,1.65,wave)) * smoothstep(-.12,.28,glint+.14);
    float breaker = sin(4.7*wave + t*2.7 + a.y*2.);
    foam += smoothstep(.73,1.,breaker)*smoothstep(.04,.44,glint)*(1.-smoothstep(1.,5.,wave));
    water = mix(water,skylight(vec3(.84,.95,1.)), clamp(edge + foam*.85,0.,1.));
    water = mix(sand,water,smoothstep(-.12,.035,wave));
  }
  return mix(water,seaHorizon(ray),smoothstep(90.,490.,dist));
}

void main() {
  vec2 p = world.xz;
  vec2 dx = dFdx(p), dy = dFdy(p);
  if (offshore < -beachWidth - 4.) {
    pixel = vec4(lawn(p,dx,dy),1.);
    return;
  }
  vec3 view = world - eye;
  float d = length(view);
  vec3 ray = view / d;
  // The coast shader's final blend is entirely horizon at this distance.
  pixel = vec4(d >= 490. && offshore > 1. ? seaHorizon(ray) : coast(p,ray,d,dx,dy),1.);
}
