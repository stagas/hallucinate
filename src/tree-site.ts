import type { Point, Vec3 } from './types.ts'

// Rotate the low branch so its rider faces the center of the screen.
export const tree = { x: 22, z: 32, yaw: -2.447172, radius: 1.72 }
export const treeCos = Math.cos(tree.yaw), treeSin = Math.sin(tree.yaw)
export function rotateTree(x: number, z: number): Point {
  return [treeCos * x + treeSin * z, treeCos * z - treeSin * x]
}
export const uplights: Point[] = [[-3.8, -2.8], [3.8, 2.8], [2.65, -3.6], [-2.65, 3.6]]

export function atTrunk(x: number, z: number, pad = 0) {
  return (x - tree.x) ** 2 + (z - tree.z) ** 2 < (tree.radius + pad) ** 2
}

// Ground-level collision follows the flared base. Camera rays can pass
// under the canopy but must stop before entering the trunk.
export function trunkSweep(from: Vec3, to: Vec3, radius: number) {
  const x = from[0] - tree.x, z = from[2] - tree.z
  const dx = to[0] - from[0], dz = to[2] - from[2]
  const a = dx * dx + dz * dz, b = x * dx + z * dz
  if (b >= 0) return 1
  const r = tree.radius + radius
  const disc = b * b - a * (x * x + z * z - r * r)
  if (disc <= 0) return 1
  const hit = (-b - Math.sqrt(disc)) / a
  if (hit < 0 || hit > 1 || from[1] + hit * (to[1] - from[1]) > 5 + radius) return 1
  return Math.max(0, hit - .00001)
}
