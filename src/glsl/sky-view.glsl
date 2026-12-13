uniform vec3 skyForward;
uniform vec3 skyRight;
uniform vec3 skyUp;
vec3 skyViewRay(vec2 screen) {
  return normalize(skyForward + skyRight * screen.x + skyUp * screen.y);
}
