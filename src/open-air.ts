import type { Point, Vec3 } from './types.ts'

// World position of the screen and heading toward the audience, measured
// from +Z toward +X. The entire stage uses this one coordinate frame.
export const openAirPlacement = { x: 0, z: 54, yawDegrees: 180 }

const { x, z, yawDegrees } = openAirPlacement
export const stageYaw = yawDegrees * Math.PI / 180
const sin = Math.sin(stageYaw), cos = Math.cos(stageYaw)
export const stageFrame = [x, z, cos, sin] as const

export function stagePoint(u: number, y: number, v: number): Vec3 {
  return [x + cos * u + sin * v, y, z - sin * u + cos * v]
}

export function stageLocal(px: number, pz: number): Point {
  return [cos * (px - x) - sin * (pz - z), sin * (px - x) + cos * (pz - z)]
}

export function stageDistanceSq(px: number, pz: number) {
  return (px - x) ** 2 + (pz - z) ** 2
}

export const openAirRange = 42
export const deckHeight = .68, deckFront = 5
// Stage-local distances shared by the dancers, nudge limits and trampled grass.
export const danceFan = { origin: deckFront + 1.5, core: 12.5, radius: 24 }
const danceFront = 7, danceBack = 32
export const danceCenter = stagePoint(0, 0, (danceFront + danceBack) / 2)
export function onDanceFloor(px: number, pz: number) {
  if (stageDistanceSq(px, pz) > (danceFan.origin + danceFan.radius) ** 2) return false
  const [u, v] = stageLocal(px, pz)
  return v > danceFront && u * u + (v - danceFan.origin) ** 2 < danceFan.radius ** 2
}

const half = 9.6, bottom = 3.2, top = bottom + half * 9 / 8
export const openAirScreen = {
  half,
  bottom,
  top,
  corners: [stagePoint(-half, bottom, 0), stagePoint(half, bottom, 0), stagePoint(half, top, 0), stagePoint(-half, top, 0)] as [
    Vec3,
    Vec3,
    Vec3,
    Vec3
  ]
}

type StageBox = { u: number; v: number; w: number; d: number; top: number; edges: Point[] }
export const stageBoxes: StageBox[] = []
function solid(u: number, v: number, width: number, depth: number, top: number) {
  const w = width / 2, d = depth / 2
  const edges = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([du, dv]): Point => {
    const [x, , z] = stagePoint(u + du, 0, v + dv)
    return [x, z]
  })
  const box = { u, v, w, d, top, edges }
  stageBoxes.push(box)
  return box
}
solid(0, 1.5, 33, 7, deckHeight)
for (let i = 0; i < 3; i++) solid(0, deckFront + .25 + i * .5, 7.5, .5, deckHeight * (3 - i) / 4)
export const stageScreenBox = solid(0, -.55, 20.2, 1, top + .32)
for (const side of [-1, 1]) {
  solid(10.75 * side, 0, 1.3, 1.6, 15.4)
  solid(15.3 * side, .65, 1.5, 1.6, 11.6)
  solid(12.9 * side, 1.1, 3.3, 1.8, 8.6)
  solid(8.7 * side, 3.9, 8, 1.8, deckHeight + 1.25)
}

export function stageFloorAt(px: number, pz: number, radius: number) {
  if (stageDistanceSq(px, pz) > (18 + radius) ** 2) return 0
  const [u, v] = stageLocal(px, pz)
  let height = 0
  for (const box of stageBoxes) {
    if (Math.abs(u - box.u) < box.w + radius && Math.abs(v - box.v) < box.d + radius) height = Math.max(height, box.top)
  }
  return height
}
