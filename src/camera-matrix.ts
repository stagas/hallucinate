import type { MeshBounds, Vec3 } from './types.ts'

export const cameraFocalLength = 1 / Math.tan(1.08 * 0.5)
export const streetCameraNear = 0.09

export type Frustum = Float64Array

export function sameFrustum(a: Frustum, b: Frustum) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

// The near plane follows the view direction. Its normal stays precise even
// when the projection rows nearly cancel on the far plane.
export function frustumTurned(previous: Frustum, view: Frustum, tolerance = 0.01) {
  const dx = view[20] - previous[20], dy = view[21] - previous[21], dz = view[22] - previous[22]
  return dx * dx + dy * dy + dz * dz > tolerance * tolerance * (previous[20] ** 2 + previous[21] ** 2 + previous[22] ** 2)
}

// Bound both newly visible and excess geometry. The largest change in signed
// distance to a plane over the box occurs at one of two opposite corners.
export function frustumWithinPadding(
  previous: Frustum,
  view: Frustum,
  padding: number,
  left: number,
  bottom: number,
  back: number,
  right: number,
  top: number,
  front: number
) {
  for (let i = 0; i < previous.length; i += 4) {
    const x = previous[i], y = previous[i + 1], z = previous[i + 2], w = previous[i + 3]
    const dx = view[i] - x, dy = view[i + 1] - y, dz = view[i + 2] - z
    const offset = view[i + 3] - w
    const max = offset + dx * (dx > 0 ? right : left) + dy * (dy > 0 ? top : bottom) + dz * (dz > 0 ? front : back)
    const min = offset + dx * (dx > 0 ? left : right) + dy * (dy > 0 ? bottom : top) + dz * (dz > 0 ? back : front)
    if (Math.max(max * max, min * min) <= padding * padding * (x * x + y * y + z * z)) continue
    // The far plane is sensitive to rounding but usually contains the entire tile in both views.
    const mask = 1 << (i / 4)
    if (
      boundsPlaneMask(previous, left, bottom, back, right, top, front, mask) !== 0
      || boundsPlaneMask(view, left, bottom, back, right, top, front, mask) !== 0
    ) return false
  }
  return true
}

export type CameraView = { focalLength: number; forward: Vec3; right: Vec3; up: Vec3 }

export type CameraMatrix = CameraView & { viewProjection: Float32Array; frustum: Frustum; near: number; far: number }

export function rollCameraAxes(right: Vec3, up: Vec3, angle: number): Pick<CameraView, 'right' | 'up'> {
  const cos = Math.cos(angle), sin = Math.sin(angle)
  return {
    right: right.map((value, axis) => value * cos - up[axis] * sin) as Vec3,
    up: up.map((value, axis) => value * cos + right[axis] * sin) as Vec3
  }
}

export function cameraRay(camera: CameraView, x: number, y: number, aspect: number): Vec3 {
  const horizontal = x * aspect / camera.focalLength, vertical = y / camera.focalLength
  const ray = camera.forward.map((value, axis) => value + camera.right[axis] * horizontal + camera.up[axis] * vertical) as Vec3
  const length = Math.hypot(...ray)
  return [ray[0] / length, ray[1] / length, ray[2] / length]
}

export function highestViewRayY(camera: CameraView, horizontal: number, vertical: number) {
  return camera.forward[1] + Math.abs(camera.right[1]) * horizontal + Math.abs(camera.up[1]) * vertical
}

export function updateCameraMatrix(
  target: CameraMatrix,
  eye: Vec3,
  center: Vec3,
  width: number,
  height: number,
  focalScale = 1,
  farDistance?: number
) {
  const zx = eye[0] - center[0]
  const zy = eye[1] - center[1]
  const zz = eye[2] - center[2]
  const zLength = Math.hypot(zx, zy, zz)
  const z0 = zx / zLength
  const z1 = zy / zLength
  const z2 = zz / zLength
  const xx = z2
  const xz = -z0
  const xLength = Math.hypot(xx, xz)
  // A camera detour can pass directly above its target, where yaw is undefined.
  const x0 = xLength > 0 ? xx / xLength : target.right[0]
  const x2 = xLength > 0 ? xz / xLength : target.right[2]
  const y0 = z1 * x2
  const y1 = z2 * x0 - z0 * x2
  const y2 = -z1 * x0
  const b = target.focalLength = cameraFocalLength * focalScale
  const a = b / (width / height)
  const near = target.near = Math.max(streetCameraNear, (zy - 80) * 0.16)
  const far = target.far = farDistance ?? 12_000 + Math.max(0, zLength - 100) * 3
  const c = (far + near) / (near - far)
  const d = (2 * far * near) / (near - far)
  const tx = -(x0 * eye[0] + x2 * eye[2])
  const ty = -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2])
  const tz = -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2])
  const data = target.viewProjection

  data[0] = a * x0
  data[1] = b * y0
  data[2] = c * z0
  data[3] = -z0
  data[4] = 0
  data[5] = b * y1
  data[6] = c * z1
  data[7] = -z1
  data[8] = a * x2
  data[9] = b * y2
  data[10] = c * z2
  data[11] = -z2
  data[12] = a * tx
  data[13] = b * ty
  data[14] = c * tz + d
  data[15] = -tz
  extractFrustum(data, target.frustum)

  target.forward[0] = -z0
  target.forward[1] = -z1
  target.forward[2] = -z2
  target.right[0] = x0
  target.right[1] = 0
  target.right[2] = x2
  target.up[0] = y0
  target.up[1] = y1
  target.up[2] = y2
}

export function createCameraMatrix(): CameraMatrix {
  return {
    focalLength: cameraFocalLength,
    forward: [0, 0, -1],
    right: [1, 0, 0],
    up: [0, 1, 0],
    viewProjection: new Float32Array(16),
    frustum: new Float64Array(24),
    near: 0.25,
    far: 12_000
  }
}

export function extractFrustum(matrix: Float32Array, planes: Frustum = new Float64Array(24)) {
  for (let axis = 0; axis < 3; axis++) {
    const offset = axis * 8
    for (let component = 0; component < 4; component++) {
      const row = component * 4
      planes[offset + component] = matrix[row + 3] - matrix[row + axis]
      planes[offset + component + 4] = matrix[row + 3] + matrix[row + axis]
    }
  }
  return planes
}

export const allFrustumPlanes = 0b111111

export function meshInFrustum(planes: Frustum, { min, max }: MeshBounds, mask = allFrustumPlanes) {
  return boundsInFrustum(planes, min[0], min[1], min[2], max[0], max[1], max[2], mask)
}

export function boundsInFrustum(
  planes: Frustum,
  left: number,
  bottom: number,
  back: number,
  right: number,
  top: number,
  front: number,
  mask = allFrustumPlanes
) {
  for (let remaining = mask; remaining; remaining &= remaining - 1) {
    const offset = (31 - Math.clz32(remaining & -remaining)) * 4
    const x = planes[offset], y = planes[offset + 1], z = planes[offset + 2]
    if (x * (x > 0 ? right : left) + y * (y > 0 ? top : bottom) + z * (z > 0 ? front : back) + planes[offset + 3] < -0.1) return false
  }
  return true
}

export function frustumPlaneMask(planes: Frustum, { min, max }: MeshBounds, mask = allFrustumPlanes) {
  return boundsPlaneMask(planes, min[0], min[1], min[2], max[0], max[1], max[2], mask)
}

export function boundsPlaneMask(
  planes: Frustum,
  left: number,
  bottom: number,
  back: number,
  right: number,
  top: number,
  front: number,
  mask = allFrustumPlanes
) {
  let remaining = mask
  while (remaining) {
    const bit = remaining & -remaining
    remaining ^= bit
    const offset = (31 - Math.clz32(bit)) * 4
    const x = planes[offset], y = planes[offset + 1], z = planes[offset + 2], w = planes[offset + 3]
    const positiveX = x > 0, positiveY = y > 0, positiveZ = z > 0
    if (x * (positiveX ? right : left) + y * (positiveY ? top : bottom) + z * (positiveZ ? front : back) + w < -0.1) return -1
    if (x * (positiveX ? left : right) + y * (positiveY ? bottom : top) + z * (positiveZ ? back : front) + w >= -0.1) mask &= ~bit
  }
  return mask
}
