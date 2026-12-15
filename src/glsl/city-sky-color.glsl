uniform float sunRadius;
uniform float moonRadius;
uniform float cityNight;
#include "sky-view.glsl"
uniform vec3 sunDirection;
const vec2 seasonWeather = vec2(0.);
#include "sky-colors.glsl"
#include "atmosphere.glsl"
#include "sea-horizon.glsl"
#include "clouds.glsl"
#include "night-sky.glsl"

float discMask(float distance, float radius) {
  float edge = max(fwidth(distance) * 0.65, 0.00001);
  return 1.0 - smoothstep(radius - edge, radius + edge, distance);
}

vec3 sunRadiance(float intensity) {
  float squared = intensity * intensity;
  return vec3(intensity, intensity * sqrt(intensity), squared * squared);
}

vec3 skyRadiance(vec3 ray, vec3 gradient, float moonDistance, float moonDisc) {
  vec3 sky = gradient;
  float warmth = 1.0 - smoothstep(0.03, 0.38, sunDirection.y);

  float moonVisible = smoothstep(-moonRadius, moonRadius * 0.5, moonDirection.y);
  vec3 moonTint = vec3(0.94, 0.92, 0.82);
  float moonHalo = 0.0;
  if (moonVisible > 0.0) {
    moonHalo = (1.0 - smoothstep(moonRadius, 0.073, moonDistance)) * cityNight * moonVisible;
    if (moonDisc > 0.0) {
      // Full moon with a slightly softer limb, independent of the sunset.
      float r = moonDistance / moonRadius;
      float moon = mix(0.5, 0.84, cityNight) * (1.0 - 0.13 * r * r);
      sky += moonTint * moon * moonDisc * moonVisible;
    }
    sky += moonTint * moonHalo * 0.12;
  }

  float cloudCover = 0.0;
  vec3 cloud = vec3(0.0);
  if (ray.y > 0.0) {
    float shape = cloudShape(ray);
    cloudCover = cloudDensity(ray, shape) * (1.0 - 0.8 * moonDisc);
    float lit = smoothstep(0.02, 0.28, shape);
    float sunFacing = max(0.0, dot(ray, sunDirection));
    float pink = warmth * sunFacing * (1.0 - cityNight);
    vec3 warmCloud = mix(vec3(1.0, 0.71, 0.59), vec3(1.0, 0.76, 0.85), smoothstep(-0.45, 0.45, sunDirection.x));
    vec3 cloudLit = mix(vec3(0.96, 0.98, 1.0), warmCloud, pink);
    cloud = mix(gradient, cloudLit, mix(0.55, 1.0, lit));
    cloud = mix(cloud, vec3(0.50, 0.54, 0.59) * (0.80 + 0.20 * lit), seasonWeather.y * 0.84);
    float nightCloud = 1.0 - smoothstep(-0.17, 0.12, sunDirection.y);
    cloud = mix(cloud, gradient * 1.34 + moonTint * moonHalo * 0.18, nightCloud);
  }

  float sunVisible = smoothstep(-sunRadius, sunRadius * 0.5, sunDirection.y);
  // Match Club's half-brightness disc radius in its sky coordinates.
  float sunDistance = length(ray - sunDirection) * (0.0365 / sunRadius);
  vec3 sunGlow = vec3(0.0);
  if (sunVisible > 0.0 && sunDistance < 0.16) {
    float disc = (1.0 - smoothstep(0.029, 0.044, sunDistance)) * sunVisible;
    float core = 1.0 - smoothstep(0.01, 0.023, sunDistance);
    float halo = (1.0 - smoothstep(0.0, 0.11, sunDistance)) * 0.34;
    float bloom = (1.0 - smoothstep(0.0, 0.16, sunDistance)) * 0.16
      + (1.0 - smoothstep(0.0, 0.07, sunDistance)) * 0.26;
    vec3 sunTint = mix(vec3(0.7, 0.86, 1.0), vec3(1.0, 0.36, 0.62), warmth);
    cloudCover *= 1.0 - disc * 0.38 * (1.0 - seasonWeather.x);
    float transmission = mix(1.0, disc * 0.22 * (1.0 - seasonWeather.x), cloudCover);
    float intensity = max(halo, max(disc * 0.92, core));
    vec3 sunlight = sunTint * (sunRadiance(intensity) * transmission + sunRadiance(bloom) * 4.4) * sunVisible;
    // Apply Club's exposure curve to the added light while keeping the sky palette.
    sunGlow = 1.0 - exp(-1.05 * sunlight * (1.0 - seasonWeather.y * 0.89));
  }
  return mix(mix(sky, cloud, cloudCover), vec3(1.0), sunGlow);
}

void drawSky() {
  vec3 view = skyViewPlane(screen);
  vec3 ray = normalize(view);
  // Measure on the plane through the moon to keep its disc round on wide screens.
  // discMask uses fwidth, so neighbouring pixels must participate on both sides of the horizon.
  float moonDepth = max(0.0, dot(moonDirection, skyForward));
  float moonDistance = length(view * moonDepth - moonDirection);
  float radius = night ? .026 : moonRadius;
  float moonDisc = discMask(moonDistance, radius);
  if (ray.y <= 0.) {
    pixel = vec4(seaHorizon(ray),1.);
    return;
  }
  if (night) {
    pixel = vec4(nightSky(ray, moonDistance, moonDisc), 1.);
    return;
  }
  vec3 color = skyGradient(ray) + cityHorizonGlow(ray.y, cityNight);
  // Let scene geometry occlude the sun and moon instead of clipping them at eye level.
  color = skyRadiance(ray, color, moonDistance, moonDisc);
  pixel = vec4(color, 1.0);
}
