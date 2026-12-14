import { openAirPlacement } from './open-air.ts'
import type { Point } from './types.ts'

const x = 21.5, z = 23.7, scale = .7
// Aim from the suspension point on the low branch, offset from the trunk.
export const branch = { x: -.05, z: -5.71, turn: Math.atan2(1.72, .30) }
const dx = openAirPlacement.x - x, dz = openAirPlacement.z - z
const lateral = scale * (branch.x * Math.cos(branch.turn) - branch.z * Math.sin(branch.turn))
const yaw = Math.atan2(dx, dz) - branch.turn - Math.asin(lateral / Math.max(Math.abs(lateral), Math.hypot(dx, dz)))
export const tree = { x, z, scale, yaw, radius: 1.72 * scale }
export const treeCos = scale * Math.cos(yaw), treeSin = scale * Math.sin(yaw)
export function rotateTree(x: number, z: number): Point {
  return [treeCos * x + treeSin * z, treeCos * z - treeSin * x]
}
export const uplights: Point[] = [[-3.8, -2.8], [3.8, 2.8], [2.65, -3.6], [-2.65, 3.6]]
