uniform vec3 skyForward;
uniform vec3 skyRight;
uniform vec3 skyUp;
vec3 skyViewPlane(vec2 screen) {
  return skyForward + skyRight * screen.x + skyUp * screen.y;
}
