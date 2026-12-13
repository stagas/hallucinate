const vec3 clubRed = vec3(1.0, 0.035, 0.06);
const vec3 clubElectricBlue = vec3(0.055, 0.34, 1.0);
const vec3 clubFuchsia = vec3(1.0, 0.04, 0.72);
const vec3 clubStrobeColor = vec3(1.0);
float clubStrobePhase(float time) {
  float cycle = mod(time, 16.0);
  return step(7.0, cycle) * (1.0 - step(13.0, cycle));
}
vec3 clubFixtureColor(float id) {
  int index = int(mod(id - 1.0, 3.0));
  if (index == 0) return clubRed;
  if (index == 1) return clubElectricBlue;
  return clubFuchsia;
}
float clubStrobePulse(float time) {
  float pulse = fract(time * 5.0);
  return smoothstep(0.0, 0.06, pulse) * (1.0 - smoothstep(0.15, 0.26, pulse));
}
vec4 clubFixtureLight(float strobeId, float time, bool steady) {
  float phase = steady ? 0.0 : clubStrobePhase(time);
  float pulse = 0.58 + 0.34 * sin(time * 4.4 + strobeId * 0.7);
  float sweep = mix(pulse, 0.82, 0.35 + 0.32 * sin(time * 0.9));
  float strobe = steady ? 0.65 : mix(sweep, clubStrobePulse(time), phase);
  vec3 color = mix(clubFixtureColor(strobeId), clubStrobeColor, phase);
  return vec4(color, strobe);
}
