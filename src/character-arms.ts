import { add, clamp, cross, dot, lengthSq, normalize, scale, setVec3, subtract } from './math.ts'
import type { Vec3 } from './types.ts'
export function reachArm(
  shoulder: Vec3,
  elbow: Vec3,
  hand: Vec3,
  toward: Vec3,
  hint: Vec3,
  upper = Math.hypot(...subtract(elbow, shoulder)),
  lower = Math.hypot(...subtract(hand, elbow))
) {
  const distance = Math.hypot(...toward)
  if (distance < 1e-5) return false
  const axis = scale(toward, 1 / distance)
  const bend = subtract(hint, scale(axis, dot(hint, axis)))
  const down = normalize(lengthSq(bend) > 1e-8 ? bend : cross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]))
  const length = clamp(distance, Math.abs(upper - lower) + 1e-5, upper + lower)
  const along = (upper ** 2 - lower ** 2 + length ** 2) / (2 * length)
  setVec3(elbow, add(add(shoulder, scale(axis, along)), scale(down, Math.sqrt(Math.max(0, upper ** 2 - along ** 2)))))
  setVec3(hand, add(shoulder, scale(axis, length)))
  return true
}
