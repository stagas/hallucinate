#include "./strobe.glsl"
uniform vec2 treeOrigin;
uniform vec2 uplights[4];
vec3 uplightColor(int i) {
  if (i == 0) return clubRed;
  if (i == 1) return clubElectricBlue;
  return mix(clubFuchsia, clubElectricBlue, .48);
}
