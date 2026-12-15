import { placed } from './layout.ts'
import { buddha } from './buddha.ts'
import { tree } from './tree-site.ts'
import type { Vec3 } from './types.ts'

export const bonfire = { ...placed.fireLounge, radius: 1.06, height: .76, paving: 2.24, step: .045 }
export const roundProps = [{ ...tree, height: 5 * tree.scale }, buddha, bonfire]
type RoundProp = { x: number; z: number; radius: number; height: number }

export function nearProp(prop: RoundProp, x: number, z: number, pad = 0) {
  return (x - prop.x) ** 2 + (z - prop.z) ** 2 < (prop.radius + pad) ** 2
}

// Camera rays may pass above the statue or through the canopy.
export function sweepProp(prop: RoundProp, from: Vec3, to: Vec3, radius: number) {
  const x = from[0] - prop.x, z = from[2] - prop.z
  const dx = to[0] - from[0], dz = to[2] - from[2]
  const a = dx * dx + dz * dz, b = x * dx + z * dz
  if (b >= 0) return 1
  const r = prop.radius + radius
  const disc = b * b - a * (x * x + z * z - r * r)
  if (disc <= 0) return 1
  const hit = (-b - Math.sqrt(disc)) / a
  if (hit < 0 || hit > 1 || from[1] + hit * (to[1] - from[1]) > prop.height + radius) return 1
  return Math.max(0, hit - .00001)
}
