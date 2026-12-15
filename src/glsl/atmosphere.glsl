layout(std140) uniform Atmosphere {
  bool night;
};

// Above the gap between the tree and stage, seen from the courtyard.
const vec3 moonDirection = vec3(.53828, .34978, .76675);

// Tint ambient light before adding local fixtures and emissive materials.
vec3 skylight(vec3 color) {
  return night ? color * vec3(.51, .59, .83) : color;
}
