// Linear RGBA32F addresses in a 256-texel-wide texture (garment-gpu.ts).
uniform highp sampler2D garmentPose;

vec4 garmentTexel(int address) {
  return texelFetch(garmentPose, ivec2(address & 255, address >> 8), 0);
}

vec3 garmentPosition(vec3 local, int id, inout float detail) {
  int at = ((id >> 1) - 1) * 4;
  vec4 x = garmentTexel(at), y = garmentTexel(at + 1), z = garmentTexel(at + 2);
  vec4 meta = garmentTexel(at + 3);
  // Fitted rings carry a shape address. Rigid heads use -aspect instead.
  int shape = int(meta.w);
  if ((id & 1) != 0) detail -= sign(detail) * meta.w;

  // Mirror the waist, skirt ease and lap support in writeFittedGarment.
  int mode = 0;
  float drop = 0., floorY = -3.e38;
  if (shape > 0) {
    vec4 fit = garmentTexel(shape);
    mode = int(fit.x);
    if ((mode & 1) != 0) {
      vec4 limits = garmentTexel(shape + 1), extent = garmentTexel(shape + 2);
      float rear = local.y < 0. ? fit.w * min(1., -local.y / .35) : 0.;
      local.xy = clamp(local.xy * fit.yz, -limits.xy, limits.xy);
      local.y -= rear;
      drop = limits.z * max(0., abs(local.x * extent.x) - limits.w);
      floorY = extent.y;
    }
  }
  vec3 displacement = vec3(dot(x.yzw, local), dot(y.yzw, local), dot(z.yzw, local));
  displacement.y -= drop;
  vec3 point = vec3(x.x, y.x, z.x) + (meta.xyz + displacement);
  point.y = max(floorY, point.y);
  if ((mode & 2) != 0) {
    vec3 hem = garmentTexel(shape + 3).xyz;
    vec3 normal = garmentTexel(shape + 4).xyz;
    float excess = .002 + dot(point - hem, normal);
    if (excess > 0.) point -= excess * garmentTexel(shape + 5).xyz;
  }
  return point;
}
